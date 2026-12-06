import type { Family } from '../../../core/src/bundle/family.ts';
import type { Member } from './bundle.ts';
import { changeChoice, choice, firstUnavailableNotice, saveChoice } from './choice.ts';
import { serverTerminalOpen } from './host.ts';
import { choiceCommand, shellQuote } from './choice-command.ts';

export type SelectChoice = (message: string, options: string[]) => Promise<string | null | undefined>;
type Tell = (text: string) => void | Promise<void>;

export function ownerQuestion(family: Family, owner: Member, detail?: string) {
    return `Turn on ${family.label} for ${owner.owner}?` + (detail ? ' ' + detail : '');
}

function change(owner: Member, answer: 'on' | 'off') {
    const mount = owner.origin.startsWith('path:') ? 'Keep copilot --experimental --plugin-dir ' + shellQuote(owner.root) + ' open. ' : '';
    return mount + 'To turn it ' + answer + ', run ' + choiceCommand(owner.folder, owner.owner, owner.origin, answer);
}

export async function reportUnavailable(family: Family, question: string, tell: Tell, home: string, owner: Member) {
    if (firstUnavailableNotice(family, home, owner.key)) {
        await tell(question + ' ' + family.label + ' for ' + owner.owner + ' is off because Copilot could not show the question. ' + change(owner, 'on'));
    }
}

type QuestionOptions = {
    family: Family; home: string; owner: Member; detail?: string;
    select?: SelectChoice; tell: Tell;
    current: () => boolean | Promise<boolean>;
};

// The selection and the CLI share the owner lock. An unavailable form leaves the default pending.
export function askServerOwner({ select, ...options }: QuestionOptions) {
    return askOwner({ ...options, select: select && (async (message, choices) =>
        serverTerminalOpen(options.home) ? select(message, choices) : undefined) });
}

export async function askOwner({ family, home, owner, detail, select, tell, current }: QuestionOptions,
    saveUnavailable?: () => boolean) {
    if (!owner.ask || owner.permitted || choice(family, home, owner.key)) return false;
    const question = ownerQuestion(family, owner, detail);
    let granted = false;
    await changeChoice(family, home, owner.key, async () => {
        if (choice(family, home, owner.key) || !await current()) return;
        let answer;
        try { answer = await select?.(question, ['Not now', 'Turn on']); }
        catch { /* The host could not put the question. */ }
        if (!await current()) return;
        if (answer === undefined) {
            if (saveUnavailable?.()) saveChoice(family, home, owner.key, 'off');
            await reportUnavailable(family, question, tell, home, owner);
            return;
        }
        granted = answer === 'Turn on';
        const state = granted ? 'on' : 'off';
        saveChoice(family, home, owner.key, state);
        await tell(family.label + ' for ' + owner.owner + ' is ' + state + '. ' + change(owner, granted ? 'off' : 'on'));
    });
    return granted;
}
