import { familyOff, type Family } from '../../../core/src/bundle/family.ts';
import { createChoices, choiceCommand } from './choice.ts';
import { ServiceClaims, sweepClaims } from './claims.ts';
import { createInventory, launcherFile, type CodexOptions } from './inventory.ts';

export { defineFamily, familyOff, type Family } from '../../../core/src/bundle/family.ts';
export { choiceCommand, choiceForm, type Ask } from './choice.ts';
export { launcherFile, type BundleMember, type BundlePlan, type CodexOptions, type Plugin } from './inventory.ts';

export function createBundleKit(family: Family, options: CodexOptions) {
    for (const role of ['choices', 'claims']) {
        if (!family.names[role]?.split('/').some(part => part && part !== '.')) throw Error('Missing Codex state folder: ' + role);
    }
    const choices = createChoices(family);
    const inventory = createInventory(family, options, choices);

    function usage(entry: string, bundledEntry: boolean): string {
        return bundledEntry
            ? `Invalid ${family.label} arguments. Run ${choiceCommand(entry, 'off')}, or replace off with on or reset.`
            : `Invalid arguments for the full ${family.label} helper. Run codex plugin list --json to find your plugin.`;
    }

    // A settings command changes only the installed owner verified by Codex.
    function handleChoiceCommand(entry: string, home: string, env: NodeJS.ProcessEnv, args: string[]): string | undefined {
        const [mode, value] = args;
        if (!args.length || (args.length === 1 && mode === '--bundled')) return;
        const bundledEntry = inventory.requiresBundle(entry);
        const setting = args.length === 1 && mode === '--reset-choice' ? 'reset' :
            args.length === 2 && mode === '--choice' && (value === 'on' || value === 'off' || value === 'reset') ? value : undefined;
        if (!setting || !bundledEntry) throw Error(usage(entry, bundledEntry));
        const command = choiceCommand(entry, setting);
        if (familyOff(family, env)) {
            const variable = [family.off, ...(family.offAliases ?? [])].find(key => env[key] === '1');
            throw Error(`${family.label} is disabled by ${variable}=1. Unset it, then run ${command}.`);
        }
        const { plan, blockedBy, refused } = inventory.verify(entry, home, env);
        const owner = plan?.owner;
        const why = inventory.unlisted(blockedBy, refused);
        if (!owner && why) throw Error(`Codex could not verify this copy, because it ${why}. Run codex plugin list to see why.`);
        if (!owner) throw Error(`Codex could not verify this copy. Check CODEX_HOME, then run codex plugin list --json to find the enabled plugin and check that the full ${family.label} plugin is off.`);
        const file = choices.choiceFile(home, owner.id);
        try {
            if (setting === 'reset') choices.resetChoice(file);
            else choices.setChoice(file, setting);
        } catch { throw Error(`Could not change the ${family.label} answer. Check folder permissions, then run ${command}.`); }
        if (setting === 'reset') return `Cleared the ${family.label} answer for ${owner.name}. New Codex sessions use the plugin default.`;
        const other = setting === 'on' ? 'off' : 'on';
        return `${family.label} is ${setting} for ${owner.name} in new Codex sessions. To turn it ${other}, run ${choiceCommand(entry, other)}.`;
    }

    return {
        ...choices, ...inventory, choiceCommand, launcherFile, usage, handleChoiceCommand,
        ServiceClaims: class extends ServiceClaims {
            constructor(home: string, copy: string) { super(family, home, copy); }
        },
        sweepClaims: (home: string) => sweepClaims(family, home)
    };
}
