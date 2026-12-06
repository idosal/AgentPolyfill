import { basename } from 'node:path';
import { museCopy } from '../../../core/src/bundle/copyServer.ts';
import type { Family } from '../../../core/src/bundle/family.ts';
import type { Json } from './types.ts';

export const isBundleServer = (cap: Json) => !!museCopy(cap);

export function ownLauncher(family: Family, cap: Json) {
    return museCopy(cap)?.key === family.key && cap.id === family.key + '-copy' && cap.transport === 'stdio' &&
        Array.isArray(cap.command) && cap.command.length === 3 && cap.command[0] === 'node' &&
        typeof cap.source_relative_path === 'string' && basename(cap.source_relative_path) === family.marker &&
        cap.command[1] === cap.source_relative_path;
}
