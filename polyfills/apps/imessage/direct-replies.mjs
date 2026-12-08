import {createECDH, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual} from 'node:crypto';
import {lookup} from 'node:dns/promises';
import {BlockList, isIP} from 'node:net';
import {captureInvocation, sealInvocation, trustedEndpoint} from './direct-envelope.mjs';
import {sealedRecords} from './sealed-records.mjs';
import {canonical} from './agent-client.mjs';

const carrier = 'https://mcp-apps.invalid';
const hash = value => createHash('sha256').update(value).digest('hex');
const nonce = () => randomBytes(24).toString('base64url');
const minute = 60000;
export const directConfirmation = /^Connect MCP Direct ([A-Za-z0-9_-]{32}) ([A-Za-z0-9_-]{87}) ([A-Za-z0-9_-]{43})$/;
// Direct delivery supports ordinary globally routable unicast addresses.
const reserved = new BlockList();
for (const [network,prefix] of [
    ['0.0.0.0',8], ['10.0.0.0',8], ['100.64.0.0',10], ['127.0.0.0',8], ['169.254.0.0',16],
    ['172.16.0.0',12], ['192.0.0.0',24], ['192.0.2.0',24], ['192.88.99.0',24], ['192.168.0.0',16],
    ['198.18.0.0',15], ['198.51.100.0',24], ['203.0.113.0',24], ['224.0.0.0',3],
    ['2001::',23], ['2001:db8::',32], ['2002::',16], ['3ffe::',16], ['3fff::',20],
]) reserved.addSubnet(network,prefix,isIP(network) === 4 ? 'ipv4' : 'ipv6');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::',3,'ipv6');

function publicAddress(address) {
    if (isIP(address) === 4) return !reserved.check(address,'ipv4');
    return isIP(address) === 6 && !address.includes('%') && globalV6.check(address,'ipv6') && !reserved.check(address,'ipv6');
}

function configuredSource(server) {
    if (server.direct !== true || !server.url || Object.keys(server.headers ?? {}).length || server.auth || server.oauth) return;
    try {
        const source = trustedEndpoint(server.url);
        if (source.length <= 1200) return source;
    } catch {}
}

export async function directEndpoint(server, resolve = lookup) {
    const source = configuredSource(server);
    if (!source) return;
    const host = new URL(source).hostname.replace(/^\[|\]$/g,'');
    if (isIP(host)) return publicAddress(host) ? source : undefined;
    if (/(^|\.)localhost\.?$/i.test(host)) return;
    try {
        const answers = await resolve(host,{all:true});
        if (answers.length && answers.every(({address}) => publicAddress(address))) return source;
    } catch { /* An unresolved endpoint uses the ordinary reply. */ }
}

// One native broker owns this directory. The private key stays on the sender.
// A different chat, provider identity, endpoint or server policy gets a different binding.
export function directReplies(db, config, send, now = Date.now, resolve = lookup) {
    const scope = hash(JSON.stringify(canonical([config.chatId,config.sendblue?.fromNumber ?? config.blooio?.channelId,
        (config.sendblue ?? config.blooio).bundleId,(config.sendblue ?? config.blooio).teamId])));
    const retention = config.resultRetention;
    if (retention && (!Number.isInteger(retention.hours) || retention.hours < 1 || retention.hours > 168 ||
        !/^[\da-f]{64}$/i.test(process.env[retention.keyEnv] ?? ''))) throw Error('Invalid direct result retention.');
    db.exec(`PRAGMA secure_delete=ON;
        CREATE TABLE IF NOT EXISTS direct_peers(binding TEXT PRIMARY KEY, private BLOB NOT NULL, peer TEXT, scope TEXT, server TEXT);
        CREATE TABLE IF NOT EXISTS direct_jobs(id TEXT PRIMARY KEY, scope TEXT NOT NULL, turn TEXT NOT NULL,
          binding TEXT NOT NULL, until INTEGER NOT NULL, state TEXT NOT NULL, answer TEXT, challenge TEXT UNIQUE, inviteUntil INTEGER);
        CREATE TABLE IF NOT EXISTS direct_saved(id TEXT PRIMARY KEY, body BLOB NOT NULL);
        CREATE TEMP TABLE IF NOT EXISTS direct_live(id TEXT PRIMARY KEY, body BLOB NOT NULL);`);
    // A legacy receipt has no creation timestamp. Keep its delivery claim, but retire
    // its retained body when applying a shorter policy with an unknown original age.
    if (!db.prepare('PRAGMA table_info(direct_jobs)').all().some(column=>column.name==='created'))
        db.exec('ALTER TABLE direct_jobs ADD COLUMN created INTEGER');
    if (!db.prepare('PRAGMA table_info(direct_peers)').all().some(column => column.name === 'server')) {
        db.exec('BEGIN IMMEDIATE');
        try {
            db.exec(`ALTER TABLE direct_peers ADD COLUMN scope TEXT;
                ALTER TABLE direct_peers ADD COLUMN server TEXT;
                UPDATE direct_peers SET scope=direct_jobs.scope FROM direct_jobs
                WHERE direct_jobs.binding=direct_peers.binding;
                COMMIT;`);
        } catch (error) { db.exec('ROLLBACK'); throw error; }
    }
    const tag = value => hash(JSON.stringify([scope,value]));
    const seal = sealedRecords(retention ? Buffer.from(process.env[retention.keyEnv],'hex') : randomBytes(32),scope);
    const bindings = new Map();
    for (const [name,server] of Object.entries(config.mcpServers)) {
        const source = configuredSource(server);
        if (!source) continue;
        const binding = tag([name,canonical(server)]);
        const peer = db.prepare('SELECT private,server FROM direct_peers WHERE binding=?').get(binding);
        const key = createECDH('prime256v1');
        if (peer) {
            key.setPrivateKey(peer.private);
            if (peer.server == null)
                db.prepare('UPDATE direct_peers SET scope=?,server=? WHERE binding=?').run(scope,name,binding);
        } else {
            key.generateKeys();
            db.prepare('INSERT INTO direct_peers(binding,private,scope,server) VALUES(?,?,?,?)')
                .run(binding,key.getPrivateKey(),scope,name);
        }
        bindings.set(binding,{key,source,name,table:retention && server.retainResults !== false ? 'direct_saved':'direct_live'});
    }
    const active = new Map();
    const batches = new Map();
    const purge = () => {
        db.prepare('DELETE FROM direct_jobs WHERE until<=?').run(now());
        for (const table of ['direct_saved','direct_live']) db.exec('DELETE FROM '+table+' WHERE id NOT IN (SELECT id FROM direct_jobs)');
    };
    // Apply the current retention policy to already-stored results in this conversation.
    for (const row of db.prepare('SELECT id,binding,created FROM direct_jobs WHERE scope=?').all(scope)) {
        if (bindings.get(row.binding)?.table !== 'direct_saved' || row.created==null) {
            db.prepare('DELETE FROM direct_saved WHERE id=?').run(row.id);
        } else {
            db.prepare('UPDATE direct_jobs SET until=min(until,?) WHERE id=?').run(row.created+retention.hours*60*minute,row.id);
        }
    }
    const rows = turn => db.prepare('SELECT * FROM direct_jobs WHERE scope=? AND turn=? AND until>? ORDER BY rowid').all(scope,tag(turn),now());
    const getPeer = binding => db.prepare('SELECT peer FROM direct_peers WHERE binding=?').get(binding)?.peer;
    function shared(binding,point) {
        const {key,source} = bindings.get(binding);
        const context = ['Messages direct v1',binding,source,key.getPublicKey().toString('base64url'),point].join('\n');
        return Buffer.from(hkdfSync('sha256',key.computeSecret(Buffer.from(point,'base64url')),Buffer.from(binding),Buffer.from(context),32));
    }
    function cardURL(path, payload) {
        const url = config.sendblue ? 'data:?ver=1&mcp='+path+'&state='+payload : carrier+path+'#'+payload;
        if (url.length > 5000) throw Error('Reply too large.');
        return url;
    }
    function appCard(row,original,point,id,caption) {
        const data = sealInvocation(original,shared(row.binding,point),id,caption).split(',')[1];
        return cardURL('/d/'+row.binding+'/'+id,Buffer.from(data,'base64').toString('base64url'));
    }
    function save(row,data) {
        const table=bindings.get(row.binding).table;
        db.prepare('INSERT OR REPLACE INTO '+table+' VALUES(?,?)').run(row.id,seal.seal(row.id,data));
    }
    function load(row) {
        const binding = bindings.get(row.binding);
        if (!binding) return;
        const value = db.prepare('SELECT body FROM '+binding.table+' WHERE id=?').get(row.id);
        if (value) {
            try { return seal.open(row.id,value.body); }
            catch { return undefined; } // A rotated retention key cannot recover a previous capture.
        }
    }
    async function capture(turn,name,app,title) {
        purge();
        const pair = [...bindings].find(([,b]) => b.name === name);
        if (!pair || !app.html || app.result.isError || app.directUnsupported || Buffer.byteLength(app.html)>2*1024*1024) return;
        const [binding,b]=pair, id=nonce();
        if (!await directEndpoint(config.mcpServers[name],resolve)) return;
        let original;
        try {
            original=captureInvocation(app,b.source);
            if (sealInvocation(original,Buffer.alloc(32),id,title).split(',')[1].length + 140 > 5000) return;
        } catch { return; }
        if (db.prepare('SELECT count(*) AS n FROM direct_jobs WHERE scope=?').get(scope).n >= 256) return;
        db.exec('BEGIN IMMEDIATE');
        try {
            db.prepare("INSERT INTO direct_jobs(id,scope,turn,binding,until,created,state) VALUES(?,?,?,?,?,?,'ready')")
                .run(id,scope,tag(turn),binding,now()+Math.min(retention?.hours ?? 1,168)*60*minute,now());
            save({id,binding},{original,title});
            db.exec('COMMIT');
        } catch(error) { db.exec('ROLLBACK'); throw error; }
        return {id,label:title};
    }
    async function submit(id,card,success) {
        const pending = (async () => {
            const receipt = await send(card);
            if (config.sendblue && !['submitted','sent','delivered'].includes(receipt?.status)) return 'unconfirmed';
            db.prepare('UPDATE direct_jobs SET state=? WHERE id=?').run(success,id);
            if (success === 'submitted') {
                db.prepare('DELETE FROM direct_saved WHERE id=?').run(id);
                db.prepare('DELETE FROM direct_live WHERE id=?').run(id);
            }
            return 'submitted';
        })().catch(()=>'unconfirmed').finally(()=>active.delete(id));
        active.set(id,pending);
        return pending;
    }
    async function reply(turn,text,prepared) {
        const names = new Set(rows(turn).filter(row => row.state === 'ready').map(row => bindings.get(row.binding)?.name));
        const eligible = new Set(await Promise.all([...names].map(async name =>
            name && await directEndpoint(config.mcpServers[name],resolve) ? name : undefined)));
        // Read claims after DNS completes. Concurrent sends or resets may have changed them.
        purge();
        const jobs=rows(turn);
        if (!jobs.length) return {handled:false};
        if (prepared && JSON.stringify(prepared)!==JSON.stringify(jobs.map(row=>row.id))) throw Error('Reply batch changed.');
        const answer=tag(text);
        if (jobs.some(row=>row.answer && row.answer!==answer))
            return jobs.some(row=>['sending','ready','expired'].includes(row.state)) ? {handled:true,status:'unconfirmed'} : {handled:false};
        const pending=batches.get(turn);
        if (pending) return pending;
        const uncertain={handled:true,status:'unconfirmed'};
        if (jobs.some(row=>row.state==='sending' || row.state==='expired')) return uncertain;
        const ready=jobs.filter(row=>row.state==='ready');
        if (!ready.length) return {handled:true,status:'submitted'};
        const partlySent=ready.length!==jobs.length;
        if (config.sendblue && text.length>1024) return partlySent ? uncertain : {handled:false};
        const plan=[];
        for (const row of ready) {
            const data=load(row);
            if (!data || !eligible.has(bindings.get(row.binding).name)) return partlySent ? uncertain : {handled:false};
            const {source,key}=bindings.get(row.binding), point=getPeer(row.binding);
            const label=row.id===jobs.at(-1).id ? text:data.title;
            let url, challenge=null, until=null;
            if (point) url=appCard(row,data.original,point,row.id,label);
            else {
                challenge=nonce(); until=now()+10*minute;
                const invitation={binding:row.binding,source,challenge,until,sender:key.getPublicKey().toString('base64url')};
                url=cardURL('/i/'+row.id,Buffer.from(JSON.stringify(invitation)).toString('base64url'));
            }
            plan.push({row,data,challenge,until,success:point?'submitted':'invited',
                card:{url,label,id:row.id,...(!point && {subcaption:'Connect this device to open the app'})}});
        }
        const batch=(async () => {
            for (const {row,data,card,challenge,until,success} of plan) {
                db.exec('BEGIN IMMEDIATE');
                try {
                    save(row,{...data,label:card.label});
                    const claim=db.prepare("UPDATE direct_jobs SET state='sending',answer=?,challenge=?,inviteUntil=? WHERE id=? AND state='ready' AND until>?")
                        .run(answer,challenge,until,row.id,now());
                    if (!claim.changes) { db.exec('ROLLBACK'); return uncertain; }
                    db.exec('COMMIT');
                } catch(error) { db.exec('ROLLBACK'); throw error; }
                if (await submit(row.id,card,success)!=='submitted') return uncertain;
            }
            return {handled:true,status:'submitted'};
        })().finally(()=>batches.delete(turn));
        batches.set(turn,batch);
        return batch;
    }
    async function confirm(text,actor) {
        const match=directConfirmation.exec(text);
        if (!match || config.chatId!=='iMessage;-;'+actor) return false;
        const [,challenge,point,proof]=match;
        const invitation=db.prepare("SELECT * FROM direct_jobs WHERE scope=? AND challenge=? AND inviteUntil>? AND until>? AND state='invited'");
        const pending = invitation.get(scope,challenge,now(),now());
        const binding = pending && bindings.get(pending.binding);
        if (!binding || !await directEndpoint(config.mcpServers[binding.name],resolve)) return false;
        const row = invitation.get(scope,challenge,now(),now());
        if (!row) return false;
        const previous=getPeer(row.binding);
        if (previous && previous!==point) return false;
        const data=load(row);
        if (!data) return false;
        try {
            const expected=createHmac('sha256',shared(row.binding,point)).update('confirm\n'+challenge).digest();
            if (!timingSafeEqual(expected,Buffer.from(proof,'base64url'))) return false;
        } catch { return false; }
        const id=nonce(), url=appCard(row,data.original,point,id,data.label);
        db.exec('BEGIN IMMEDIATE');
        try {
            db.prepare('UPDATE direct_peers SET peer=? WHERE binding=?').run(point,row.binding);
            db.prepare("UPDATE direct_jobs SET state='sending',challenge=NULL WHERE id=?").run(row.id);
            db.exec('COMMIT');
        } catch(error) { db.exec('ROLLBACK'); throw error; }
        return (await submit(row.id,{id,url,label:data.label},'submitted'))==='submitted';
    }
    // This management operation is available only on the owner's private Unix
    // socket. Retire unanswered invitations together with the old device key.
    function reset(source) {
        if (typeof source !== 'string' || !Object.hasOwn(config.mcpServers,source) || active.size || batches.size) return false;
        // An unmatched legacy row could belong to this server. Keep it only when
        // its known scope or server rules out that possibility.
        const affected = '(scope=? OR scope IS NULL) AND (server=? OR server IS NULL)';
        db.exec('BEGIN IMMEDIATE');
        try {
            db.prepare('UPDATE direct_peers SET peer=NULL WHERE ' + affected).run(scope,source);
            db.prepare(`UPDATE direct_jobs SET state='expired',challenge=NULL,inviteUntil=NULL
                WHERE scope=? AND challenge IS NOT NULL AND binding IN
                (SELECT binding FROM direct_peers WHERE ${affected})`).run(scope,scope,source);
            db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
        return true;
    }
    purge();
    return {capture,reply,confirm,reset,purge,ids:turn=>rows(turn).map(row=>row.id),
        status:turn=>({cards:rows(turn).map(row=>['submitted','invited'].includes(row.state)?'submitted':'unconfirmed')})};
}
