import { runChoice } from '../../../events/copilot/src/bundle-kit/index.ts';
import { tasks } from './tasks-family.ts';

await runChoice(tasks, import.meta.url);
