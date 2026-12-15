import type { Family } from '../../../core/src/bundle/family.ts';
import { ownerKey, ownerLabel } from './settings.ts';

export const inventoryReason = (family: Family, owner: string) =>
    `OpenCode could not confirm the plugin inventory for ${family.label} in "${ownerLabel(owner)}" through plugin.list (run opencode plugin list).`;
export const markerReason = (family: Family, owner: string) =>
    `The ${family.label} copy in "${ownerLabel(owner)}" could not confirm its release in version.json (open the copy’s version.json).`;

/** Failed plugin rows can omit their id. Only the requested plugin's state determines the answer. */
export function activePlugin(rows: unknown, id: string): boolean | undefined {
    if (!Array.isArray(rows)) return;
    try {
        return rows.some(row => row.id === id && row.state.status === 'active');
    } catch {
        return undefined;
    }
}

// The local terminal asks the server for the current location's reasons when the person opens the palette.
export const diagnosticRpc = (family: Family, owner: string) => ({
    id: family.key + '-' + ownerKey(owner).slice(0, 20) + '-status',
    methods: { status: {
        input: { type: 'object', properties: { includeServers: { type: 'boolean' } }, required: ['includeServers'], additionalProperties: false },
        output: { type: 'object', properties: { ready: { type: 'integer' }, reasons: { type: 'array', items: { type: 'string' } } }, required: ['reasons'], additionalProperties: false },
        errors: {}
    } }, events: {}
} as const);
