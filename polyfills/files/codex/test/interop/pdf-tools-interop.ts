// The installed plugin against a server someone else wrote: PDF Tools (./pdf-tools.ts says how to get it), whose
// tools return a PDF as a download to a client that declares it.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { FakeCodex, httpServer, installedCopy } from '../harness.ts';
import { onePage, startPdfTools } from './pdf-tools.ts';

let origin: string;
let c: FakeCodex;
let stop: () => void;
before(async () => {
    ({ origin, stop } = await startPdfTools());
    c = new FakeCodex(httpServer(`${origin}/mcp`, '', 'pdf'), { MCP_FILES_ORIGINS: origin }, installedCopy());
    await c.initialize();
});
after(async () => {
    await c?.close();
    stop?.();
});

test('PDF Tools offers the extension, and its tools are listed', async () => {
    assert.match((await c.call('list_file_servers')).text, /^- pdf: tools: .*\brotate_pdf_pages\b/m);
});

test('its upload argument accepts a local path', async () => {
    const r = await c.call('describe_file_tool', { server: 'pdf', tool: 'rotate_pdf_pages' });
    const { properties } = JSON.parse(String(r.content[1]!.text)) as { properties: object };
    assert.ok('pdf_base64' in properties && 'page_numbers' in properties && 'upload' in properties);
    assert.match(JSON.stringify(properties.upload), /"localPath"/);
    assert.doesNotMatch(JSON.stringify(properties), /"x-mcp-file"/);
});

test('a rotated PDF is saved, whole, and not in the conversation', async () => {
    const r = await c.fetch('rotate_pdf_pages', { pdf_base64: onePage, page_numbers: [1], rotation: 90 }, 'pdf');
    assert.ok(!r.isError, r.text);
    assert.equal(r.saved.length, 1, r.text);
    assert.match(r.text, /rotate_pdf_pages\.pdf" \([^)]*application\/pdf; its size and digest are the ones the server gave\)/);
    const saved = readFileSync(r.saved[0]!);
    assert.match(saved.toString('latin1'), /^%PDF-[\s\S]*%%EOF\s*$/);
    const answer = JSON.stringify(r);
    assert.ok(!answer.includes(saved.toString('base64').slice(0, 100)));
    assert.ok(!answer.includes(`${origin}/dl/`));
});

test('a refusal of the server\'s is its answer, with no file', async () => {
    const r = await c.fetch('rotate_pdf_pages', { pdf_base64: onePage, page_numbers: [9], rotation: 90 }, 'pdf');
    assert.ok(r.isError);
    assert.match(r.text, /returned no file/);
    assert.match(String(r.content[0]!.text), /INVALID_PAGES/);
});
