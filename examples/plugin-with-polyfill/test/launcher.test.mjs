import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { publisherLauncher } from '../prototype/launcher.mjs';

test('the publisher stdio process lists both catalogs cold and loads only the requested family', {timeout:15000}, async t => {
    const script = fileURLToPath(new URL('../prototype/report.mjs', import.meta.url));
    const root = mkdtempSync(join(tmpdir(), 'catalog-'));
    t.after(() => rmSync(root, {force:true, recursive:true}));
    const file = join(root, 'catalog.json');
    writeFileSync(file, execFileSync(process.execPath, [script, '--catalog']));
    const child = spawn(process.execPath, [script, file]);
    t.after(() => { if (child.exitCode === null) child.kill(); });
    const lines = createInterface({input:child.stdout})[Symbol.asyncIterator]();
    let id = 0, log = '';
    child.stderr.on('data', data => log += data);
    async function rpc(method, params) {
        child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++id,method,params}) + '\n');
        const line = await lines.next();
        assert.ok(!line.done, log);
        const reply = JSON.parse(line.value);
        assert.equal(reply.id, id);
        assert.ok(reply.result, JSON.stringify(reply));
        return reply.result;
    }
    await rpc('initialize', {clientInfo:{name:'codex-mcp-client'}, protocolVersion:'2025-11-25', capabilities:{}});
    const {tools} = await rpc('tools/list', {});
    assert.equal(tools.length, 10);
    assert.equal((await rpc('tools/call', {name:'unregistered'})).isError, true);
    assert.doesNotMatch(log, /Loaded/);
    for (let i = 0; i < 2; i++) {
        const result = await rpc('tools/call', {name:'list_task_servers', arguments:{}});
        assert.match(result.content[0].text, /jobs/);
    }
    const native = await rpc('tools/list', {_meta:{'io.modelcontextprotocol/clientCapabilities':{extensions:{'io.modelcontextprotocol/files':{}}}}});
    assert.equal(native.tools.length, 7);
    assert.equal((await rpc('tools/call', {name:'list_file_servers'})).isError, true);
    child.stdin.end();
    const [code] = await once(child, 'close');
    assert.equal(code, 0, log);
    assert.deepEqual(log.match(/Loaded \w+/g), ['Loaded tasks']);
});

test('publisher sessions share pending loads only inside one family, retry imports and never replay operations', async () => {
    let attempts = 0, calls = 0, closed = 0, enabled = true;
    const family = {tools:[{name:'run'}], enabled:() => enabled, open:async () => {
        if (++attempts === 1) throw Error('unavailable');
        return {call:async () => { calls++; throw Error('failed after dispatch'); }, close:async () => { closed++; }};
    }};
    assert.throws(() => publisherLauncher('duplicate', [family,family]), /Duplicate/);
    const app = publisherLauncher('one', [family]);
    const run = () => app.call('run', {}, {});
    await Promise.all([assert.rejects(run, /unavailable/), assert.rejects(run, /unavailable/)]);
    await assert.rejects(run, /failed after dispatch/);
    enabled = false;
    assert.ok((await run()).isError);
    assert.equal(attempts, 2);
    assert.equal(calls, 1);
    await Promise.all([app.close(), app.close()]);
    assert.equal(closed, 1);
});
