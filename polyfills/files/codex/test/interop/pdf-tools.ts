// PDF Tools, a server whose side of the extension someone else wrote, started from a checkout with its
// dependencies installed, which MCP_FILES_PDF_TOOLS names:
//
//   git clone https://github.com/Open-Document-Alliance/PDF-Tools.git <checkout>
//   git -C <checkout> checkout c4122861bed364dc0055972eb6bebf1fd522fa56
//   npm ci --prefix <checkout> --omit=dev --ignore-scripts
//   MCP_FILES_PDF_TOOLS=<checkout> npm run interop

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

/** Starts it on loopback, with nothing of this computer's but Node. */
export async function startPdfTools(): Promise<{ origin: string; stop: () => void }> {
    const checkout = process.env.MCP_FILES_PDF_TOOLS;
    assert.ok(checkout, 'set MCP_FILES_PDF_TOOLS to a checkout of PDF Tools');
    const home = mkdtempSync(join(tmpdir(), 'pdf-tools-'));
    const server = spawn(process.execPath, [fileURLToPath(new URL('./pdf-tools-server.mjs', import.meta.url)), checkout], { env: { PATH: dirname(process.execPath), HOME: home }, stdio: ['ignore', 'pipe', 'inherit'] });
    const stop = () => {
        server.kill('SIGKILL');
        rmSync(home, { recursive: true, force: true });
    };
    process.on('exit', stop);
    for await (const port of createInterface({ input: server.stdout! })) return { origin: `http://127.0.0.1:${port}`, stop };
    throw new Error('PDF Tools did not start');
}

/** A one-page PDF, written by hand, in base64. */
export const onePage = Buffer.from(pdf()).toString('base64');
function pdf(): string {
    const objects = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>'];
    let out = '%PDF-1.4\n';
    const at = objects.map((o, i) => {
        const offset = out.length;
        out += `${i + 1} 0 obj${o}endobj\n`;
        return `${String(offset).padStart(10, '0')} 00000 n \n`;
    });
    return `${out}xref\n0 4\n0000000000 65535 f \n${at.join('')}trailer<</Size 4/Root 1 0 R>>\nstartxref\n${out.length}\n%%EOF\n`;
}
