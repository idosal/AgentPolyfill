// Which of Pi's tools is a server's tool. Pi names it `mcp__<server>__<tool>`, with `_` for what isn't a letter,
// a digit or `_`, and gives a name that is too long, or that two of a server's tools share, a part made of the
// server's and the tool's own names (pi-mcp's naming.js in Pi 1.8.0, which an extension can't import).

import { createHash } from 'node:crypto';

const MOST = 64;
const plain = (server: string, tool: string) => `mcp__${server}__${tool}`.replace(/[^A-Za-z0-9_]/g, '_');

/** Whether one of the names `usable` takes is this tool's, and no other's of the ones the server lists. */
export function isUsable(server: string, tool: string, listed: readonly string[], usable: (name: string) => boolean): boolean {
    const name = plain(server, tool);
    const hash = createHash('sha256').update(`${server}\0${tool}`).digest('hex').slice(0, 8);
    if (usable(`${name.slice(0, MOST - hash.length - 1)}_${hash}`)) return true;
    return name.length <= MOST && usable(name) && !listed.some((other) => other !== tool && plain(server, other) === name);
}
