import assert from 'node:assert/strict';
import { join } from 'node:path';
import { retainedMobileResults } from '../retention.mjs';
import { approvalTickets, mobileSessions, toolDispatches } from '../sessions.mjs';

export async function observe(scratch) {
    const config = {file:join(scratch,'retained.sqlite'),scope:'mobile trace',key:Buffer.alloc(32,7)};
    const host = 'https://mobile.invalid';
    let clock = 0, calls = 0;
    const now = () => clock, id = 'trace-result';
    let store = retainedMobileResults(config);
    const connect = () => mobileSessions({store,host,now,claimMs:1});
    let sessions = connect();
    try {
        const trace = [{state:{calls,saved:false,clock,active:false,approved:false}}];
        const dispatches = toolDispatches();
        const captured = {args:{value:1},result:{content:[{type:'text',text:'original result'}]}};
        if (dispatches.reserve(1)) {
            calls++;
            store.save(id,20,captured,now());
        }
        if (dispatches.reserve(1)) calls++;
        assert.equal(calls,1);
        trace.push({action:'Capture',state:{calls,saved:true}});
        const issue = () => new URL(sessions.issue(id,store.read(id,now()))).hash.slice(1);
        const expired = issue();
        trace.push({action:'Issue',state:{uses:0,claimUntil:1}});
        clock++;
        assert.equal(sessions.claim(expired),undefined);
        trace.push({action:'Tick',state:{clock}});
        const original = issue();
        trace.push({action:'Issue',state:{uses:0,claimUntil:2}});
        const {grant,bearer} = sessions.claim(original);
        assert.equal(sessions.claim(original),undefined);
        trace.push({action:'Claim',state:{uses:1,active:true}});
        const tickets = approvalTickets({now});
        const offer = () => tickets.offer(grant,() => store.saveContext(id,{text:'approved'},now()));
        const denied = offer();
        trace.push({action:'Offer',state:{pending:true}});
        assert.equal(await tickets.decide(grant,denied,false),undefined);
        assert.equal(await tickets.decide(grant,denied,true),undefined);
        assert.equal(store.read(id,now()).context,undefined);
        trace.push({action:'Deny',state:{pending:false,approved:false}});
        const approved = offer();
        trace.push({action:'Offer',state:{pending:true}});
        assert.deepEqual(await tickets.decide(grant,approved,true),{result:true});
        trace.push({action:'Approve',state:{pending:false,approved:true}});
        assert.deepEqual(store.read(id,now()).context,{text:'approved'});
        trace.push({action:'Read',state:{delivered:true}});
        store.close();
        store = retainedMobileResults(config);
        sessions = connect();
        assert.equal(sessions.browser(bearer),undefined);
        trace.push({action:'Restart',state:{saved:true,calls,active:false,uses:0}});
        const fresh = issue();
        trace.push({action:'Issue',state:{claimUntil:2}});
        const reopened = sessions.claim(fresh);
        assert.deepEqual(reopened.record.result,captured.result);
        assert.equal(calls,1);
        trace.push({action:'Claim',state:{active:true,uses:1,calls,saved:true}});
        return [trace];
    } finally { store.close(); }
}
