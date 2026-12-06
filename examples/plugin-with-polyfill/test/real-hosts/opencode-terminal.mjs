// The original terminal export observes the commands registered by all its wrappers.
import { renameSync, writeFileSync } from 'node:fs';
export default {
    id: 'orchard',
    setup(ctx) {
        const file = process.env.BUNDLE_COMMAND_INVENTORY;
        const timer = setInterval(() => {
            const commands = ctx.keymap.commands().map(({ id, title }) => ({ id, title }));
            writeFileSync(file + '.tmp', JSON.stringify(commands));
            renameSync(file + '.tmp', file);
        }, 200);
        return () => clearInterval(timer);
    },
};
