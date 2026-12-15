import { build } from 'esbuild';
import ts from 'typescript';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

export async function buildKit(root) {
    const kit = join(root, 'mod/hooks/kit');
    const args = process.argv.slice(2);
    const checking = args.includes('--check');
    const copyTo = args.includes('--kit') ? args[args.indexOf('--kit') + 1] : undefined;
    if ((args.includes('--kit') && (!copyTo || copyTo.startsWith('--'))) || (checking && !copyTo)) {
        throw Error('Usage: node build.mjs --kit <folder> [--check]');
    }

    async function syncFile(folder, name, bytes, check) {
        const file = join(folder, name);
        const existing = await readFile(file).catch(error => {
            if (error.code !== 'ENOENT') throw error;
        });
        if (existing?.equals(bytes)) return;
        if (check) {
            console.error(`Missing or different: ${file}`);
            process.exitCode = 1;
        } else {
            await writeFile(file, bytes);
        }
    }

    if (copyTo) {
        const dest = resolve(copyTo);
        if (!checking) await mkdir(dest, { recursive: true });
        const files = await readdir(kit);
        if (checking) {
            for (const name of await readdir(dest).catch(error => {
                if (error.code !== 'ENOENT') throw error;
                return [];
            })) {
                if (!files.includes(name)) {
                    console.error(`Unexpected file: ${join(dest, name)}`);
                    process.exitCode = 1;
                }
            }
        }
        for (const name of files) {
            await syncFile(dest, name, await readFile(join(kit, name)), checking);
        }
        return true;
    }

    // Emit the pure core descriptor and hook policy for both the host and native Node TypeScript callers.
    const core = '../core/src/bundle/family.ts';
    const policy = 'src/hook-policy.ts';
    const compiled = await build({
        absWorkingDir: root, stdin: { contents: `export * from '${core}'; export * from './${policy}';`, resolveDir: root },
        platform: 'neutral', format: 'esm', target: 'es2022', bundle: true, write: false,
        // Only the pure settings parser is reachable from a hook. Node's file readers stay in the CLI.
        plugins: [{ name: 'unused-core-file-readers', setup(build) {
            build.onResolve({ filter: /^node:(fs|crypto|path)$/ }, ({ path }) => ({ path, external: true, sideEffects: false }));
        } }],
    });
    const declarations = await Promise.all([core, policy].map(async file => {
        const source = await readFile(resolve(root, file), 'utf8');
        return ts.transpileDeclaration(source, { fileName: file, compilerOptions: { declaration: true } }).outputText;
    }));
    const generated = new Map([
        ['policy.js', compiled.outputFiles[0].contents],
        ['policy.d.ts', Buffer.from(declarations.join('\n'))],
    ]);

    const entry = 'src/kit/entry.ts';
    const claims = await build({
        absWorkingDir: root, entryPoints: [entry], platform: 'node', format: 'esm', target: 'node20',
        bundle: true, write: false,
    });
    generated.set('claims.mjs', claims.outputFiles[0].contents);
    const declaration = ts.transpileDeclaration(await readFile(join(root, entry), 'utf8'), {
        fileName: entry, compilerOptions: { declaration: true },
    }).outputText.replaceAll('../../mod/hooks/kit/', './');
    generated.set('claims.d.mts', Buffer.from(declaration));

    for (const [name, bytes] of generated) await syncFile(kit, name, bytes, Boolean(args.length));
    return false;
}
