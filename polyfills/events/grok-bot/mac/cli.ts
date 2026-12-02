#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { main } from './helper.ts';

main(process.argv.slice(2), fileURLToPath(import.meta.url)).then(
    () => process.exit(0),
    (e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); },
);
