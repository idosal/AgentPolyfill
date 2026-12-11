import { fileURLToPath } from 'node:url';
import { filesBundle, flag } from './bundle.ts';

const { kit, service } = filesBundle();
const entry = fileURLToPath(import.meta.url), argv = process.argv.slice(2);
if (argv.includes(flag) || kit.isChoice(entry, argv)) await kit.run(entry, argv, service);
