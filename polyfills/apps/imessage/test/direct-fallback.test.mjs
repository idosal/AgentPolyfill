import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {agentRequest} from '../agent-client.mjs';

test('a private HTTP MCP result stays in the ordinary native reply path',async t=>{
    const privateToken='test-recipient-must-never-receive-this';
    const methods=[];
    const upstream=createServer(async(req,res)=>{
        if(req.headers.authorization!=='Bearer '+privateToken) {
            res.writeHead(401,{'WWW-Authenticate':'Bearer'});res.end();return;
        }
        if(req.method!=='POST') {res.writeHead(405);res.end();return;}
        const chunks=[];for await(const chunk of req) chunks.push(chunk);
        const body=JSON.parse(Buffer.concat(chunks));
        methods.push(body.method);
        if(!Object.hasOwn(body,'id')) {res.writeHead(202);res.end();return;}
        const tool={name:'budget',inputSchema:{type:'object'},_meta:{ui:{resourceUri:'ui://budget/app'}}};
        const result=body.method==='initialize'?{protocolVersion:body.params.protocolVersion,serverInfo:{name:'Private Budget',version:'1'},capabilities:{tools:{},resources:{}}}:
            body.method==='tools/list'?{tools:[tool]}:{content:[{type:'text',text:'Private budget summary'}],_meta:{private:true}};
        res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({jsonrpc:'2.0',id:body.id,result}));
    });
    upstream.listen(0,'127.0.0.1');await once(upstream,'listening');
    t.after(()=>{upstream.closeAllConnections();upstream.close()});
    const dir=await mkdtemp(join(tmpdir(),'imsg-private-'));t.after(()=>rm(dir,{recursive:true,force:true}));
    const socket=join(dir,'broker.sock'),cfg=join(dir,'config.json'),chatId='iMessage;-;+18885551212';
    const endpoint='http://127.0.0.1:'+upstream.address().port+'/mcp';
    await writeFile(cfg,JSON.stringify({socket,chatId,serverName:'private',mcpServers:{private:{url:endpoint,
        direct:true,headers:{Authorization:'Bearer '+privateToken}}},blooio:{teamId:'ABCDE12345',bundleId:'test.counter.extension',channelId:'ch_fixture'}}));
    const child=spawn(process.execPath,[fileURLToPath(new URL('../agent-service.mjs',import.meta.url)),cfg],
        {env:{...process.env,BLOOIO_API_KEY:'fixture-only',MCP_DIRECT_SIMULATOR:'1'},stdio:['ignore','pipe','inherit']});
    t.after(async()=>{if(child.exitCode===null && child.signalCode===null) {const done=once(child,'exit');child.kill();await done;}});
    const [ready]=await once(createInterface({input:child.stdout}),'line');assert.equal(ready,'Native Messages direct delivery ready.');
    const {tools}=await agentRequest(socket,'/catalog',{});
    const input={chatId,turn:'hermes:event',agentSession:'hermes:fixture',tool:'budget',args:{},descriptor:tools[0],callId:'only-call'};
    const original=await agentRequest(socket,'/invoke',input);
    assert.deepEqual(original,{result:{content:[{type:'text',text:'Private budget summary'}]}});
    assert.deepEqual(await agentRequest(socket,'/invoke',input),original);
    assert.deepEqual(await agentRequest(socket,'/reply',{chatId,turn:input.turn,text:'Private budget summary'}),{handled:false});
    assert.equal(methods.filter(m=>m==='tools/call').length,1);
    assert.ok(!methods.includes('resources/read'));
    assert.equal((await fetch(endpoint,{method:'POST'})).status,401);
});
