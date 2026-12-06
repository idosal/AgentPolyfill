export type Family = {
    id: string;
    key: string;
    label: string;
    full: string;
    off: string;
    /** Other names of the global off switch that the family's adapters already read. */
    offAliases?: readonly string[];
    marker: string;
    askDefault: boolean;
    names: Record<string, string>;
};
export declare function defineFamily(value: unknown): Family;
/** Whether the family's global off switch is set to 1 under any of its names. */
export declare function familyOff(family: Family, env: Record<string, unknown>): boolean;

export type InventoryRow = {
    id: string;
    enabled: boolean;
    root?: string;
};
/** Only installation identities and roots cross into the claims process. */
export declare function bundleInventory(full: string, stdout?: string): {
    full: boolean;
    rows: InventoryRow[];
};
export declare function parseSettings(value: unknown, askDefault?: boolean): {
    ask: boolean;
    combine: boolean;
};
