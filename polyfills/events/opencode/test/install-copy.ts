// Applies the manifest to a local ESM package with an existing server entry.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
export async function installCopy(
    dir: string,
    owner: string,
    folder: string,
    source = 'export default { id: ' + JSON.stringify(owner) + ', setup() {} }',
    tui?: string,
    replacements: Record<string, Uint8Array> = {}
) {
    const manifest = JSON.parse(readFileSync(new URL('bundle-manifest.json', root), 'utf8'));
    const pkg = { name: owner, version: '1.0.0', type: 'module', main: './original.mjs', exports: {} as Record<string, string> };
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'original.mjs'), source);
    for (const { from, to } of manifest.files) {
        const dest = join(dir, folder, to);
        mkdirSync(dirname(dest), { recursive: true });
        if (replacements[to]) writeFileSync(dest, replacements[to]!);
        else copyFileSync(new URL(from, root), dest);
    }
    if (tui) {
        writeFileSync(join(dir, 'previous-tui.mjs'), tui);
        pkg.exports['./tui'] = './previous-tui.mjs';
    }
    const entries = manifest.entry.modules as { export: string; fallback?: 'main'; file: string; module: string; factory: string }[];
    for (const entry of entries) {
        const expand = (s: string) => s.replaceAll('{folder}', folder);
        const file = expand(entry.file);
        const original = pkg.exports[entry.export] ?? (entry.fallback && pkg[entry.fallback]);
        const spec = (s: string) =>
            JSON.stringify(
                './' +
                    relative(dirname(join(dir, file)), join(dir, s))
                        .split('\\')
                        .join('/')
            );
        writeFileSync(
            join(dir, file),
            [
                'import { ' + entry.factory + ' as wrap } from ' + spec(expand(entry.module)),
                original ? 'import previous from ' + spec(original) : 'const previous = undefined',
                'export default wrap(previous,' + JSON.stringify(manifest.entry.argument.replace('{owner}', owner)) + ')'
            ].join('\n')
        );
        pkg.exports[entry.export] = './' + file;
    }
    writeFileSync(join(dir, manifest.entry.package), JSON.stringify(pkg));
    return {
        manifest,
        server: (await import(pathToFileURL(join(dir, pkg.exports['.']!)).href)).default,
        terminal: (await import(pathToFileURL(join(dir, pkg.exports['./tui']!)).href)).default
    };
}
