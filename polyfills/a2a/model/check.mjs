import { fileURLToPath } from 'node:url';
import { checkModel } from '../../../tools/muse-grok/model/everystate.mjs';

const directory = fileURLToPath(new URL('.', import.meta.url));
for (const [config, expected] of [
    ['grok', null], ['tagged', null], ['deduplicating', null],
    ['no-remote-dedup', 'AtMostOneEffect'], ['no-id', 'NoWrongQuestion'],
]) {
    const count = checkModel(directory, 'A2AReplay', config + '.cfg', expected);
    console.log(config, count, expected ? 'detected ' + expected : 'all invariants hold');
}
