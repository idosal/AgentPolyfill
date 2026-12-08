import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync, renameSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { LIMITS } from '../../core/src/download.ts';
import { loadFiles, prepare, sendUploads } from '../../core/src/upload.ts';
import { modelSchema } from '../../core/src/schema.ts';
import { readUploadTarget } from '../../core/src/targets.ts';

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
