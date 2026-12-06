import { runChoice } from '../../../events/copilot/src/bundle-kit/index.ts';
import { files } from './files-family.ts';

await runChoice(files, import.meta.url);
