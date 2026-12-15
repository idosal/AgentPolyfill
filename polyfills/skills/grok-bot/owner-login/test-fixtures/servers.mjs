// Put the authorization boundary in front of the family's existing stdio fixture.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scenarioOf, skill } from '../../../core/test-fixtures/harness.ts';
import { oauthFixture } from './oauth.mjs';

export async function protectedServer(family, guard) {
    const dir = mkdtempSync(join(tmpdir(), 'protected-mcp-'));
    const data = join(dir, 'data');
    writeFileSync(data, family === 'skills' ? JSON.stringify(scenarioOf([skill('ticket-triage')])) : '');
    const file = new URL(family === 'skills' ? '../../../core/test-fixtures/fixture-skills-server.ts' :
        '../../../../events/claude-code/test/fixture-events-server.ts', import.meta.url);
    const child = spawn(process.execPath, [fileURLToPath(file)], {stdio:['pipe','pipe','inherit'], env:{
        ...process.env, FIXTURE_UPSTREAM:data, FIXTURE_SCENARIO:data, FIXTURE_TICKET_DELIVERY:'poll'
    }});
    const waiting = new Map();
    const stopped = once(child, 'close');
    createInterface({input:child.stdout}).on('line', line => {
        const msg = JSON.parse(line);
        waiting.get(msg.id)?.(msg);
        waiting.delete(msg.id);
    });
    let seq = 0;
    const methods = [];
    const fixture = await oauthFixture(async msg => {
        methods.push(msg.method);
        if (msg.id === undefined) { child.stdin.write(JSON.stringify(msg)+'\n'); return; }
        const id = ++seq;
        const answer = new Promise(resolve => waiting.set(id, resolve));
        child.stdin.write(JSON.stringify({...msg,id})+'\n');
        return {...await answer, id:msg.id};
    }, guard).catch(async error => {
        // A failed listener must not leave the stdio publisher holding the test runner open.
        child.kill();
        await stopped;
        throw error;
    });
    return {...fixture, methods, async close() { fixture.close(); child.kill(); await stopped; }};
}
