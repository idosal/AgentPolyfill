import { runChoice } from './bundle-kit/choice-cli.ts';
import { eventsFamily } from './events-family.ts';

await runChoice(eventsFamily, import.meta.url);
