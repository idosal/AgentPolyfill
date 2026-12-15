import {withRpc} from '../examples/plugin-with-polyfill/test/real-hosts/rpc.mjs'
import {write,command,json,tree} from '../examples/plugin-with-polyfill/test/real-hosts/common.mjs'

import {mkdtempSync, mkdirSync,cpSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
const root=mkdtempSync(join(tmpdir(),'hf-test-')),url='https://huggingface.co/mcp'
const hash=s=>createHash('sha256').update(s).digest('hex')
let id=0,session
async function hf(method,params){
 const res=await fetch(url,{method:'POST',headers:{...(session?{'mcp-session-id':session,'mcp-protocol-version':'2025-11-25'}:{}),'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:method.startsWith('notifications/')?undefined:++id,method,params}),signal:AbortSignal.timeout(25000)})
 session??=res.headers.get('mcp-session-id')
 const data=await res.text()
 if(method.startsWith('notifications/'))return
 console.log(method,res.status,method==='initialize'?data.slice(0,270):data.length)
 const msg=JSON.parse(data.startsWith('{')?data:data.split('\n').find(l=>l.startsWith('data:')).slice(5))
 assert(msg.result);return msg.result
}
const pkg={name:'hfhub',version:'1.0.0',description:'Public Hugging Face MCP server'}
const config={mcpServers:{huggingface:{url}}}
const init=await hf('initialize',{protocolVersion:'2025-11-25',clientInfo:{name:'agentpolyfill-interop',version:'1'},capabilities:{extensions:{'io.modelcontextprotocol/skills':{}}}})
console.log(init.capabilities)
await hf('notifications/initialized',{})
const {skills}=await hf('skills/list',{})
const entry=skills.find(x=>x.uri.includes('local-models'))||skills[0]
console.log('picked',entry.uri,skills.length)
const tool=(await hf('tools/list',{})).tools.find(t=>t.name==='hub_repo_details')
console.log('HF schema',JSON.stringify(tool.inputSchema).slice(0,900))
const model='google-bert/bert-base-uncased'
const input=Object.fromEntries(Object.keys(tool.inputSchema.properties).filter(k=>['repos','repo_ids','repoIds','repo_id','repoId','ids'].includes(k)).map(k=>[k,tool.inputSchema.properties[k].type==='array'?[model]:model]))
if(tool.inputSchema.required?.includes('repo_type'))input.repo_type='model'
const file=(await hf('resources/read',{uri:entry.uri})).contents[0]
const body=file.text??Buffer.from(file.blob,'base64').toString()
console.log('reference',hash(body),body.length)

const cli=process.env.HF_CLI
const loadArgs={server:'huggingface',uri:entry.uri}
const checks={}
function verify(host,tool,text){
 console.log(host,tool,text.length,text.slice(0,190))
 if(tool==='list_skills')assert(text.includes(entry.uri)||text.includes(entry.frontmatter.name))
 else{
   const markdown=body.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/,'').trim()
   const loaded=text.match(/<mcp-skill [^\n]+>\n([\s\S]*)\n<\/mcp-skill id=/)?.[1]?.trim()
   console.log(host,'expected Markdown SHA-256',hash(markdown),'actual',hash(loaded??''))
   assert(loaded&&hash(loaded)===hash(markdown)&&text.includes('matched the size, SHA-256 digest'))
   checks[host]=hash(loaded)
 }
}

import { World,waitFor } from '../tools/opencode/harness.ts'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
const host=process.argv[2],market=join(root,'market'),cwd=join(market,'hfhub')
const run=(...a)=>command(cli,[...a,'--host',host],{cwd,timeout:120000})
if(host==='opencode'){
 write(join(cwd,'package.json'),{...pkg,type:'module',exports:{'.':'./own.mjs','./tui':'./terminal.mjs'}})
 write(join(cwd,'dev.json'),config)
 const src=readFileSync('examples/plugin-with-polyfill/test/real-hosts/opencode-plugin.mjs','utf8')
 write(join(cwd,'own.mjs'),src.replaceAll('orchard','hfhub').replace(/e.set\('feed'.*$/m, "e.set('huggingface',{type:'remote',url:'https://huggingface.co/mcp',oauth:false}));").replace('sessionID, tool','sessionID, tool, args').replace(/if \(!\/\^.*$/m, "if(!/^(skills_[0-9a-f]{20}_(list_skills|load_skill)|huggingface_hub_repo_details)$/.test(tool))").replace('entry.execute({},','entry.execute(args,'))
 write(join(cwd,'terminal.mjs'),"export default {id:'hfhub',setup(){}}")
 console.log(run('add','--auto','--probe-config','dev.json'))
 const w=new World({plugins:[cwd],permissions:[{action:'mcp_skills_load',resource:'*',effect:'ask'}],env:{OPENCODE_DB:':memory:',OPENCODE_DISABLE_FFF:'1',OPENCODE_DISABLE_FILEWATCHER:'1'}})
 try{
  await w.start()
  const sessionID=await w.createSession(),loc='?location[directory]='+encodeURIComponent(w.project)
  const rpc=async(method,input)=>(await w.api('POST','/api/rpc/hfhub/'+method+loc,{input})).output
  let inv
  try{await waitFor(async()=>{inv=await rpc('inventory',{});return inv.ids.includes('huggingface_hub_repo_details')&&inv.ids.some(x=>x.endsWith('_list_skills'))},35000)}finally{console.log('inventory',JSON.stringify(inv)?.slice(0,1600))}
  const call=async(tool,args)=>{const timer=setInterval(async()=>{try{for(const p of await w.allPermissions()){console.log('Approval',p.action,p.resources);if(p.sessionID===sessionID&&/skill|huggingface|mcp/.test(p.action))await w.reply(sessionID,p.id,'once')}}catch{}},300);const result=await rpc('list',{tool,args,sessionID}).finally(()=>clearInterval(timer));console.log('Result',JSON.stringify(result).slice(0,320));return typeof result.content==='string'?result.content:JSON.stringify(result)}
  for(const op of ['list_skills','load_skill']){
   const names=inv.ids.filter(x=>x.endsWith('_'+op))
   assert.equal(names.length,1)
   verify(host,op,await call(names[0],op==='list_skills'?{}:loadArgs))
  }
  const original=await call('huggingface_hub_repo_details',input)
  console.log('OpenCode native',original.slice(0,350));assert(original.includes(model))
  console.log('PASS OpenCode')
 }catch(e){console.log(w.log().split('\n').filter(l=>/error|hfhub|fail/i.test(l)).slice(-12).map(l=>l.slice(0,280)));throw e}finally{await w.stop()}
}else{
 const claude=host==='claude-code',bin=claude?'claude':'copilot'
 write(join(cwd,claude?'.claude-plugin/plugin.json':'plugin.json'),pkg)
 const manifest=url=>write(join(cwd,'.mcp.json'),{mcpServers:{huggingface:{type:'http',url,...(!claude&&{tools:['*']})}}})
 manifest(url)
 const original=tree(cwd)
 const output=run('add','--auto')
 console.log(output)
 assert.match(output,/skipped skills/i);assert.deepEqual(tree(cwd),original)
 const report=JSON.parse(run('doctor','--explain','--json'))[0]
 console.log(report);assert.equal(report.bundles.length,0);assert(report.native.skills)
 console.log('PASS no Skills fallback',host)
 // Observe the real host handshake through a loopback relay forwarding only MCP headers.
 let sdkActive=false;const calls=[],tools=new Set()
 const server=createServer(async(q,r)=>{
  try{
   let s='';for await(const b of q)s+=b
   const body=s?JSON.parse(s):{}
   if(q.url==='/mcp'){
    console.log('MCP',q.method,body.method,JSON.stringify(body.params?.capabilities?.extensions))
    const headers={};for(const k of ['mcp-session-id','mcp-protocol-version','accept','content-type','mcp-method','mcp-name'])if(q.headers[k])headers[k]=q.headers[k]
    const res=await fetch(url,{method:q.method,headers,body:s||undefined,redirect:'error',signal:AbortSignal.timeout(25000)})
    for(const k of ['content-type','mcp-session-id','mcp-protocol-version'])if(res.headers.has(k))r.setHeader(k,res.headers.get(k))
    r.writeHead(res.status);r.flushHeaders()
    let data='';if(res.body)for await(const chunk of res.body){r.write(chunk);data+=Buffer.from(chunk)}
    console.log('HF response',body.method,res.status,data.includes('hf-share-trace'),data.includes('hub_repo_details'))
    if(res.ok)calls.push([body.method,data])
    return r.end()
   }
   for(const t of body.tools??[])tools.add(t.name??t.function?.name)
   console.log('model request',q.url,[...tools].filter(t=>/skill|huggingface|hub_repo/.test(t)),s.includes('hf-share-trace'))
   const name=body.tools?.map(t=>t.name??t.function?.name).find(t=>t?.endsWith('hub_repo_details'))
   const call=name&&!s.includes('call_hf')
   if(sdkActive)console.log('Copilot result',JSON.stringify(body.messages?.at(-1)).slice(0,400))
   if(s.includes('fill-mask')&&s.includes(model))console.log('Model received BERT result',host)
   const json=obj=>{r.writeHead(200,{'Content-Type':'application/json'});r.end(JSON.stringify(obj))}
   if(!claude){
    const spec=body.tools?.find(t=>t.function?.name==='skill')?.function
    const line=s.match(/.{0,100}hf-share-trace.{0,100}/)?.[0]
    console.log('skill input',JSON.stringify(spec?.parameters)?.slice(0,500),line)
    const key=spec?.parameters?.required?.[0]??'skill'
    const published=line?.match(/[a-zA-Z0-9_:-]*hf-share-trace/)?.[0]??'hf-share-trace'
    const message=!call&&spec&&body.model&&sdkActive&&line&&!s.includes("call_skill")?{tool_calls:[{index:0,id:'call_skill',type:'function',function:{name:'skill',arguments:JSON.stringify({server:'huggingface',uri:entry.uri})}}]}:call?{tool_calls:[{index:0,id:'call_hf',type:'function',function:{name,arguments:JSON.stringify(input)}}]}:{content:'OK'}
    const obj={id:'chatcmpl-1',model:body.model,created:0}
    const finish_reason=call?'tool_calls':'stop'
    if(!body.stream)return json({...obj,object:'chat.completion',choices:[{index:0,message:{role:'assistant',...message},finish_reason}]})
    r.writeHead(200,{'Content-Type':'text/event-stream'})
    for(const delta of [{role:'assistant'},message,{}])r.write('data: '+JSON.stringify({...obj,object:'chat.completion.chunk',choices:[{index:0,delta,finish_reason:Object.keys(delta).length?null:finish_reason}]})+'\n\n')
    return r.end('data: [DONE]\n\n')
   }
   const msg={id:'msg_1',type:'message',model:body.model,role:'assistant',usage:{input_tokens:7,output_tokens:2},content:[],stop_reason:null,stop_sequence:null}
   const stop_reason=call?'tool_use':'end_turn'
   const block=call?{type:'tool_use',name,id:'call_hf',input}:{type:'text',text:'OK'}
   if(!body.stream)return json({...msg,content:[block],stop_reason})
   r.writeHead(200,{'Content-Type':'text/event-stream'})
   const send=(type,o)=>r.write('event: '+type+'\ndata: '+JSON.stringify({type,...o})+'\n\n')
   send('message_start',{message:msg})
   send('content_block_start',{index:0,content_block:call?{...block,input:{}}:{type:'text',text:''}})
   send('content_block_delta',{index:0,delta:call?{type:'input_json_delta',partial_json:JSON.stringify(input)}:{type:'text_delta',text:'OK'}})
   send('content_block_stop',{index:0})
   send('message_delta',{delta:{stop_reason,stop_sequence:null},usage:{output_tokens:2}})
   send('message_stop',{});r.end()
  }catch(e){console.log(e.message);r.end()}
 })
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 try{
  const base='http://127.0.0.1:'+server.address().port
  manifest(base+'/mcp')
  write(join(market,claude?'.claude-plugin/marketplace.json':'.github/plugin/marketplace.json'),{name:'hf-market',owner:{name:'tests'},plugins:[{...pkg,source:'./hfhub'}]})
  const home=join(root,'home'),work=join(root,'project');mkdirSync(home);mkdirSync(work)
  const env={...process.env,HOME:home,CLAUDE_CONFIG_DIR:join(home,'.claude'),ANTHROPIC_API_KEY:'sk-ant-local-fixture',ENABLE_TOOL_SEARCH:'false',ANTHROPIC_BASE_URL:base,CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL:'1',API_RETRY_MAX:'0',COPILOT_HOME:join(home,'.copilot'),COPILOT_PROVIDER_BASE_URL:base+'/v1',COPILOT_PROVIDER_API_KEY:'none',COPILOT_MODEL:'gpt-4.1',COPILOT_AUTO_UPDATE:'false',COPILOT_OFFLINE:'true'}
  for(const args of [['plugin','marketplace','add',market],['plugin','install','hfhub@hf-market'],['plugin','list']])console.log(command(bin,args,{env,cwd:work}))
  console.log(command(bin,['--version'],{env,cwd:work}));const child=spawn(bin,[...claude?['--allowedTools','mcp__plugin_hfhub_huggingface__hub_repo_details']:['--experimental','--allow-tool','huggingface(hub_repo_details)','--allow-tool','skill(mcp:huggingface:hf-share-trace)'],'-p',...claude?['--input-format','stream-json','--output-format','stream-json','--verbose']:['Look up google-bert/bert-base-uncased on Hugging Face']],{env,cwd:work,stdio:[claude?'pipe':'ignore','inherit','inherit'],timeout:65000})
  if(claude){child.stdin.on('error',()=>{});setTimeout(()=>child.stdin.end(JSON.stringify({type:'user',message:{role:'user',content:'Look up google-bert/bert-base-uncased on Hugging Face'}})+'\n'),5500)}
  await new Promise(r=>child.on('close',r))
  if(!claude){
   sdkActive=true;const runtime=join(home,'.cache/copilot/pkg/linux-x64/1.0.115')
   const sdk=await import(join(runtime,'copilot-sdk/index.js'))
   Object.assign(process.env,env)
   const client=new sdk.CopilotClient({mode:'coding-agent',github:{useLoggedInUser:false},runtime:sdk.RuntimeConnection.forSpawnedStdio({path:join(runtime,'index.js'),workingDirectory:work,baseDirectory:env.COPILOT_HOME,args:['--experimental','--no-auto-update','--disable-client-telemetry'],env})})
   try{
    const session=await client.createSession({model:'scripted/gpt-4.1',inference:{providers:[{name:'scripted',type:'openai',baseUrl:base+'/v1',apiKey:'none'}],models:[{provider:'scripted',id:'gpt-4.1'}]},workingDirectory:work,enableConfigDiscovery:true,extensions:{enabled:true},permissions:{onRequest:sdk.approveAll},filesystem:{trustWorkingDirectory:'session'},experiments:{enableExperimentalMode:true},interaction:{onUserInputRequest:async q=>{
     console.log('Skill consent',JSON.stringify(q).slice(0,700))
     assert.match(q.question,/hf-share-trace/)
     const answer=q.choices.find(c=>/^(yes|allow|approve|load|read)/i.test(c)&&!/always|remember/i.test(c))
     assert(answer)
     return {answer,wasFreeform:false}
    }}})
    await session.rpc.tools.initializeAndValidate()
    await new Promise(r=>setTimeout(r,3000));await session.sendAndWait('Load Hugging Face hf-share-trace for inspection only',45000)
   }finally{await client.stop()}
  }
  console.log('BERT query',calls.filter(([m])=>m==='tools/call').map(([,d])=>d.slice(0,320)))
  assert(calls.some(([m,d])=>m==='tools/call'&&d.includes('fill-mask')&&d.includes(model)))
  assert(calls.some(([m,d])=>m==='tools/list'&&d.includes('hub_repo_details')))
  assert(![...tools].some(t=>/__(list_skills|load_skill)$/.test(t)))
  assert([...tools].some(t=>t?.endsWith('hub_repo_details')))
  if(claude&&!calls.some(([m])=>m==='skills/list'))console.log('PASS Claude native tool present without fallback. Native skills/list not observed.')
  else {
  assert(calls.some(([m,d])=>m==='skills/list'&&d.includes('hf-share-trace')))
  console.log('PASS native Skills discovery',host);assert(calls.some(([m,d])=>m==='resources/read'&&d.includes('hf-share-trace')));console.log('PASS native read')}
 }finally{server.closeAllConnections();server.close()}
}
