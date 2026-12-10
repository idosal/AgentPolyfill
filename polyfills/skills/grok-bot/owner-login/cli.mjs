import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { login } from './login.mjs';
import { keychain, lockProfile, profileOf } from './session.mjs';
import { addRoute, forgetBridgeKey, installation, routesOf } from './registry.mjs';

process.umask(0o077);
const [action, file, label, url, issuer, ...scopes] = process.argv.slice(2);
function readConfig() {
    try {
        return JSON.parse(readFileSync(file, 'utf8'));
    } catch {
        throw Error('Cannot read publisher profile.');
    }
}
async function signIn(profile) {
    const store = keychain(profile),
        close = lockProfile(profile);
    try {
        if (!(await store.read())) {
            console.log('Opening the sign-in for ' + profile.resource + ' with scopes ' + profile.scope + '.');
            await login(profile, store);
        }
        console.log('Publisher grant available in macOS Keychain.');
    } finally {
        close();
    }
}
async function main() {
    if (!file || !['add', 'login', 'serve', 'forget', 'forget-connector-key', 'copy-connector-key'].includes(action))
        throw Error(
            'Use add, login, serve, copy-connector-key, forget or forget-connector-key with a publisher profile file.'
        );
    if (action === 'add') {
        if (!label || !url || Boolean(issuer) !== Boolean(scopes.length))
            throw Error('Use add FILE LABEL HTTPS_URL [ISSUER SCOPE ...].');
        const ownerLogin = issuer ? { issuer, scopes } : undefined;
        const proposal = { sources: { [label]: url }, ...(ownerLogin && { ownerLogin }) };
        routesOf(proposal);
        const close = lockProfile({ key: 'edit-' + installation(file).key });
        try {
            const cfg = existsSync(file) ? readConfig() : { sources: {} };
            if (Object.hasOwn(cfg.sources, label) || Object.values(cfg.sources).includes(url))
                throw Error('This publisher already exists in the profile.');
            if (ownerLogin) await signIn(profileOf(proposal));
            addRoute(file, cfg, label, url, ownerLogin);
            console.log(
                'Publisher connected locally. The running reader will discover it on the next catalog request.'
            );
        } finally {
            close();
        }
        return;
    }
    if (action === 'forget-connector-key') {
        const id = installation(file),
            close = lockProfile(id);
        try {
            await forgetBridgeKey(file, readConfig());
            console.log('Local Grok connector key removed.');
        } finally {
            close();
        }
        return;
    }
    const observer = action === 'serve' && label === '--follow-grok' && url && !issuer ? resolve(url) : undefined;
    if (action === 'serve' && label && !observer) throw Error('Use serve FILE [--follow-grok OBSERVER].');
    if (observer && !existsSync(file)) {
        try { writeFileSync(file, '{"sources":{}}\n', { flag: 'wx', mode: 0o600 }); }
        catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
    const config = readConfig(),
        routes = routesOf(config);
    if (action === 'serve') {
        console.log('Use "AgentPolyfill Connected Guides" for this shared Grok connector.');
        const reader = new URL('../../muse/plugin/dist/server.mjs', import.meta.url);
        process.argv = [
            process.execPath,
            fileURLToPath(reader),
            '--http',
            '--owner-approval',
            '--grok-owner-login',
            '--config',
            file,
            ...(observer ? ['--follow-grok', observer] : [])
        ];
        await import(reader.href);
        return;
    }
    if (action === 'copy-connector-key') {
        const record = await keychain(installation(file)).read();
        if (!record) throw Error('Start the reader before copying its connector key.');
        const helper = fileURLToPath(new URL('./clipboard.swift', import.meta.url));
        const compiled = fileURLToPath(new URL('../../../../../Helpers/CopyConnectorKey', import.meta.url));
        const packaged = existsSync(compiled) && process.env.AGENTPOLYFILL_GROK_COMPANION === '1';
        const child = spawn(packaged ? compiled : '/usr/bin/swift', packaged ? [] : [helper], { stdio: ['pipe', 'inherit', 'ignore'] });
        const copied = new Promise((ok, fail) => {
            child.on('error', fail);
            child.on('exit', (code) => (code === 0 ? ok() : fail(Error('Clipboard unavailable.'))));
        });
        child.stdin.end('Bearer ' + record.connectorKey);
        await copied;
        return;
    }
    const selected = label ? routes.get(label) : routes.size === 1 ? [...routes.values()][0] : undefined;
    if (!selected?.profile) throw Error('Choose a protected publisher label.');
    if (action === 'login') return signIn(selected.profile);
    const close = lockProfile(selected.profile);
    try {
        await keychain(selected.profile).forget();
        console.log('Local publisher grant removed.');
    } finally {
        close();
    }
}
main().catch((error) => {
    const message = String(error?.message ?? '');
    const safe = [
        'Publisher OAuth endpoint returned HTTP ',
        'Use ',
        'Start the reader',
        'Choose a protected publisher',
        'This publisher already',
        'Authorization timed out.',
        'Publisher authorization was declined.',
        'Publisher granted scopes beyond',
        'Publisher did not ',
        'Issuer must ',
        'Could not open the sign-in browser.',
        'No supported token endpoint'
    ];
    console.error(
        safe.some((s) => message.startsWith(s)) && message.length < 160
            ? message
            : 'Publisher setup failed. Check the profile, Keychain availability and publisher OAuth support.'
    );
    process.exitCode = 1;
});
