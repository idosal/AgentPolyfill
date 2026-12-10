import {build} from 'esbuild';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const {metafile} = await build({entryPoints:['web/host.mjs'], bundle:true, platform:'browser',
    outfile:'dist/host.js', metafile:true});
const packages = new Set();
for (const input of Object.keys(metafile.outputs['dist/host.js'].inputs)) {
    const dir=input.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1];
    if (dir) packages.add(dir);
}
const notices=[];
for (const dir of [...packages].sort()) {
    const pkg=JSON.parse(await readFile(join(dir,'package.json'),'utf8'));
    const files=(await readdir(dir)).filter(name=>/^(licen[cs]e|copying|notice|copyright)(?:\.|$)/i.test(name)).sort();
    if (!files.length) throw Error('Missing license for '+pkg.name);
    notices.push(pkg.name+' '+pkg.version);
    for (const file of files) notices.push((await readFile(join(dir,file),'utf8')).trim());
}
notices.push(await readFile('example/NOTICES.txt','utf8'));
await writeFile('ios/THIRD_PARTY_LICENSES.txt',notices.join('\n\n')+'\n');
await import('./direct-renderer.mjs');
