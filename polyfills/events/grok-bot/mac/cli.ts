#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
// The Keychain module's builds for both kinds of Mac, put in by plugins/grok-bot/build.mjs.
import arm64 from 'keyring:arm64';
import x64 from 'keyring:x64';
import { main } from './helper.ts';

main(process.argv.slice(2), fileURLToPath(import.meta.url), () => (process.arch === 'arm64' ? arm64 : x64)).then(
    () => process.exit(0),
    (e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); },
);
