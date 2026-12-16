// Builds the AgentPolyfill Grok Bot plugin from the repository's Grok forms of each polyfill.
// Run from the repository root: node plugins/grok-bot/build.mjs [--check]
//
//   dist/skills.mjs   Skills over MCP reader (polyfills/skills/muse), bundled
//   dist/tasks.mjs    MCP Tasks connector (polyfills/tasks/muse), bundled
//   dist/discovery.mjs   Server Cards and ARD discovery connector (polyfills/server-cards/grok-bot), bundled
//   skills/agentpolyfill/scripts/events-helper.mjs   the Mac helper for MCP Events on servers that need a login
//                     (polyfills/events/grok-bot/mac), bundled with its Keychain module. Grok copies this one file to the
//                     user's Mac, so it sits with the skill that says so and needs nothing beside it.
//   skills/agentpolyfill/scripts/events-cloud/module.json, deploy.json   the user's own Events Cloud
//                     (polyfills/events/grok-bot/cloud), bundled as one module and written as a JSON string, with its
//                     SHA-256 and the Cloudflare upload metadata from its wrangler.jsonc. Grok pastes the string into the
//                     upload it makes through Cloudflare's connector, which can't fetch files.
//   THIRD_PARTY_LICENSES.txt, LICENSE   the notices for what the bundles carry
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const plugin = resolve(root, 'plugins/grok-bot');
const check = process.argv.includes('--check');
const { build } = createRequire(resolve(root, 'polyfills/skills/codex/package.json'))('esbuild');

/** JSON with comments and trailing commas, as in wrangler.jsonc. */
function jsonc(text) {
    let out = '', inString = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (inString) { out += c; if (c === '\\') out += text[++i]; else if (c === '"') inString = false; continue; }
        if (c === '"') { inString = true; out += c; continue; }
        if (c === '/' && text[i + 1] === '/') { while (i < text.length && text[i] !== '\n') i++; out += '\n'; continue; }
        if (c === '/' && text[i + 1] === '*') {
            const end = text.indexOf('*/', i + 2);
            if (end < 0) throw Error('Unterminated comment in wrangler.jsonc');
            i = end + 1;
            continue;
        }
        out += c;
    }
    return out.replace(/,(\s*[}\]])/g, '$1');
}

function emit(out, text) {
    if (check) {
        if (readFileSync(out, 'utf8') !== text) throw Error('Rebuild ' + out);
    } else {
        mkdirSync(dirname(out), { recursive: true });
        writeFileSync(out, text);
    }
}

// The Keychain module's builds for both kinds of Mac, from the packages the lockfile pins. npm installs
// only the one for this machine, so both are downloaded here.
const { packages } = JSON.parse(readFileSync(resolve(root, 'polyfills/skills/grok-bot/owner-login/package-lock.json'), 'utf8'));
const keyring = Object.fromEntries(await Promise.all(['arm64', 'x64'].map(async (arch) => {
    const { resolved, integrity } = packages['node_modules/@napi-rs/keyring-darwin-' + arch];
    const tgz = process.env.KEYRING_ARCHIVES
        ? readFileSync(resolve(process.env.KEYRING_ARCHIVES, new URL(resolved).pathname.split('/').pop()))
        : Buffer.from(await (await fetch(resolved)).arrayBuffer());
    if ('sha512-' + createHash('sha512').update(tgz).digest('base64') !== integrity) throw Error(resolved + ' is not the pinned package');
    return [arch, (file) => execFileSync('tar', ['-xzOf', '-', 'package/' + file], { input: tgz, maxBuffer: 1 << 24 })];
})));
const keyringPlugin = { name: 'keyring', setup(b) {
    b.onResolve({ filter: /^keyring:/ }, ({ path }) => ({ path: path.slice('keyring:'.length), namespace: 'keyring' }));
    b.onLoad({ filter: /.*/, namespace: 'keyring' }, ({ path: arch }) => ({ contents: keyring[arch](`keyring.darwin-${arch}.node`), loader: 'binary' }));
} };

for (const [out, dir, entry] of [
    ['dist/skills.mjs', 'polyfills/skills/muse', 'src/reference.ts'],
    ['dist/tasks.mjs', 'polyfills/tasks/muse', 'src/tasks.ts'],
    ['dist/discovery.mjs', 'polyfills/server-cards/grok-bot', 'src/server.ts'],
    ['skills/agentpolyfill/scripts/events-helper.mjs', 'polyfills/events/grok-bot', 'mac/cli.ts'],
]) {
    const built = await build({ absWorkingDir: resolve(root, dir), entryPoints: [entry], platform: 'node', target: 'node22',
        format: 'esm', bundle: true, minify: true, external: ['@napi-rs/*'], plugins: [keyringPlugin], write: false, preserveSymlinks: true, legalComments: 'none',
        banner: { js: 'import {createRequire} from "node:module";const require=createRequire(import.meta.url);' } });
    emit(resolve(plugin, out), built.outputFiles[0].text);
}

// The Events Cloud for the user's own Cloudflare account: one module for the Script Upload API, and the
// metadata wrangler would send for wrangler.jsonc. The module is written as a JSON string so it can be pasted
// into code unchanged, and the upload checks it against its SHA-256 first.
{
    const cloud = resolve(root, 'polyfills/events/grok-bot/cloud');
    const built = await build({ absWorkingDir: cloud, entryPoints: ['src/index.ts'], platform: 'neutral', target: 'es2022', format: 'esm',
        conditions: ['workerd', 'worker', 'browser'], mainFields: ['module', 'main'], external: ['cloudflare:*'], bundle: true, minify: true,
        legalComments: 'none', write: false });
    const module = built.outputFiles[0].text;
    const config = JSON.parse(jsonc(readFileSync(resolve(cloud, 'wrangler.jsonc'), 'utf8')));
    const metadata = {
        main_module: 'worker.js',
        compatibility_date: config.compatibility_date,
        compatibility_flags: config.compatibility_flags,
        bindings: [
            ...config.durable_objects.bindings.map((b) => ({ type: 'durable_object_namespace', name: b.name, class_name: b.class_name })),
            ...config.ratelimits.map((r) => ({ type: 'ratelimit', name: r.name, namespace_id: r.namespace_id, simple: r.simple })),
            ...Object.entries(config.vars).map(([name, text]) => ({ type: 'plain_text', name, text })),
        ],
        migrations: { new_tag: config.migrations.at(-1).tag, steps: config.migrations.map(({ tag: _tag, ...step }) => step) },
        observability: config.observability,
    };
    emit(resolve(plugin, 'skills/agentpolyfill/scripts/events-cloud/module.json'), JSON.stringify(module) + '\n');
    emit(resolve(plugin, 'skills/agentpolyfill/scripts/events-cloud/deploy.json'), JSON.stringify({
        script: config.name, module: 'worker.js', bytes: Buffer.byteLength(module), sha256: createHash('sha256').update(module).digest('hex'), metadata,
    }, null, 2) + '\n');
}

// The bundles carry the same third-party code as the Muse Skills and Tasks servers, so they ship
// those servers' notices; the Mac helper carries what the Events bridge does. The discovery connector
// bundles only this repository's code.
const read = (file) => readFileSync(resolve(root, file), 'utf8');
const notices = [['Skills over MCP (dist/skills.mjs)', read('polyfills/skills/muse/plugin/THIRD_PARTY_LICENSES.txt')], ['MCP Tasks (dist/tasks.mjs)', read('polyfills/tasks/muse/plugin/THIRD_PARTY_LICENSES.txt')],
    ['MCP Events on the user\'s Mac (skills/agentpolyfill/scripts/events-helper.mjs)', read('polyfills/events/grok-bot/THIRD_PARTY_LICENSES.txt')],
    ['Its Keychain module, @napi-rs/keyring', read('polyfills/skills/grok-bot/owner-login/node_modules/@napi-rs/keyring/LICENSE') + '\n' + keyring.arm64('LICENSE.third-party.md')]]
    .map(([title, text]) => `${'='.repeat(72)}\n${title}\n${'='.repeat(72)}\n\n${text}`).join('\n');
emit(resolve(plugin, 'THIRD_PARTY_LICENSES.txt'), notices);
emit(resolve(plugin, 'LICENSE'), readFileSync(resolve(root, 'LICENSE'), 'utf8'));
