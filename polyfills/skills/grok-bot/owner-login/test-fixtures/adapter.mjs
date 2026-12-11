import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Helper, newThread, temp } from '../../../../events/codex/test/harness.ts';
import { protectedServer } from './servers.mjs';

export async function exercise(family) {
    const fixture = await protectedServer(family);
    const dir = temp(), home = join(dir, '.codex');
    mkdirSync(home);
    writeFileSync(join(home, 'config.toml'), '[mcp_servers.tickets]\nurl = '+JSON.stringify(fixture.resource)+'\n[mcp_servers.tickets.oauth]\n');
    const env = {...process.env, HOME:dir, USERPROFILE:dir, CODEX_HOME:home, MCP_EVENTS_RELAY:'off',
        FIXTURE_ISSUER:fixture.origin, NODE_OPTIONS:'--import='+new URL('./guard.mjs', import.meta.url).href};
    const entry = fileURLToPath(new URL('../../../..'+'/'+family+'/codex/src/helper.ts', import.meta.url));
    const thread = newThread();
    const load = family === 'skills';
    const tool = load ? 'load_skill' : 'watch_event';
    const args = load ? {server:'tickets',uri:'skill://ticket-triage/SKILL.md'} : {server:'tickets',event:'ticket.created'};
    const read = load ? 'list_skills' : 'list_event_types';
    const action = {server:'tickets',action:'sign_in'};
    let helper;
    try {
        helper = new Helper({...env,FIXTURE_NO_KEYCHAIN:'1'}, entry);
        assert.match((await helper.call(tool,args,thread)).text, /Keychain/);
        assert.match((await helper.call('publisher_login',action,thread)).text, /Keychain/);
        assert.equal(helper.forms.length, 0);
        await helper.stop();
        helper = new Helper(env, entry);
        assert.match((await helper.call(tool,args,thread)).text, /publisher_login/);
        assert.match((await helper.call('publisher_login',action,thread,'exec')).text, /interactive/);
        assert.equal(helper.forms.length,0);
        for (const result of [{action:'decline'}, {action:'cancel'}]) {
            helper.answerForm = () => result;
            assert.match((await helper.call('publisher_login',action,thread)).text, /declined/);
        }
        assert.equal(fixture.counts.register,0);
        helper.answerForm = form => {
            if (form.message.includes('sign in') || form.message.includes('Sign out')) {
                for (const value of ['tickets',fixture.origin,fixture.resource]) assert.ok(form.message.includes(value));
                return {action:'accept',content:{decision:'on'}};
            }
            assert.ok(load && form.message.includes('ticket-triage'));
            return {action:'accept',content:{decision:'load'}};
        };
        assert.match((await helper.call('publisher_login',action,thread)).text, /Signed in/);
        assert.equal(fixture.counts.consent,1);
        fixture.expire();
        const answer = await helper.call(tool,args,thread);
        assert.match(answer.text, load ? /Body of ticket-triage/ : /Watching tickets/);
        assert.equal(fixture.counts.refresh,1);
        assert.match((await helper.call('publisher_login',{...action,action:'sign_out'},thread)).text,/Signed out/);
        assert.equal(fixture.counts.revoke,2);
        assert.match((await helper.call('publisher_login',action,thread)).text, /Signed in/);
        fixture.revoke();
        // Exercise an uncached read. The Events watch polls continuously.
        if (load) await helper.call(tool,args,newThread()); else await helper.call(tool,args,thread);
        for (let i=0; i<30; i++) {
            if ((await helper.call(read,{},thread)).text.includes('refused the saved grant')) return;
            await new Promise(resolve=>setTimeout(resolve,150));
        }
        assert.fail('Revoked grant was not reported.');
    } finally {
        await helper?.stop();
        await fixture.close();
    }
}
