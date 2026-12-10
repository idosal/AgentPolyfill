import http from 'node:http';
import { once } from 'node:events';
import { isIP } from 'node:net';
import { randomBytes, createHash } from 'node:crypto';
import { chmod, lstat, readFile } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { mirrorEligible, bubbleSender, sendblueSender, resultImage, resultPreview, resultReference } from './bubble-reply.mjs';
import { portableInbox } from './portable-inbox.mjs';
import { portableChannel } from './portable-channel.mjs';
import { agentRequest, canonical } from './agent-client.mjs';
import { connectServer } from './app-session.mjs';
import { captureAppSnapshot } from './app-snapshot.mjs';
import { SnapshotQueue } from './snapshot-queue.mjs';
import { requestBody, serveView } from './serve-view.mjs';

import { directReplies, directEndpoint } from './direct-replies.mjs';
import { receiverEnrollment } from './receiver-enrollment.mjs';
import { ownBrokerDirectory } from './broker-socket.mjs';
import { retainedResults } from './retained-results.mjs';
import { deliveryTracking } from './sendblue-status.mjs';

const config = JSON.parse(await readFile(process.argv[2], 'utf8'));
const { socket, chatId, serverName, mcpServers, approvedDomains = [] } = config;
const names = config.serverNames ?? [serverName];
if (!isAbsolute(socket) || !chatId || !Array.isArray(names) || !names.length || names.length > 32 ||
    new Set(names).size !== names.length || names.some(n => typeof n !== 'string' || !n || n.length > 128 ||
        !Object.hasOwn(mcpServers ?? {}, n)) || !Array.isArray(approvedDomains))
    throw Error('Invalid agent-service configuration.');
const directory = await lstat(dirname(socket));
if (!directory.isDirectory() || directory.uid !== process.getuid() || directory.mode & 0o077)
    throw Error('Use a private socket directory (mode 0700).');
if (process.argv.length > 3) {
    const [, , , command, source] = process.argv;
    if (command === '--print-pairing-link' && process.argv.length === 4) {
        const {url} = await agentRequest(socket,'/owner-pairing-link',{chatId});
        console.log(url);
        process.exit(0);
    }
    if (command !== '--reset-direct-receiver' || !names.includes(source) || process.argv.length !== 5)
        throw Error('Expected --print-pairing-link or --reset-direct-receiver SERVER.');
    const result = await agentRequest(socket,'/reset-direct-receiver',{chatId,source});
    if (!result.reset) throw Error('The direct receiver could not be reset. Check the source and pending submissions.');
    console.log('The next eligible reply requires a new device confirmation.');
    process.exit(0);
}
const directoryLock = await ownBrokerDirectory(socket);
const receipts = new DatabaseSync(join(dirname(socket), 'invocations.sqlite'));
if (config.nativeDelivery !== undefined && !['direct','gateway'].includes(config.nativeDelivery))
    throw Error('nativeDelivery must be direct or gateway.');
const directMode = !config.portableChannel && !!(config.sendblue || config.blooio) && config.nativeDelivery !== 'gateway';
const archive = !directMode && retainedResults(receipts, config, names);
const secret = archive?.identity?.secret ?? randomBytes(32).toString('base64url'),
    roles = {},
    views = new Map(),
    calls = new Map();
const board = createHash('sha256').update(secret).digest('hex').slice(0,32);
if (config.sendblue && config.blooio) throw Error('Choose one native reply provider per conversation.');
const sender = config.sendblue ? sendblueSender(config.sendblue, chatId) : bubbleSender(config.blooio, chatId);
const directHost = directMode ? directReplies(receipts,config,sender) : undefined;
const devices = sender && !directMode && !config.portableChannel ? receiverEnrollment(receipts, board, chatId) : undefined;
const cardReference = id => resultReference(board, id, devices ? roles.host.origin : undefined);
const resultExists = id => Boolean(activeItem(id) || archive?.has(id));
const receiptFor = id => activeItem(id)?.delivery ?? archive?.metadata(id)?.delivery;
const tracking = !directMode && config.sendblue && deliveryTracking({config:config.sendblue, origin:config.endpoints?.host?.origin,
    chatId, secret, reference:cardReference, legacyReference:id => resultReference(board,id), read:receiptFor, lookup:sender.lookup, save(id,delivery) {
        archive?.update(id, {delivery});
        const item = activeItem(id);
        if (item) item.delivery = delivery;
    }});
const deliver = sender && (async card => {
    tracking?.start(card.id);
    const receipt = await sender({...card, statusCallback:tracking?.address(card.id)});
    tracking?.acknowledge(card.id,receipt);
    if (['declined','failed','unconfirmed'].includes(receiptFor(card.id)?.status)) throw Error('Provider has not acknowledged the card.');
});
const nativeReplies = deliver && !config.portableChannel ? archive?.replies : undefined;
const pendingDeliveries = new Map();
const preview = (config.sendblue ?? config.blooio)?.preview;
// Expired WebViews may still exist in a client. Never reassign a local
// invocation origin during this service lifetime, even after its listener closes.
const usedViewPorts = new Set();
const snapshots = new SnapshotQueue();
const servers = new Set(),
    lifetime = 60 * 60 * 1000;
const upstreams = new Map(), restoring = new Map();
let portable, refreshing, catalogLoaded = false, archiveTimer, inboxCleanup, routes = new Map(),
    stopped = false,
    sequence = 0,
    pending = 0;
// Only local agent adapters assign a session. The View receives no routing identifier.
const sessionContexts = new Map();
receipts.exec('CREATE TABLE IF NOT EXISTS invocations (id TEXT PRIMARY KEY) WITHOUT ROWID');
const reserve = receipts.prepare('INSERT OR IGNORE INTO invocations(id) VALUES (?)');
const receiptExists = receipts.prepare('SELECT 1 FROM invocations WHERE id=?');
function reserveCall(callId, source, turn) {
    const hash = parts => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
    receipts.exec('BEGIN IMMEDIATE');
    try {
        // Read old single-server receipts and also write one for a rollback to that version.
        const operation = hash([chatId, callId]);
        if (Object.keys(mcpServers).some(n => receiptExists.get(hash([chatId, n, callId]))) ||
            !reserve.run(operation).changes) throw Error('Original invocation has ended.');
        reserve.run(hash([chatId, source, callId]));
        if (turn) nativeReplies.begin(turn,operation);
        receipts.exec('COMMIT');
        if (turn) return {turn,operation};
    } catch (error) {
        receipts.exec('ROLLBACK');
        throw error;
    }
}
const send = (res, status, body) => {
    res.writeHead(status, {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
    });
    res.end(JSON.stringify(body));
};
// UIKit emits baseline JPEGs. Check the declared geometry before retaining a
// frame; the paired receiver independently decodes its bounded thumbnail.
function validPreviewJpeg(bytes) {
    if (bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9)
        return false;
    let bounded = false, pos = 2;
    while (pos + 4 < bytes.length && bytes[pos] === 0xff) {
        const marker = bytes[pos + 1], length = bytes.readUInt16BE(pos + 2);
        if (length < 2 || pos + 2 + length > bytes.length - 2) return false;
        if (marker === 0xc0 || marker === 0xc2) {
            if (length < 11 || bytes[pos + 4] !== 8) return false;
            const h = bytes.readUInt16BE(pos + 5), w = bytes.readUInt16BE(pos + 7);
            bounded = h > 0 && h <= 1024 && w > 0 && w <= 1024;
        }
        if (marker === 0xda) return bounded && length >= 8 && pos + 2 + length < bytes.length - 2;
        pos += length + 2;
    }
    return false;
}
async function onWeb(role, req, res) {
    if (role !== 'view' && req.headers.host !== new URL(roles[role].origin).host) return send(res, 404, {});
    const path = req.url;
    const authorized = digest => req.headers.authorization === 'Bearer ' + secret ||
        devices?.authorized(req,roles.host.origin,digest);
    const enrollment = /^\/receiver\/([a-f0-9]{32})\/([A-Za-z0-9_-]{32})$/.exec(path);
    if (devices && role === 'host' && enrollment && req.method === 'POST') {
        const length = Number(req.headers['content-length']);
        if (req.headers.origin || req.headers['content-type'] !== 'application/json' ||
            !Number.isSafeInteger(length) || length < 1 || length > 512 ||
            enrollment[1] !== board || !resultExists(enrollment[2])) return send(res,404,{});
        const {point} = await requestBody(req);
        const confirmation = devices.begin(enrollment[2],point);
        if (!confirmation) return send(res,429,{});
        return send(res,200,{confirmation,name:names.join(', '),approvedDomains});
    }
    const callback = /^\/sendblue-status\/([A-Za-z0-9_-]{32})\/([A-Za-z0-9_-]{43})$/.exec(path);
    if (role === 'host' && callback && req.method === 'POST') {
        const [,id,token] = callback;
        if (!tracking?.authorize(id,token,req.headers['sb-signing-secret'])) return send(res,403,{});
        return send(res,tracking.callback(id,await requestBody(req)) ? 200 : 404,{});
    }
    if (devices && role === 'host' && path === '/receiver/ready' && req.method === 'GET')
        return send(res,authorized() ? 200 : 403,{});
    if (role === 'host' && path === '/inbox' && req.method === 'GET') {
        if (!authorized()) return send(res, 403, {});
        return send(res, 200, {
            name: names.join(', '), chatId,
            approvedDomains,
            items: inboxItems(),
        });
    }
    const match = /^\/v\/([A-Za-z0-9_-]{32})(\/.*)$/.exec(path);
    if (!match) return send(res, 404, {});
    const nativeRead = role === 'host' && ['/open', '/preview'].includes(match[2]) && req.method === 'GET';
    if (nativeRead && !authorized()) return send(res, 403, {});
    let item = activeItem(match[1]);
    if (!item && nativeRead) item = await restore(match[1]);
    if (!item) return send(res, 404, {});
    if (nativeRead) {
        if (match[2] === '/preview') {
            requestSnapshot(item);
            const tag = '"' + item.etag + '-' + item.revision + '"';
            res.setHeader('etag', tag);
            if (req.headers['if-none-match'] === tag) return send(res, 304, {});
            return send(res, 200, { caption: item.caption ?? item.title, subcaption: item.subcaption,
                image: item.image, ...(item.mirrorKey && {live: true}), ...(item.mirrored && {mirrored:true}) });
        }
        return send(res, 200, { url: item.view.url, mirrorKey: item.mirrorKey });
    }
    if (role === 'host' && match[2] === '/preview-frame' && req.method === 'PUT') {
        const signedDigest = req.headers['x-receiver-body-sha256'];
        if (!item.mirrorKey || !authorized(signedDigest) ||
            req.headers['x-preview-key'] !== item.mirrorKey || req.headers.origin) return send(res, 403, {});
        const size = Number(req.headers['content-length']);
        if (req.headers['content-type'] !== 'image/jpeg' || !Number.isSafeInteger(size) ||
            size < 4 || size > 128 * 1024) return send(res, 400, {});
        if (Date.now() - (item.lastWrite ?? 0) < 1000) return send(res, 429, {});
        item.lastWrite = Date.now();
        const chunks = [];
        let length = 0;
        for await (const chunk of req) {
            length += chunk.length;
            if (length > size) return send(res, 400, {});
            chunks.push(chunk);
        }
        const bytes = Buffer.concat(chunks);
        if (req.headers.authorization?.startsWith('MCPDevice ') &&
            createHash('sha256').update(bytes).digest('hex') !== signedDigest) return send(res,403,{});
        if (length !== size || !validPreviewJpeg(bytes)) return send(res, 400, {});
        if (activeItem(item.id) !== item) return send(res, 404, {});
        item.renderSnapshot = undefined;
        snapshots.cancel(item);
        item.image = {mimeType:'image/jpeg', data:bytes.toString('base64')};
        item.mirrored = true;
        item.revision++;
        archive?.update(item.id, {image:item.image, mirrored:true});
        return send(res, 200, {});
    }
    if (role === 'view' && item.privateListener) return send(res, 404, {});
    return item.view.handle(role, req, res);
}
async function refresh() {
    if (refreshing) return refreshing;
    refreshing = (async () => {
        const groups = await Promise.all(names.map(async source => {
            let upstream = upstreams.get(source);
            try {
                if (!upstream) {
                    upstream = await connectServer({...mcpServers[source], view_origin:roles.view?.origin,
                        directCapture:directMode});
                    if (stopped) { await upstream.close(); throw Error('Service closed.'); }
                    upstreams.set(source, upstream);
                    upstream.onClose(() => {
                        if (upstreams.get(source) === upstream) upstreams.delete(source);
                    });
                }
                return (await upstream.modelTools()).map(original => {
                    // The source prefix is unambiguous even when two servers expose the same tool.
                    const plain = /^[A-Za-z0-9-]+$/.test(source) && /^[A-Za-z0-9_-]+$/.test(original.name)
                        && !source.startsWith('hash-') && source.length + original.name.length <= 53;
                    const name = names.length === 1 ? original.name : plain ? source + '__' + original.name :
                        'hash-' + createHash('sha256').update(JSON.stringify([source, original.name])).digest('hex').slice(0,48);
                    return {source, upstream, original, descriptor:{...original, name}};
                });
            } catch {
                console.error(JSON.stringify({server:source, status:'catalog-unavailable'}));
                return [];
            }
        }));
        const next = new Map();
        for (const route of groups.flat()) {
            if (next.has(route.descriptor.name)) throw Error('Ambiguous tool catalog.');
            next.set(route.descriptor.name, route);
        }
        routes = next;
        catalogLoaded = true;
        return [...routes.values()].map(r => r.descriptor);
    })();
    try { return await refreshing; } finally { refreshing = undefined; }
}
async function invoke(input, dispatchTool) {
    const { tool, args, callId, descriptor, turn, agentSession } = input;
    if (agentSession !== undefined && (typeof agentSession !== 'string' ||
        !/^(?:hermes|claude|portable):[A-Za-z0-9_.:-]{1,200}$/.test(agentSession))) throw Error('Invalid agent session.');
    if (deliver && (typeof turn !== 'string' || !turn || turn.length > 300)) throw Error('Missing inbound event.');
    if (typeof callId !== 'string' || !callId || callId.length > 300) throw Error('Missing invocation ID.');
    const signature = createHash('sha256')
        .update(JSON.stringify(canonical([tool, args, descriptor, turn ?? null, agentSession ?? null])))
        .digest('hex');
    if (!catalogLoaded) await refresh();
    const previous = calls.get(callId);
    if (previous) {
        if (previous.signature !== signature) throw Error('Invocation ID already used.');
        return previous.promise;
    }
    if (calls.size >= 2048 || views.size + pending >= 128) throw Error('Session capacity reached.');
    const route = routes.get(tool);
    if (!route || route.upstream !== upstreams.get(route.source) || !isDeepStrictEqual(descriptor, route.descriptor)) throw Error('Catalog changed. Refresh tools.');
    const direct = nativeReplies && ((agentSession?.startsWith('claude:') && turn.startsWith(agentSession+':')) ||
        (agentSession?.startsWith('hermes:') && turn.startsWith('hermes:')));
    const attempt = reserveCall(callId, route.source, direct ? turn : undefined);
    let producedApp = false;
    pending++;
    const promise = (async () => {
        const {original:approved, source, upstream} = route;
        const app = await upstream.invoke(approved.name, args, { expectedTool: approved, dispatchTool,
            directEligible:directMode && !!await directEndpoint(mcpServers[source]) });
        producedApp = !!app.html;
        const result = { content: app.result.content ?? [], isError: !!app.result.isError };
        if (!app.html) {
            const { _meta, ...publicResult } = app.result;
            return { result: publicResult };
        }
        if (directHost) {
            const { _meta, ...publicResult } = app.result;
            const label = String(approved.title || approved.name).slice(0,120);
            let invocation;
            try { invocation = await directHost.capture(turn,source,app,label); }
            catch { console.error(JSON.stringify({server:source,status:'direct-capture-unavailable'})); }
            return invocation ? {result,invocation} : {result:publicResult};
        }
        const id = randomBytes(24).toString('base64url');
        const label = String(approved.title || approved.name).slice(0, 120);
        const title = (names.length > 1 ? source + ' · ' : '') + label + ' · ' + ++sequence;
        const image = config.sendblue ? resultImage(approved, app.result, preview?.resultImages) : undefined;
        const subcaption = resultPreview(approved, app.result, preview?.textTools);
        // The journal owns native reply routing, including expiry. A still-open
        // view must not become an alternate delivery path after the journal expires.
        const item = await mount(id, source, app, {title, image, subcaption, turn:attempt ? undefined : turn},
            Date.now()+lifetime, agentSession);
        archive?.save(id, source, title, app, {subcaption,image}, attempt);
        startSnapshot(item, app, source);
        return { result, invocation: { id, label: title } };
    })().finally(() => {
        // Once an app exists, only the archive write may clear its opening marker.
        // A storage failure must leave an incomplete batch undeliverable.
        if (attempt && !producedApp && !stopped) nativeReplies.settle(attempt);
        pending--;
        setTimeout(() => calls.delete(callId), lifetime).unref();
    });
    // Keep failed outcomes as well. A lost reply may follow a successful upstream write.
    calls.set(callId, { signature, turn, promise });
    return promise;
}
function requestSnapshot(item) {
    // A visible bubble can retry admission on its next authenticated preview read.
    if (item.renderSnapshot && Date.now() >= (item.retryPreviewAt ?? 0) &&
        snapshots.enqueue(item, item.renderSnapshot)) item.renderSnapshot = undefined;
}
function startSnapshot(item, app, source) {
    if (!item.mirrorKey || item.image) return;
    async function render(signal) {
        if (activeItem(item.id) !== item) return;
        let thumbnail;
        try {
            thumbnail = await captureAppSnapshot(app, source, signal);
        } catch {
            if (!signal.aborted && activeItem(item.id) === item && !item.image && !item.retryPreviewAt) {
                // Another authenticated read may retry the saved view once after a browser failure.
                item.retryPreviewAt = Date.now() + 2000;
                item.renderSnapshot = render;
            }
            return;
        }
        if (!thumbnail || signal.aborted || activeItem(item.id) !== item || item.mirrored) return;
        item.image = thumbnail;
        item.revision++;
        archive?.update(item.id, {image:thumbnail});
    }
    item.renderSnapshot = render;
    requestSnapshot(item);
}
function inboxItems() {
    const items = new Map((archive?.list() ?? []).map(item => [item.id,item]));
    for (const [id, item] of views) if (activeItem(id)) items.set(id, {id,title:item.title});
    return [...items.values()].reverse();
}
function activeItem(id) {
    const item = views.get(id);
    if (item && (Date.now() >= item.expires || (item.retained && !archive.has(id)))) {
        item.expire();
        return;
    }
    return item;
}
async function restore(id) {
    if (restoring.has(id)) return restoring.get(id);
    const saved = archive?.read(id);
    if (!saved) return;
    const {meta, app, expires} = saved;
    if (restoring.size >= 128) throw Error('Recovery capacity reached.');
    const promise = mount(id, meta.source, {...app, capabilities:{}, revisions:{tools:0,resources:0}},
        {title:meta.title, subcaption:meta.subcaption, caption:meta.caption, image:meta.image, mirrored:meta.mirrored},
        expires, undefined, true);
    const ready = promise.then(() => {
        const item = activeItem(id);
        if (item) startSnapshot(item, app, meta.source);
        return item;
    });
    restoring.set(id, ready);
    try { return await ready; } finally { restoring.delete(id); }
}
async function mount(id, source, app, metadata, expires, agentSession, retained = false) {
    const paired =
        !app.warnings.length &&
        Object.values(app.csp)
            .flat()
            .every((domain) => approvedDomains.includes(domain));
    const prefix = '/v/' + id;
    const endpoint = config.endpoints?.view;
    let privateListener, view, viewRoles = roles;
    if (!app.domain && app.csp.frameDomains?.includes('blob:')) {
        if (!endpoint?.origin) {
            privateListener = await listenOnFreshViewPort((req, res) => {
                if (!view || !activeItem(id) || !req.url.startsWith(prefix + '/')) return send(res, 404, {});
                return view.handle('view', req, res);
            });
            viewRoles = {...roles, view:{origin:'http://127.0.0.1:' + privateListener.address().port}};
        } else if (endpoint.invocationSubdomains === true) {
            const url = new URL(endpoint.origin);
            url.hostname = createHash('sha256').update(id).digest('hex').slice(0, 48) + '.' + url.hostname;
            if (url.origin === roles.host.origin || url.origin === roles.proxy.origin || url.origin === endpoint.origin)
                throw Error('Invocation view requires a separate origin.');
            viewRoles = {...roles, view:{origin:url.origin}};
        }
    }
    const closeListener = () => {
        if (privateListener?.listening) { privateListener.close(); privateListener.closeAllConnections(); }
    };
    try {
        view = serveView({ ...app, close: async () => { closeListener(); } }, source, viewRoles, {
            prefix, retained, isolatedView: viewRoles !== roles, paired,
            updateContext: agentSession && (params => {
                sessionContexts.set(agentSession, {id, context:{server:source, tool:app.tool.name, ...params}});
            }),
        });
        if (stopped) throw Error('Service closed.');
    } catch (error) { closeListener(); throw error; }
    const mirrorKey = config.sendblue && paired && mirrorEligible(app, preview?.appSnapshots)
        ? randomBytes(32).toString('base64url') : undefined;
    const item = {id, ...metadata, view, privateListener, mirrorKey, expires, retained,
        revision:0, etag:randomBytes(8).toString('hex')};
    views.set(id, item);
    const timer = setTimeout(() => item.expire(), Math.max(0, expires-Date.now())).unref();
    item.expire = () => {
        if (views.get(id) !== item) return;
        clearTimeout(timer);
        item.renderSnapshot = undefined;
        snapshots.cancel(item);
        views.delete(id);
        if (sessionContexts.get(agentSession)?.id === id) sessionContexts.delete(agentSession);
        void view.close();
    };
    return item;
}
async function prepareReply(turn) {
    if (typeof turn !== 'string' || !turn) throw Error('Invalid reply turn.');
    // Native agents can submit their answer while a tool from the same message is still running.
    const opening = [...calls.values()].filter(call => call.turn === turn);
    await Promise.allSettled(opening.map(call => call.promise));
    if (directHost) return directHost.ids(turn);
    const retained = nativeReplies?.get(turn);
    if (retained) return retained.items.map(item => item.id);
    const items = [...views.values()].filter((item) => item.turn === turn);
    return items.map(item => item.id);
}
async function replyStatus(turn) {
    const ids = await prepareReply(turn);
    if (directHost) return directHost.status(turn);
    const cards = await Promise.all(ids.map(async id => {
        if (tracking) return tracking.status(id);
        const state = nativeReplies?.get(turn)?.items.find(item => item.id === id)?.state;
        return (await activeItem(id)?.submission) ?? (state === 'submitted' ? 'submitted' : 'unconfirmed');
    }));
    return {cards};
}
function outcome(ids,states) {
    const cards = ids.map((id,i) => receiptFor(id)?.status ?? states[i]);
    for (const failure of ['declined','failed','unconfirmed']) if (cards.includes(failure)) return failure;
    return cards.every(s => s === 'delivered') ? 'delivered' : 'submitted';
}
// The outbound adapter supplies the actual answer only after the agent finishes its turn.
async function reply({turn, text, prepared}, beforeDelivery) {
    if (typeof turn !== 'string' || !turn || typeof text !== 'string' || !text.trim())
        throw Error('Invalid reply.');
    if (!deliver) return { handled: false };
    const ids = prepared ?? await prepareReply(turn);
    if (directHost) return directHost.reply(turn,text,ids);
    if (!Array.isArray(ids) || ids.length > 128) throw Error('Invalid reply references.');
    const retained = nativeReplies?.get(turn);
    if (retained) return deliverRetainedTurn(turn, text, ids, retained);
    const items = ids.map(id => views.get(id));
    if (items.some(item => !item || item.turn !== turn)) throw Error('Reply reference expired or belongs to a different message.');
    if (!items.length) return { handled: false };
    const latest = items.at(-1);
    // A later ordinary follow-up to the same event still goes through its normal transport.
    if (latest.answer !== undefined && latest.answer !== text) return { handled: false };
    latest.answer = text;
    // A pending tool call can outlive the admission that started this reply.
    if (beforeDelivery) await beforeDelivery();
    // Several app tools may contribute to one answer. The newest bubble carries the
    // answer, and each earlier bubble opens its own original invocation.
    for (const item of items) {
        const caption = item === latest ? text : item.title;
        if (!item.submission) {
            archive?.update(item.id, {caption});
            item.caption = caption;
            item.revision++;
            item.submission = deliver({ url: cardReference(item.id), label: caption, id: item.id,
                subcaption: item.subcaption })
                .then(() => 'submitted', () => 'unconfirmed');
        }
    }
    const states = await Promise.all(items.map((item) => item.submission));
    return { handled: true, status: outcome(ids,states) };
}
// This runs only for direct native adapters. Their existing final-reply path supplies
// the current inbound event. A broker restart alone must never initiate a delivery.
async function deliverRetainedTurn(turn, text, ids, record) {
    const entries = record.items;
    // A trusted receipt can arrive after the gateway lost the original HTTP acknowledgement.
    for (const entry of entries) {
        if (entry.state === 'submitting' && ['submitted','sent','delivered'].includes(receiptFor(entry.id)?.status)) {
            nativeReplies.confirm(turn,entry.id);
            entry.state = 'submitted';
        }
    }
    if (!isDeepStrictEqual(ids, entries.map(entry => entry.id))) throw Error('Prepared reply references changed.');
    const uncertain = {handled:true, status:'unconfirmed'};
    if (record.opening.length) return uncertain;
    const latest = entries.at(-1), answer = nativeReplies.answerTag(text);
    if (latest.answer && latest.answer !== answer) {
        return entries.every(e => e.state === 'submitted') ? {handled:false} : uncertain;
    }

    const outgoing = [];
    const earlier = [];
    for (const entry of entries) {
        if (entry.state) {
            if (entry.state !== 'submitted') earlier.push(pendingDeliveries.get(entry.id) ?? 'unconfirmed');
            continue;
        }
        const live = activeItem(entry.id);
        const item = live ?? archive.read(entry.id)?.meta;
        if (!item) return uncertain;
        const caption = entry === latest ? text : item.title;
        outgoing.push({id:entry.id, caption, subcaption:item.subcaption, live});
    }
    if (outgoing.length) {
        // Claim the entire batch durably before the first network write. A crash
        // after a claim but before an acknowledgement leaves its outcome unknown.
        latest.answer = answer;
        for (const entry of entries) entry.state ??= 'submitting';
        nativeReplies.write(record);
        for (const {id,caption,live} of outgoing) {
            archive.update(id, {caption});
            if (live) { live.caption = caption; live.revision++; }
        }
        // The final answer belongs on the last card. Wait for each provider
        // acknowledgement before sending the next card from this turn.
        let prior = Promise.all(earlier).then(states => states.includes('unconfirmed') ? 'unconfirmed' : 'submitted');
        for (const {id,caption,subcaption} of outgoing) {
            const pending = prior.then(async status => {
                if (status !== 'submitted') return status;
                await deliver({url:cardReference(id), label:caption,id,subcaption});
                nativeReplies.confirm(turn,id);
                return 'submitted';
            }).catch(() => 'unconfirmed').finally(() => pendingDeliveries.delete(id));
            pendingDeliveries.set(id,pending);
            prior = pending;
        }
    }
    const states = await Promise.all(entries.map(entry => pendingDeliveries.get(entry.id) ??
        (entry.state === 'submitted' ? 'submitted' : 'unconfirmed')));
    return {handled:true, status:outcome(ids,states)};
}
async function agent(req, res) {
    if (req.method !== 'POST') return send(res, 405, {});
    const data = await requestBody(req);
    if (req.url === '/owner-pairing-link' && !directMode && data.chatId === chatId)
        return send(res,200,{url:roles.host.origin + '/pair#' + secret});
    if (portable && !req.url.startsWith('/portable/')) return send(res, 409, {});
    if (req.url === '/catalog') return send(res, 200, { tools: await refresh(), chatId, nativeReplies: !!deliver });
    if (req.url.startsWith('/portable/')) {
        if (!portable) return send(res, 404, {});
        const action = req.url.slice('/portable/'.length);
        if (action === 'catalog') return send(res, 200, { host: config.portableChannel.host, tools: await refresh() });
        return send(res, 200, await portable.handle(action, data));
    }
    if (data.chatId !== chatId) return send(res, 403, {});
    if (req.url === '/reset-direct-receiver' && directHost)
        return send(res,200,{reset:directHost.reset(data.source)});
    if (req.url === '/receiver-confirm' && directHost)
        return send(res,200,{approved:await directHost.confirm(data.text,data.actor)});
    if (req.url === '/receiver-confirm' && devices)
        return send(res,200,{approved:devices.confirm(data.text,data.actor,resultExists)});
    if (req.url === '/model-context')
        return send(res, 200, {context:sessionContexts.get(data.agentSession)?.context ?? null});
    if (req.url === '/prepare-reply') return send(res, 200, { ids: await prepareReply(data.turn) });
    if (req.url === '/reply-status') return send(res,200,await replyStatus(data.turn));
    if (req.url === '/reply') return send(res, 200, await reply(data));
    if (req.url !== '/invoke') return send(res, 404, {});
    try {
        return send(res, 200, await invoke(data));
    } catch {
        return send(res, 409, {
            error: 'Invocation unavailable. Do not repeat the tool to recover a delivery.',
        });
    }
}
async function listen(handler, port) {
    const server = http.createServer((req, res) => {
        Promise.resolve(handler(req, res)).catch(() => {
            if (!res.headersSent) send(res, 400, {});
            else res.destroy();
        });
    });
    servers.add(server);
    server.once('close', () => servers.delete(server));
    if (typeof port === 'string') server.listen(port);
    else server.listen(port, '127.0.0.1');
    await once(server, 'listening');
    return server;
}
async function listenOnFreshViewPort(handler) {
    for (let attempt = 0; attempt < 16; attempt++) {
        const listener = await listen(handler, 0);
        const port = listener.address().port;
        if (!usedViewPorts.has(port) && (!archive || archive.reservePort(port))) {
            usedViewPorts.add(port);
            return listener;
        }
        listener.close();
    }
    throw Error('No fresh invocation origin available.');
}
// A full disk can delay housekeeping. Reads still check the item expiry.
function periodicPrune(store, prune) {
    return setInterval(() => {
        try { prune(); }
        catch { console.error(JSON.stringify({store, status:'prune-deferred'})); }
    }, 60000).unref();
}

async function close() {
    if (stopped) return;
    stopped = true;
    snapshots.close();
    for (const s of servers) {
        if (s.listening) {
            s.close();
            s.closeAllConnections();
        }
    }
    await portable?.close();
    clearInterval(archiveTimer);
    clearInterval(inboxCleanup);
    receipts.close();
    for (const i of views.values()) await i.view.close();
    await Promise.allSettled([...upstreams.values()].map(upstream => upstream.close()));
    directoryLock.close();
}
try {
    const ports = {};
    for (const role of directMode ? [] : ['host', 'proxy', 'view']) {
        const endpoint = config.endpoints?.[role] ?? {};
        const s = await listen((req, res) => onWeb(role, req, res), endpoint.port || archive?.identity?.ports[role] || 0);
        ports[role] = s.address().port;
        const origin = endpoint.origin ?? 'http://127.0.0.1:' + s.address().port;
        if (endpoint.origin && (!origin.startsWith('https://') || new URL(origin).origin !== origin))
            throw Error('Expected an HTTPS origin.');
        if (role === 'view' && endpoint.invocationSubdomains === true) {
            const hostname = new URL(origin).hostname;
            if (!endpoint.origin || isIP(hostname) || hostname.includes(':') || hostname.length > 200)
                throw Error('Invocation subdomains require a DNS name and HTTPS wildcard routing.');
        }
        roles[role] = { origin };
    }
    if (!directMode && new Set(Object.values(roles).map((r) => r.origin)).size !== 3)
        throw Error('Use distinct host, proxy and view origins.');
    if (directHost) archiveTimer = periodicPrune('direct-replies',directHost.purge);
    if (archive && !archive.identity) archive.saveIdentity({secret, ports});
    if (archive) {
        archiveTimer = periodicPrune('retained-results', archive.prune);
        process.once('SIGUSR2', () => { portable?.reset(); archive.revoke(); void close(); });
    }
    // Receiver-only startup also works when the original upstream is offline.
    if (config.portableChannel) {
        if (!deliver) throw Error('Portable iMessage replies require a native sender.');
        const inbox = portableInbox(receipts, config);
        portable = await portableChannel(config.portableChannel, {
            chatId, invoke, reply, replyStatus, canonical, context: session => sessionContexts.get(session)?.context,
            inbox,
            enrollment: code => console.log('One-use agent pairing code: ' + code),
        });
        inboxCleanup = periodicPrune('portable-inbox', inbox.expire);
    }
    await listen(agent, socket);
    await chmod(socket, 0o600);
    if (directMode) console.log('Native Messages direct delivery ready.');
    else console.log('Messages gateway ready.');
    if (portable) {
        portable.enrollment();
        process.on('SIGHUP', portable.reset);
    }
    process.once('SIGTERM', close);
    process.once('SIGINT', close);
} catch (e) {
    await close();
    throw e;
}
