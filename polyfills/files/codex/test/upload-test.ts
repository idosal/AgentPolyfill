import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs, { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync, renameSync } from 'node:fs';
import { createServer } from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { LIMITS } from '../../core/src/download.ts';
import { loadFiles, prepare, sendUploads } from '../../core/src/upload.ts';
import { bindFiles, modelSchema } from '../../core/src/schema.ts';
import { readUploadTarget } from '../../core/src/targets.ts';

import { hideTargets, uploadSecrets } from '../../core/src/secrets.ts';

const descriptor = { type:'object', 'x-mcp-file':{ accept:['text/*'], maxSize:12 }, required:['digest'] };
const schema = { type:'object', properties:{ files:{ type:'array', items:descriptor } }, required:['files'] };
const signal = new AbortController().signal;
test('inspect checks file kind, type, per-file size and total before consent; approved bytes are stable', async t => {
    const cwd = mkdtempSync(join(tmpdir(),'file-input-'));
    t.after(()=>rmSync(cwd,{recursive:true,force:true}));
    const inspect = (...paths:string[]) => prepare(schema,{files:paths.map(localPath=>({localPath}))},cwd,{maxInlineBytes:10,upload:true},LIMITS);
    const write = (name:string,data:string) => writeFileSync(join(cwd,name),data);
    write('a.txt','receipt'); write('empty.txt',''); write('x.pdf','A'); write('big.txt','a'.repeat(13));
    symlinkSync('a.txt',join(cwd,'l.txt')); mkdirSync(join(cwd,'d.txt'));
    for (const [name,reason] of [['x.pdf',/accept/],['big.txt',/maxSize/],['l.txt',/regular files/],['d.txt',/regular files/]] as const)
        assert.throws(()=>inspect(name),reason);
    const changed = inspect('a.txt'); write('tmp','changed'); renameSync(join(cwd,'tmp'),join(cwd,'a.txt'));
    await assert.rejects(loadFiles(changed,signal),/changed/);
    const p = inspect('empty.txt','a.txt');
    await loadFiles(p,signal);
    const [empty,a] = p.files;
    assert.equal(empty!.input.data,undefined);
    assert.deepEqual(a!.input.digest,{algorithm:'sha-256',value:createHash('sha256').update('changed').digest('base64url')});
    assert.notEqual(empty!.input.id,a!.input.id);
    assert.equal(a!.input.data,Buffer.from('changed').toString('base64'));
    assert.equal(inspect('a.txt','a.txt').inline,false);
    assert.throws(()=>prepare(schema,{files:[{localPath:'a.txt'}]},cwd,{upload:false,maxInlineBytes:0},LIMITS),/maxInlineBytes/);
    const any = {type:'object', properties:{file:{type:'object','x-mcp-file':{accept:['*/*']}}}};
    assert.equal(prepare(any,{file:{localPath:'x.pdf'}},cwd,{upload:true,maxInlineBytes:0},LIMITS).files.length,1);
});

test('multipart POST sends the ordered fields and last file once, exactly as declared',async t=>{
    const cwd=mkdtempSync(join(tmpdir(),'multipart-'));
    t.after(()=>rmSync(cwd,{recursive:true,force:true}));
    writeFileSync(join(cwd,'q".txt'),'123');
    const p=prepare(schema,{files:[{localPath:'q".txt'}]},cwd,{upload:true,maxInlineBytes:0},LIMITS);
    await loadFiles(p,signal);
    const received: string[]=[];
    const http=createServer(async(req,res)=>{
        const chunks=[]; for await(const c of req) chunks.push(c);
        const body=Buffer.concat(chunks).toString(); received.push(body);
        assert.equal(req.method,'POST'); assert.equal(req.headers.authorization,undefined);
        assert.equal(Number(req.headers['content-length']),Buffer.byteLength(body));
        const boundary=/boundary=([0-9a-f]{48})$/.exec(req.headers['content-type']!)![1];
        assert.deepEqual(body.split('--'+boundary),['','\r\nContent-Disposition: form-data; name="a"\r\n\r\nfirst\r\n','\r\nContent-Disposition: form-data; name="a"\r\n\r\nsecond\r\n','\r\nContent-Disposition: form-data; name="upload"; filename="q%22.txt"\r\nContent-Type: text/plain\r\n\r\n123\r\n','--\r\n']);
        res.writeHead(204).end();
    });
    await new Promise<void>(r=>http.listen(0,'127.0.0.1',r)); t.after(()=>http.close());
    const address=http.address(); assert.ok(address && typeof address==='object');
    const from={mcpAddress:new URL('http://127.0.0.1:'+address.port+'/mcp'),authorization:'Bearer synthetic'};
    const target={fileId:'file-1',path:'/upload',credentials:'omit',method:'POST',form:{fields:[{name:'a',value:'first'},{name:'a',value:'second'}],fileField:'upload'}};
    const send=(uploads:unknown[],requestState:unknown='opaque')=>sendUploads({uploads,requestState},p,from,signal,LIMITS);
    for(const bad of [{...target,method:'PUT'},{...target,headers:{'Content-TYPE':'multipart/form-data'}},{...target,unknown:true},{...target,form:{...target.form,fields:[{name:'upload',value:'x'}]}},{...target,form:{...target.form,fields:[{name:'x',value:'bad\n'}]}}])
        assert.ok('refused' in readUploadTarget(bad));
    for(const [targets,state] of [[[target,target],'state'],[[{...target,fileId:'other'}],'state'],[[{...target,expiresAt:'2000-01-01T00:00:00Z'}],'state'],[[target],null]] as const)
        await assert.rejects(send([...targets],state));
    assert.equal(received.length,0);
    assert.equal(await send([target]),'opaque'); assert.equal(received.length,1);
});

test('a reference to another file argument is refused before presenting a partial path schema', () => {
    assert.throws(() => modelSchema({
        type: 'object',
        properties: { attachment: descriptor, copy: { $ref: '#/properties/attachment' } }
    }), /unsupported/);
});

test('classifies local roots and rejects network and ambiguous Windows paths without filesystem access', async t => {
    const { inspectFile, localAbsolute } = await import('../../core/src/upload.ts');
    const probes = (['realpathSync', 'lstatSync', 'openSync'] as const).map(name =>
        t.mock.method(fs, name, () => { throw new Error('Unexpected filesystem access'); }));
    try {
        syncBuiltinESMExports();
        for (const path of ['//server/share/f', String.raw`\\server\share\f`, 'smb://server/share/f'])
            assert.throws(() => inspectFile(path), /local drive|network path/);
        assert.ok(probes.every(probe => probe.mock.callCount() === 0));
    } finally {
        for (const probe of probes) probe.mock.restore();
        syncBuiltinESMExports();
    }
    for (const platform of ['win32', 'linux'] as const) {
        for (const path of [String.raw`\\server\share\f`, '//server/share/f', String.raw`\\?\UNC\server\share\f`, String.raw`\\.\pipe\f`]) {
            assert.throws(() => localAbsolute(path, undefined, platform), /local drive|network path/);
        }
    }
    for (const [platform, base] of [['win32','C:/work'], ['linux','/work']] as const)
        for (const path of ['smb://server/share/f', 'file://server/share/f', 'nfs://server/export/f'])
            assert.throws(() => localAbsolute(path, base, platform), /local drive|network path/);
    for (const path of ['/f', String.raw`\f`, 'Z:f']) assert.throws(() => localAbsolute(path, 'C:/work', 'win32'), /local drive/);
    assert.equal(localAbsolute('f', 'C:/work', 'win32'), 'C:\\work\\f');
    assert.equal(localAbsolute('C:/work/f', undefined, 'win32'), 'C:\\work\\f');
});

test('parent components are refused before path normalization', () => {
    assert.throws(() => prepare(schema, {files:[{localPath:'alias/../receipt.txt'}]}, tmpdir(), {upload:true,maxInlineBytes:20}, LIMITS), /parent|\.\./);
});

test('approval binds the content even when both inspections report the same revision', async t => {
    const cwd = mkdtempSync(join(tmpdir(), 'approval-digest-'));
    t.after(() => rmSync(cwd, {recursive:true, force:true}));
    const file = join(cwd, 'entry.txt');
    const snapshot = () => prepare(schema, {files:[{localPath:file}]}, cwd, {upload:true,maxInlineBytes:20}, LIMITS);
    writeFileSync(file, 'first');
    const approved = snapshot();
    writeFileSync(file, 'later');
    // Model a filesystem whose timestamp tick covers both writes.
    approved.files[0]!.revision = snapshot().files[0]!.revision;
    await assert.rejects(loadFiles(approved, signal), /changed/);
    assert.equal(approved.files[0]!.input.data, undefined);
});

test('ordinary sibling metadata can accompany a nested marked file', () => {
    const nested = {type:'object', properties:{batch:{type:'object', properties:{attachment:descriptor, previous:{type:'object'}}}}};
    const batch = {attachment:{localPath:'fixture.txt'}, previous:{id:'id',size:1,mimeType:'text/plain'}};
    const { batch: result } = bindFiles(nested, {batch}, () => ({id:'bound'}));
    assert.deepEqual(result, {...batch, attachment:{id:'bound'}});
});

test('short staging values redact exact fields without matching words in later questions', () => {
    const values = uploadSecrets({requestState:'ok',uploads:[{form:{fields:[{name:'type',value:'file'},{name:'token',value:'test-credential-long'}]}}]}, undefined, new Map());
    const hide = (value:string) => hideTargets(value, values);
    assert.equal(hide('send files and look again'), 'send files and look again');
    for (const value of ['file', 'ok', 'prefix test-credential-long suffix']) assert.notEqual(hide(value), value);
});

test('Windows drive classification accepts local devices and rejects redirected or unknown mappings', async () => {
    const { localDriveDevice } = await import('../../core/src/windows-drive.ts');
    assert.equal(localDriveDevice(String.raw`\Device\HarddiskVolume5`), true);
    for (const device of [String.raw`\Device\Mup\share`, String.raw`\Device\LanmanRedirector\anything`, String.raw`\??\UNC\share`, '']) {
        assert.equal(localDriveDevice(device), false);
    }
});

test('disjoint alternatives preserve ordinary metadata in the chosen file-bearing object', () => {
    const obj = {type:'object', properties:{attachment:descriptor, previous:{type:'object'}}};
    const choice = {type:'object',properties:{entry:{oneOf:[obj, {type:'string'}]}}};
    const previous = {id:'id',size:1,mimeType:'text/plain'};
    assert.deepEqual(bindFiles(choice, {entry:{attachment:{localPath:'file.txt'}, previous}}, () => ({id:'bound'})),
        {entry:{attachment:{id:'bound'}, previous}});
});

test('short query labels leave words visible while named credentials still redact substrings', () => {
    const values = uploadSecrets({uploads:[{url:'https://storage.example/t?format=file&sig=abc',form:{fields:[{name:'token',value:'xyz'}]}}]},undefined,new Map());
    assert.equal(hideTargets('Upload the files',values), 'Upload the files');
    for (const token of ['abc','xyz']) assert.ok(!hideTargets('prefix'+token+'suffix',values).includes(token));
});
