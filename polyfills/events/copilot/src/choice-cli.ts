import { copilotHome } from './copilot-config.ts';
import { changeChoice, ownerKey, saveChoice } from './choice.ts';

const [owner, origin, answer] = process.argv.slice(2);
if (!owner || !origin || !(answer === 'on' || answer === 'off' || answer === 'reset')) {
    throw Error('Use node choice.mjs OWNER ORIGIN on|off|reset.');
}
const home = copilotHome(), key = ownerKey(owner, origin);
if (!await changeChoice(home, key, async () => saveChoice(home, key, answer))) {
    throw Error('Close the open Events question and try again.');
}
console.info('Choice saved. Reload plugins in each open Copilot session.');
