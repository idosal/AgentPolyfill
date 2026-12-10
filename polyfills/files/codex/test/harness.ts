// Runs the helper the way Codex does: an MCP server over stdio, with Codex's side of a question answered by
// a script. The servers it reaches are test/fixture-files-server.mjs. Nothing here can find a real Codex or
// its files: PATH holds only Node's own folder, and HOME and CODEX_HOME are temp folders.

import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

type Json = Record<string, unknown>;
export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const HELPER = join(ROOT, 'src', 'helper.ts');
export const FIXTURE = join(ROOT, 'test', 'fixture-files-server.mjs');

/** Install the scripted inventory CLI into the test's isolated PATH. */
export function installFixtureCli(home: string) {
    const script = readFileSync(join(ROOT, 'test', 'fixture-codex.cjs'), 'utf8');
    if (process.platform === 'win32') {
        const path = join(home, 'node_modules/@openai/codex/bin/codex.js');
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, script);
    } else {
        writeFileSync(join(home, 'codex'), '#!' + process.execPath + '\n' + script, { mode: 0o700 });
    }
}

const made: string[] = [];
const running: ChildProcess[] = [];
export const temp = (): string => {
    const d = mkdtempSync(join(tmpdir(), 'mcp-files-codex-'));
    made.push(d);
    return d;
};
process.on('exit', () => {
    for (const c of running) c.kill('SIGKILL');
    for (const d of made) rmSync(d, { recursive: true, force: true });
});

/**
 * A copy of the plugin folder on its own, as Codex installs it. Node before 20.19 takes a .js file for CommonJS
 * unless a package.json says otherwise, so the Node that runs the copy isn't let work it out either.
 */
export function installedCopy(): string {
    const dir = join(temp(), 'mcp-files');
    cpSync(join(ROOT, 'plugin'), dir, { recursive: true });
    return dir;
}

export async function waitFor<T>(fn: () => T | undefined | false, what: string, timeoutMs = 10000): Promise<T> {
    for (const end = Date.now() + timeoutMs; Date.now() < end; await new Promise((r) => setTimeout(r, 20))) {
        const v = fn();
        if (v) return v;
    }
    throw new Error(`timed out waiting for ${what}`);
}

/** What the scripted person does with a form: the result Codex would send back. */
export type Responder = (params: Json) => Json | Promise<Json>;
/** Codex's answer when the person picks a choice in a form. */
export const choose = (decision: string): Responder => () => ({ action: 'accept', content: { decision } });

export type Answer = { text: string; content: Json[]; isError: boolean };

export class FakeCodex {
    readonly home: string;
    readonly child: ChildProcess;
    readonly asked: Json[] = [];
    /** Everything the helper sent, as it was written. */
    raw = '';
    respond: Responder = choose('call');
    #next = 1;
    #waiting = new Map<number, (m: Json) => void>();

    /** Starts the helper with these servers in config.toml: the sources, or the bundle of an installed copy. */
    constructor(config: string, env: Record<string, string> = {}, installed?: string) {
        this.home = temp();
        mkdirSync(join(this.home, '.codex'));
        writeFileSync(join(this.home, '.codex', 'config.toml'), config);
        this.child = spawn(process.execPath, installed ? ['--no-experimental-detect-module', './dist/helper.js'] : ['--no-warnings', HELPER], { cwd: installed, env: { PATH: dirname(process.execPath), HOME: this.home, CODEX_HOME: join(this.home, '.codex'), ...env }, stdio: ['pipe', 'pipe', 'inherit'] });
        running.push(this.child);
        createInterface({ input: this.child.stdout! }).on('line', (line) => {
            this.raw += `${line}\n`;
            void this.#on(JSON.parse(line) as Json);
        });
    }

    async #on(m: Json): Promise<void> {
        if (m.method === 'elicitation/create') {
            this.asked.push(m.params as Json);
            this.send({ id: m.id, result: await this.respond(m.params as Json) });
        } else if (typeof m.id === 'number') this.#waiting.get(m.id)?.(m);
    }

    send(m: Json): void {
        this.child.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
    }

    request(method: string, params: Json = {}): Promise<Json> & { id: number } {
        const id = this.#next++;
        const answer = new Promise<Json>((done) => this.#waiting.set(id, done));
        this.send({ id, method, params });
        return Object.assign(answer, { id });
    }

    async initialize(capabilities: Json = { elicitation: {} }): Promise<Json> {
        return (await this.request('initialize', { protocolVersion: '2025-06-18', capabilities, clientInfo: { name: 'codex-mcp-client', version: '0.172.0' } })).result as Json;
    }

    async tools(): Promise<{ name: string }[]> {
        return ((await this.request('tools/list')).result as { tools: { name: string }[] }).tools;
    }

    async call(name: string, args: Json = {}, meta: Json = {}): Promise<Answer> {
        const r = (await this.request('tools/call', { name, arguments: args, _meta: meta })).result as { content: Json[]; isError?: boolean };
        return { text: String(r.content[0]?.text ?? ''), content: r.content.slice(1), isError: r.isError === true };
    }

    /** Calls a server's tool, and returns the answer with the paths it says it saved. */
    async fetch(tool: string, args?: Json, server = 'shop'): Promise<Answer & { saved: string[] }> {
        const r = await this.call('call_file_tool', { server, tool, ...(args ? { arguments: args } : {}) });
        return { ...r, saved: [...r.text.matchAll(/^- saved: "([^"]+)"/gm)].map((m) => m[1]!) };
    }

    get downloads(): string {
        return join(this.home, '.codex', 'mcp-files', 'downloads');
    }
    /** Everything under the downloads folder. */
    kept(): string[] {
        return existsSync(this.downloads) ? readdirSync(this.downloads, { recursive: true }).map(String) : [];
    }
    log(): string {
        return readFileSync(join(this.home, '.codex', 'mcp-files', 'mcp-files.log'), 'utf8');
    }

    async close(): Promise<void> {
        if (this.child.exitCode !== null) return;
        const gone = new Promise((r) => this.child.once('exit', r));
        this.child.stdin!.end();
        await gone;
    }
}

export const httpServer = (url: string, extra = '', name = 'shop'): string => `[mcp_servers.${name}]\nurl = ${JSON.stringify(url)}\n${extra}\n`;
