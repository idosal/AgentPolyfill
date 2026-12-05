// The built extension in a real Pi, against PDF Tools (../../../codex/test/interop/pdf-tools.ts says how to get it).

import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Pi, temp } from '../../../../events/pi/test/pi-rpc.ts';
import { onePage, startPdfTools } from '../../../codex/test/interop/pdf-tools.ts';

test('a PDF that PDF Tools returns is saved, whole, and not in the conversation', async () => {
    const { origin, stop } = await startPdfTools();
    const dir = temp('pi-files-');
    const agentDir = join(dir, 'agent');
    mkdirSync(agentDir);
    writeFileSync(join(agentDir, 'mcp.json'), JSON.stringify({ mcpServers: { pdf: { url: `${origin}/mcp` } } }));
    const rotate = (page_numbers: number[]) => ({ server: 'pdf', tool: 'rotate_pdf_pages', arguments: { pdf_base64: onePage, page_numbers, rotation: 90 } });
    const pi = new Pi({
        piBin: fileURLToPath(new URL('../../node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js', import.meta.url)),
        extensions: [fileURLToPath(new URL('../../extension', import.meta.url))],
        rules: [{ when: '^list$', call: { name: 'list_file_servers', args: {} } }, { when: '^rotate$', call: { name: 'call_file_tool', args: rotate([1]) } }, { when: '^wrong$', call: { name: 'call_file_tool', args: rotate([9]) } }],
        cwd: dir,
        agentDir,
        env: { MCP_FILES_ORIGINS: origin },
        answer: (q) => q.options?.at(-1)
    });
    try {
        await pi.ready();
        await pi.prompt('list');
        assert.match(pi.toolResults('list_file_servers')[0]!.text, /^- pdf: tools: .*\brotate_pdf_pages\b/m);
        await pi.prompt('rotate');
        const { text } = pi.toolResults('call_file_tool')[0]!;
        const path = /^- saved: "([^"]+rotate_pdf_pages\.pdf)" \([^)]*application\/pdf; its size and digest are the ones the server gave\)/m.exec(text)?.[1];
        assert.ok(path, text);
        const saved = readFileSync(path);
        assert.match(saved.toString('latin1'), /^%PDF-[\s\S]*%%EOF\s*$/);
        assert.ok(!text.includes(saved.toString('base64').slice(0, 100)));
        assert.ok(!JSON.stringify(pi.records).includes(`${origin}/dl/`));
        await pi.prompt('wrong');
        assert.match(pi.toolResults('call_file_tool')[1]!.text, /returned no file[\s\S]*INVALID_PAGES/);
    } finally {
        await pi.stop();
        stop();
        rmSync(dir, { recursive: true, force: true });
    }
});
