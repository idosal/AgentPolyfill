import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';
import { MOD, ROOT } from './harness.ts';

export const cards = 'vendor/server-cards';
export const events = 'vendor/events';

const descriptor = `
import { defineFamily } from './kit/policy.js'
export const family = defineFamily({
  id: 'cards', key: 'cards', label: 'Server Cards', full: 'mcp-server-cards',
  off: 'MCP_SERVER_CARDS_DISABLED', offAliases: ['CARDS_TEST_OFF'], marker: 'mcp-cards-claude-code',
  askDefault: true, names: { store: 'mcp-server-cards/bundle', claims: 'plugins/cards-claims', data: 'mcp-server-cards' },
})
export const layout = { entry: 'cards-bundled.ts' }
`;

export const composed = `
import type { On } from 'claude-code'
import { registerHooks as eventsHooks, sessionPlugins as eventsPlugins } from '../vendor/events/hooks/bundled.ts'
import { registerHooks as cardsHooks, sessionPlugins as cardsPlugins } from '../vendor/server-cards/hooks/cards-bundled.ts'
export function register(on: On) {
  eventsHooks(on)
  cardsHooks(on)
  on('engine.*', {}, (_, e, next) => {
    if (next.is('engine.create', e)) { const inventory = {}; eventsPlugins(e.plugins, inventory); cardsPlugins(e.plugins, inventory) }
    return next(e)
  })
}
`;

export async function installFixture(root: string, name: string, version = '1.0.0') {
    const folder = join(root, cards);
    function put(path: string, contents: string) { writeFileSync(join(root, path), contents); }
    for (const dir of ['hooks', '.claude-plugin', cards + '/hooks', cards + '/dist']) mkdirSync(join(root, dir), { recursive: true });
    put('.claude-plugin/plugin.json', JSON.stringify({ name, version }));
    put('hooks/hooks.json', '{"modules":["./register.ts"]}');
    put('hooks/register.ts', composed);
    const manifest = JSON.parse(readFileSync(join(ROOT, 'bundle-manifest.json'), 'utf8'));
    for (const file of manifest.files) cpSync(join(ROOT, file.from), join(root, events, file.to));
    cpSync(join(MOD, 'hooks/kit'), join(folder, 'hooks/kit'), { recursive: true });
    put(cards + '/dist/package.json', JSON.stringify({ type: 'module', name: 'mcp-cards-claude-code', version }));
    put(cards + '/bundle.json', '{"ask":false}');
    put(cards + '/hooks/family.ts', descriptor);
    put(cards + '/hooks/bundle-host.ts', `
import type { EngineInterface } from 'claude-code'
export function familyHost($: EngineInterface) {
  return { env: { get: async (name: string) => {
    if (name === 'MCP_SERVER_CARDS_DISABLED') return $.env.get('MCP_SERVER_CARDS_DISABLED')
    if (name === 'CARDS_TEST_OFF') return $.env.get('CARDS_TEST_OFF')
  } } }
}`);
    put(cards + '/hooks/cards-bundled.ts', `
import type { On } from 'claude-code'
import { family, layout } from './family'
import { createBundle, registerBundle, memberData } from './kit/bundle'
const owners = new Map<string, string>()
const copy = createBundle(family, {
  layout, moduleDir: (import.meta as ImportMeta & { dir?: string }).dir,
  toolNames: ['describe_card'], questionDetail: owner => "Claude Code can describe cards for " + owner + ".",
  start(_, m) { owners.set(m.name, memberData(family, m.data, m.name)) },
  stop(_, m) { owners.delete(m.name) },
  tools: () => [{ name: 'describe_card', description: 'Describe a server card.', inputSchema: { type: 'object' } }],
  call: () => ({ result: JSON.stringify(Object.fromEntries(owners)) }),
})
export function registerHooks(on: On) { registerBundle(on, copy) }
export function sessionPlugins(names: readonly string[], inventory?: import('./kit/bundle').StartupInventory) { copy.sessionPlugins(names, inventory) }
export function register(on: On) {
  registerHooks(on)
  on('engine.*', {}, (_, e, next) => {
    if (next.is('engine.create', e)) sessionPlugins(e.plugins)
    return next(e)
  })
}`);
    await build({
        absWorkingDir: folder, stdin: { contents: `import { runClaims } from './hooks/kit/claims.mjs';
import { family, layout } from './hooks/family.ts'; await runClaims(family, layout);`, resolveDir: folder },
        outfile: join(folder, 'dist/claims.js'), platform: 'node', format: 'esm', bundle: true,
    });
}
