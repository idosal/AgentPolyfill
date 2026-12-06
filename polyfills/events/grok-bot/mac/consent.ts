// The page the user answers before signing in: who asks, what is watched, what the login may do,
// where it is kept and where the events go. Served once, to this Mac only.

import { createServer, type ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

export type Ask = { server: string; event?: string; note?: string | null; hub: string; operator: string | null; scopes: { name: string; about?: string; on: boolean }[] };
/** The user's answer. `go` sends the same tab on to the server's own sign-in page; `fail` says why that can't happen. */
export type Answer = { scopes: string[]; go(url: URL): Promise<void>; fail(why: string): void };

const esc = (v: string) => v.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function page(a: Ask, action: string): string {
    const host = esc(new URL(a.server).host);
    const hub = esc(new URL(a.hub).host);
    const boxes = (list: Ask['scopes']) => list.map((s) => `<label><input type="checkbox" name="scope" value="${esc(s.name)}"${s.on ? ' checked' : ''}> <span><code>${esc(s.name)}</code>${s.about ? ` ${esc(s.about)}` : ''}</span></label>`).join('');
    const on = a.scopes.filter((s) => s.on), off = a.scopes.filter((s) => !s.on);
    const scopes = boxes(on) + (on.length && off.length ? `<details><summary>Other permissions ${host} offers (not needed)</summary>${boxes(off)}</details>` : boxes(off));
    return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in to ${host}</title>
<style>:root{color-scheme:light dark;--fg:#1b1f23;--dim:#57606a;--bg:#fff;--line:#d8dee4;--btn:#1b1f23;--btnfg:#fff}
@media(prefers-color-scheme:dark){:root{--fg:#e6edf3;--dim:#9198a1;--bg:#0d1117;--line:#30363d;--btn:#e6edf3;--btnfg:#0d1117}}
body{font:16px/1.5 -apple-system,system-ui,sans-serif;max-width:34rem;margin:6vh auto;padding:0 1rem;color:var(--fg);background:var(--bg)}
h1{font-size:1.5rem;line-height:1.25;margin:0 0 .5rem}p{margin:.5rem 0}dl{border-top:1px solid var(--line);margin:1.25rem 0}dt{font-weight:600;padding-top:.75rem}dd{margin:0;padding-bottom:.75rem;border-bottom:1px solid var(--line);color:var(--dim)}
label{display:flex;gap:.5rem;align-items:baseline;margin:.25rem 0}button{font:inherit;padding:.55rem 1rem;border-radius:.5rem;border:1px solid var(--line);background:none;color:var(--fg);cursor:pointer}
button[value=yes]{background:var(--btn);color:var(--btnfg);border-color:var(--btn)}code{font-size:.9em}summary{cursor:pointer;margin:.25rem 0}</style>
<h1>Sign in to ${host} so Grok can tell you what happens there</h1>
<p>Continue only if you just asked Grok for this.</p>
<form method="post" action="${esc(action)}"><dl>
<dt>What Grok will watch</dt><dd>${a.event ? `<code>${esc(a.event)}</code>${a.note ? `: ${esc(a.note)}` : ''}. Later, other events on ${host} that you ask Grok about.` : `Events on ${host} that you ask Grok about.`}</dd>
<dt>Your login</dt><dd>Stays in this Mac's Keychain. It is sent only to ${host}, never to Grok or ${hub}. It is separate from a login you may already have in Grok.</dd>
<dt>The events</dt><dd>Go through ${hub}${a.operator ? `, run by ${esc(a.operator)},` : ''} to your Grok routine, while this Mac is on. That service stores them encrypted, and handles them while passing them on.</dd>
${scopes ? `<dt>What this login may do</dt><dd>${scopes}</dd>` : ''}</dl>
<button name="answer" value="yes">Continue to ${host}</button> <button name="answer" value="no">Cancel</button></form>`;
}

export async function ask(a: Ask, open: (url: URL) => Promise<void>, timeoutMs = 5 * 60_000): Promise<Answer | undefined> {
    const path = '/' + randomBytes(24).toString('base64url');
    const { promise, resolve, reject } = Promise.withResolvers<Answer | undefined>();
    let origin = '';
    let answered = false;
    const send = (res: ServerResponse, status: number, html: string) => {
        res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'same-origin', 'x-frame-options': 'DENY', connection: 'close',
            'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https:" });
        res.end(html);
    };
    const server = createServer((req, res) => {
        if (req.headers.host !== origin.slice('http://'.length) || req.url !== path) return send(res, 404, 'Not found.');
        if (req.method === 'GET') return send(res, 200, answered ? '<p>Already answered. You can close this tab.' : page(a, path));
        if (req.method !== 'POST' || req.headers.origin !== origin || answered) return send(res, 400, 'Not accepted.');
        let body = '';
        req.setEncoding('utf8');
        req.on('data', (chunk: string) => { body += chunk; if (body.length > 16_384) req.destroy(); });
        req.on('end', () => {
            if (answered) return send(res, 400, 'Not accepted.');
            answered = true;
            clearTimeout(timer);
            const form = new URLSearchParams(body);
            if (form.get('answer') !== 'yes') {
                send(res, 200, '<p>Cancelled. Nothing was saved. You can close this tab.');
                server.close();
                return resolve(undefined);
            }
            const offered = new Set(a.scopes.map((s) => s.name));
            resolve({
                scopes: form.getAll('scope').filter((s) => offered.has(s)),
                async go(url) {
                    res.writeHead(303, { location: url.href, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', connection: 'close' });
                    res.end();
                    server.close();
                },
                fail(why) {
                    if (!res.headersSent) send(res, 200, `<p>The sign-in could not start. ${esc(why)} You can close this tab.`);
                    server.close();
                },
            });
        });
    });
    const timer = setTimeout(() => { answered = true; server.close(); reject(Error('Nobody answered the sign-in page within five minutes. Ask Grok to start it again.')); }, timeoutMs);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
        await open(new URL(origin + path));
    } catch (e) {
        clearTimeout(timer);
        server.close();
        throw e;
    }
    return promise;
}
