// Only overlap startup work for sibling processes launched by the same Codex.
// Never publish credentials, transports, OAuth state or user choices.
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Command } from './account.ts';
import type { PluginRows } from './inventory.ts';

type Row = { name: string; marketplaceName: string; version: string; installed: boolean; enabled: boolean };
function complete(row: unknown): row is Row {
    const r = row as Row;
    return !!r && typeof r.name === 'string' && typeof r.marketplaceName === 'string' &&
        typeof r.version === 'string' && typeof r.installed === 'boolean' && typeof r.enabled === 'boolean';
}

function privateDirectory(path: string) {
    const info = lstatSync(path);
    return info.isDirectory() && info.uid === process.getuid?.() && !(info.mode & 0o077);
}

function stamp(path: string) {
    const stat = statSync(path, { throwIfNoEntry: false });
    return stat && [stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs];
}

function scope(home: string, env: NodeJS.ProcessEnv, bin: Command, target?: Launcher) {
    if (!process.getuid || process.argv.length !== 3 || process.argv[2] !== '--bundled' ||
        process.ppid <= 1 || performance.now() > 3000) return;
    const cwd = realpathSync(process.cwd());
    const canonical = realpathSync(home);
    if (env.CODEX_HOME && realpathSync(env.CODEX_HOME) !== canonical) return;
    const cache = join(canonical, 'plugins', 'cache');
    const parts = relative(cache, cwd).split(sep);
    if (parts.length !== 3 || parts.some(v => !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(v)) ||
        !realpathSync(process.argv[1]!).startsWith(cwd + sep)) return;
    // A sibling may validate the same launcher from another publisher's working
    // directory. Only allow that in the ordinary flat cache without project layers.
    const identity = target?.root ?? cwd;
    if (target) {
        if (realpathSync(identity) !== identity || relative(cache, identity).split(sep).length !== 3 ||
            !identity.startsWith(cache + sep)) return;
        for (const root of [cwd, identity]) {
            const [market, plugin] = relative(cache, root).split(sep);
            for (const dir of [root, join(cache, market!, plugin!), join(cache, market!)])
                if (stamp(join(dir, '.codex')) || stamp(join(dir, '.git'))) return;
        }
    }
    const variables = Object.keys(env).sort().map(k => {
        if (k === 'CODEX_HOME' && env[k]) return [k, canonical];
        // The host sets PWD to the copy's own cache folder. Never normalize a
        // publisher override or a variable used by the declaration itself.
        if (k === 'PWD' && target && env[k] === cwd && !JSON.stringify(target.declared).includes('PWD'))
            return [k, identity];
        return [k, env[k]];
    });
    const key = createHash('sha256').update(JSON.stringify([process.ppid, identity, bin, target,
        stamp(bin.command), stamp(join(home, 'auth.json')), stamp(join(home, 'requirements.toml')),
        variables, stamp(join(home, 'config.toml')),
        stamp(cache), stamp(identity), stamp(join(identity, '.mcp.json')), stamp(join(identity, '.codex-plugin', 'plugin.json'))])).digest('hex');
    return join(home, '.agentpolyfill-start-' + key);
}

function receive(dir: string): unknown {
    if (!privateDirectory(dir) || Date.now() - lstatSync(dir).mtimeMs > 1500) return;
    const file = join(dir, 'rows');
    // Only join a lookup from this launch wave. A stale or busy coordinator is
    // never required for progress. The normal fallback is an independent CLI read.
    const deadline = performance.now() + 750;
    const sleep = new Int32Array(new SharedArrayBuffer(4));
    while (performance.now() < deadline) {
        const stat = lstatSync(file, { throwIfNoEntry: false });
        if (stat) {
            if (!stat.isFile() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) ||
                stat.nlink !== 1 || stat.birthtimeMs < Math.floor(performance.timeOrigin) - 1 || stat.size > 4 * 1024 * 1024) return;
            const { finished, rows } = JSON.parse(readFileSync(file, 'utf8'));
            if (!Number.isFinite(finished) || finished < performance.timeOrigin || finished > Date.now() ||
                Date.now() - finished > 1500) return;
            return rows;
        }
        if (!privateDirectory(dir)) return;
        Atomics.wait(sleep, 0, 0, 8);
    }
}

type Launcher = { root: string; name: string; declared: unknown };

export function startupInventory(home: string, env: NodeJS.ProcessEnv, bin: Command | undefined,
    read: () => PluginRows | undefined): PluginRows | undefined {
    return exchange(() => bin && scope(home, env, bin), read, answer => {
        const all = answer?.installed;
        if (answer && !answer.refused && !answer.broken.length && !answer.empty.length && all?.every(complete))
            return all.map(({ name, marketplaceName, version, installed, enabled }) =>
                ({ name, marketplaceName, version, installed, enabled }));
    }, rows => Array.isArray(rows) && rows.every(complete)
        ? { installed: rows, refused: false, broken: [], empty: [] } : undefined);
}

type Status = 'matched' | 'disabled' | 'unknown';
export function startupLauncher(home: string, env: NodeJS.ProcessEnv, bin: Command | undefined,
    target: Launcher, read: () => Status): Status {
    // The key commits to the entire declared launcher. Only share an exact
    // positive match. Missing or disabled rows and timeouts are always re-read.
    return exchange<Status>(() => bin && scope(home, env, bin, target), read,
        result => result === 'matched' ? true : undefined, result => result === true ? 'matched' : undefined);
}

function exchange<T>(key: () => string | undefined, read: () => T,
    encode: (value: T) => unknown, decode: (value: unknown) => T | undefined): T {
    let dir: string | undefined;
    try { dir = key(); } catch { /* unrecognized installation */ }
    if (!dir) return read();
    try { mkdirSync(dir, { mode: 0o700 }); }
    catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
            try { const shared = decode(receive(dir)); if (shared !== undefined && key() === dir) return shared; } catch { /* writer exited */ }
        }
        return read();
    }
    const folder = dir;
    const stage = join(folder, randomUUID()), file = join(folder, 'rows');
    const cleanup = () => {
        process.off('exit', cleanup);
        try { unlinkSync(stage); } catch {}
        try { unlinkSync(file); } catch {}
        try { rmdirSync(folder); } catch {}
    };
    process.once('exit', cleanup);
    let published = false;
    try {
        const answer = read();
        const rows = encode(answer);
        if (rows !== undefined) {
            try {
                if (key() !== dir) return answer;
                writeFileSync(stage, JSON.stringify({ finished: Date.now(), rows }), { mode: 0o600, flag: 'wx' });
                renameSync(stage, file);
                setTimeout(cleanup, 1500).unref();
                published = true;
            } catch { /* use the private answer */ }
        }
        return answer;
    } finally {
        if (!published) cleanup();
    }
}
