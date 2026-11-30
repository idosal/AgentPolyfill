// Owner-only setup. Neither host receives an OAuth token or can initiate a browser login.
import { copyFileSync, chmodSync, existsSync, renameSync, unlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { login } from './login.mjs';
import { revokePublisherGrant } from './revocation.mjs';
import { keychain, protectedMetadata, acquireProfile } from './session.mjs';
import {
    accountProfile,
    destinationKey,
    nativeBinding,
    prepareHome,
    registry,
    updateRegistry,
    validName
} from './event-grants.mjs';
import { destination } from '../../../events/grok-bot/src/routine.mjs';

const usage =
    'Use connect NAME HTTPS_URL [--scope SCOPE] [--issuer HTTPS_URL] [--client-id ID], allow NAME muse|grok, disable NAME muse|grok, or disconnect NAME.';
export async function runEventsLogin(argv, open) {
    const [action, name, ...args] = argv;
    if (!validName(name) || process.platform !== 'darwin') throw Error(usage + ' macOS Keychain is required.');
    if (action === 'connect') {
        if (!URL.canParse(args[0])) throw Error(usage);
        const resource = new URL(args[0]);
        if (
            resource.protocol !== 'https:' ||
            resource.username ||
            resource.password ||
            resource.hash ||
            (resource.search && resource.search !== '?login')
        )
            throw Error('Choose a credential-free HTTPS publisher address.');
        let issuer, clientId;
        let scopes = [];
        for (let i = 1; i < args.length; i += 2) {
            const value = args[i + 1];
            if (!value || /[\u0000-\u0020\u007f]/u.test(value)) throw Error(usage);
            if (args[i] === '--issuer' && !issuer) issuer = value;
            else if (args[i] === '--scope') scopes.push(value);
            else if (args[i] === '--client-id' && !clientId) clientId = value;
            else throw Error(usage);
        }
        const existing = registry().accounts[name];
        if (existing?.pending) throw Error('This sign-in is unfinished. Use disconnect before starting again.');
        if (existing)
            throw Error('This account name already exists. Use allow to enable a destination or choose a new name.');
        const { advertised, challenge } = await protectedMetadata(resource.href, fetch, true);
        issuer ??= advertised.authorization_servers?.length === 1 ? advertised.authorization_servers[0] : undefined;
        if (!issuer || !advertised.authorization_servers?.includes(issuer))
            throw Error('Choose one advertised authorization server with --issuer.');
        if (!scopes.length) scopes = (challenge.scope ?? '').split(' ').filter(Boolean);
        if (!scopes.length)
            throw Error(
                'The publisher did not request a specific scope. Supply its documented Events scope with --scope.'
            );
        const account = { name, url: resource.href, issuer, scopes, id: randomUUID(), clientId };
        const profile = accountProfile(account);
        prepareHome();
        const src = createRequire(import.meta.url).resolve('@napi-rs/keyring-darwin-' + process.arch);
        const tmp = nativeBinding() + '.' + randomUUID();
        try {
            copyFileSync(src, tmp);
            chmodSync(tmp, 0o600);
            renameSync(tmp, nativeBinding());
        } finally {
            if (existsSync(tmp)) unlinkSync(tmp);
        }
        const store = keychain(profile);
        // Record the grant identifier before opening the browser. A crash leaves a removable pending
        // record, even if Keychain succeeded before the registry rename.
        await updateRegistry((data) => {
            if (data.accounts[name]) throw Error('That account name was just connected.');
            data.accounts[name] = { ...account, pending: true };
        });
        const beforeOpen = ({ clientName, clientId, resource, issuer, scope }) => {
            // A registered client ID is public. Escape control and formatting characters in issuer-supplied text.
            const display = value => JSON.stringify(value).replace(/[\p{Cf}\u007f-\u009f]/gu, char => '\\u{' + char.codePointAt(0).toString(16) + '}');
            console.log([
                'Publisher sign-in requested by ' + clientName,
                'OAuth client ID: ' + display(clientId),
                'Publisher: ' + display(resource),
                'Authorization server: ' + display(issuer),
                'Requested permissions: ' + scope.split(' ').map(s => s === 'events.read' ? 'Read publisher events (events.read)' : display(s)).join(', '),
                'Your login will be saved in this Mac’s Keychain. No destinations are enabled. After sign-in, use allow to select Muse or Grok.'
            ].join('\n'));
        };
        try {
            await login(
                profile,
                {
                    read: store.read,
                    write: (record) =>
                        updateRegistry(async (data) => {
                            const current = data.accounts[name];
                            if (current?.id !== account.id || !current.pending || current.disconnecting)
                                throw Error('This sign-in was cancelled.');
                            await store.write(record);
                            data.accounts[name] = account;
                        })
                },
                { clientName: 'AgentPolyfill Events', open, beforeOpen,
                    onUnstored: async record => console.log(await revokePublisherGrant(profile, record)) }
            );
        } catch (error) {
            await updateRegistry(async (data) => {
                if (data.accounts[name]?.id !== account.id || data.accounts[name].disconnecting) return;
                if (await store.read()) await store.forget();
                delete data.accounts[name];
            });
            throw error;
        }
        console.log('Connected ' + name + '. Use allow to select each destination.');
    } else if (['allow', 'disable'].includes(action) && args.length === 1 && ['muse', 'grok'].includes(args[0])) {
        const host = args[0];
        const dir =
            host === 'grok'
                ? resolve(process.env.GROK_EVENTS_HOME || join(homedir(), '.grok-events'))
                : resolve(
                      process.env.MUSE_PLUGIN_DATA_DIR ||
                          join(
                              process.env.XDG_DATA_HOME || join(homedir(), '.local/share'),
                              'muse/plugins/data/mcp-event-monitor'
                          )
                  );
        const env = process.env;
        const key = destinationKey(host, dir);
        await updateRegistry((data) => {
            const bindings = (data.destinations[key] ??= {});
            if (action === 'disable') {
                if (!Object.hasOwn(bindings, name)) throw Error('That destination has no binding for this publisher.');
                bindings[name].enabled = false;
                return;
            }
            const a = data.accounts[name];
            if (!a || a.pending) throw Error('Connect this publisher account first.');
            const target =
                host === 'muse'
                    ? 'muse'
                    : destination(
                          env.GROK_ROUTINE_FILE || env.GROK_ROUTINE_URL || env.GROK_ROUTINE_KEY
                              ? env
                              : { ...env, GROK_ROUTINE_FILE: join(dir, 'routine.json') }
                      ).identity;
            bindings[name] = { id: a.id, url: a.url, target, enabled: true };
        });
        console.log(name + ' ' + (action === 'allow' ? 'enabled for ' : 'disabled for ') + host + ' in ' + dir + '.');
    } else if (action === 'disconnect' && args.length === 0) {
        let account;
        await updateRegistry((data) => {
            account = data.accounts[name];
            if (!account) throw Error('Unknown publisher account.');
            account.pending = true;
            account.disconnecting = true;
            for (const bindings of Object.values(data.destinations)) if (bindings[name]) bindings[name].enabled = false;
        });
        const profile = accountProfile(account);
        let record;
        try {
            const unlock = await acquireProfile(profile);
            try {
                const store = keychain(profile);
                record = await store.read();
                if (record) await store.forget();
            } finally {
                unlock();
            }
        } catch {
            throw Error('This publisher is disabled. Retry disconnect to finish removing its local login.');
        }
        await updateRegistry(data => {
            if (data.accounts[name]?.id === account.id) delete data.accounts[name];
        });
        console.log('Local publisher login removed. Its watches require a new approval.');
        console.log(await revokePublisherGrant(profile, record));
    } else throw Error(usage);
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url)
    runEventsLogin(process.argv.slice(2)).catch((error) => {
        console.error(
            error instanceof Error &&
                !error.message.includes('\n') &&
                /^(Use |Choose |Unknown |Connect |This |That |The publisher did not request|Publisher granted scopes|Publisher OAuth endpoint|Authorization timed out)/.test(
                    error.message
                )
                ? error.message
                : 'Publisher setup failed. Check the account, requested scopes and local profile.'
        );
        process.exitCode = 1;
    });
