import {withRpc} from '../examples/plugin-with-polyfill/test/real-hosts/rpc.mjs'
import {write,command,json,tree} from '../examples/plugin-with-polyfill/test/real-hosts/common.mjs'
import {Pi,PI_BIN} from '../polyfills/events/pi/test/pi-rpc.ts'
import {World,waitFor} from '../tools/opencode/harness.ts'
import {readFileSync} from 'node:fs'
import {mkdtempSync, mkdirSync,cpSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
const root=mkdtempSync(join(tmpdir(),'hf-test-')),url='https://huggingface.co/mcp'
const hash=s=>createHash('sha256').update(s).digest('hex')
const say=(...args)=>console.log('REC>',args.join(' '))
const page=name=>say('PAGE',name)
page('Hugging Face MCP')
say('POST',url)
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
function setup(host,dir){
 if(host==='codex'){
  write(join(dir,'.codex-plugin/plugin.json'),{...pkg,mcpServers:'./.mcp.json'})
  write(join(dir,'.mcp.json'),config)
 }else{
  write(join(dir,'package.json'),{...pkg,type:'module',pi:{extensions:['./register.mjs']}})
  write(join(dir,'register.mjs'),'export default pi=>{pi.registerMcpServer("huggingface",'+JSON.stringify({url,exposure:'direct'})+')}\n')
  write(join(dir,'dev.json'),config)
 }
}
const init=await hf('initialize',{protocolVersion:'2025-11-25',clientInfo:{name:'agentpolyfill-interop',version:'1'},capabilities:{extensions:{'io.modelcontextprotocol/skills':{}}}})
console.log(init.capabilities);say('Connected',init.serverInfo.name,init.serverInfo.version)
await hf('notifications/initialized',{})
const {skills}=await hf('skills/list',{})
const entry=skills.find(x=>x.uri.includes('local-models'))||skills[0]
for(const skill of skills)say('  +',skill.frontmatter.name)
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
const digest=hash(body.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/,'').trim())
say('resources/read',entry.uri)
say('SHA-256',digest)
function lookup(t){
 assert(t.includes(model)&&t.includes('fill-mask'))
 say('hub_repo_details',model)
 say('  '+t.split('\n').find(x=>x.includes('fill-mask')).replaceAll('*','').trim())
 say('PASS  Original Hugging Face tool')
}
const loadArgs={server:'huggingface',uri:entry.uri}
const checks={}
function verify(host,tool,text){
 console.log(host,tool,text.length,text.slice(0,190))
 if(tool==='list_skills'){assert(text.includes(entry.uri)||text.includes(entry.frontmatter.name));say('list_skills',entry.uri);say('load_skill',entry.frontmatter.name)}
 else{
   const markdown=body.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/,'').trim()
   const loaded=text.match(/<mcp-skill [^\n]+>\n([\s\S]*)\n<\/mcp-skill id=/)?.[1]?.trim()
   console.log(host,'expected Markdown SHA-256',hash(markdown),'actual',hash(loaded??''))
   assert(loaded&&hash(loaded)===hash(markdown)&&text.includes('matched the size, SHA-256 digest'))
   checks[host]=hash(loaded)
   say('  '+loaded.split('\n').find(x=>x.trim()).slice(0,70))
   const line=loaded.split('\n').find(x=>x.trim().length>45&&!x.startsWith('#'))
   if(line)for(const bit of line.slice(0,140).match(/.{1,68}(?:\s|$)/g)??[])say('  '+bit.trim())
   say('SHA-256',hash(loaded))
   say('PASS  Skill matches the server copy')
 }
}
const cwd=join(root,'author')
const market=join(process.env.RUNNER_TEMP,'hf-market')
const installed=join(market,pkg.name)
setup('codex',cwd)
setup('pi',cwd)

write(join(cwd,'register.mjs'),`import { readFileSync } from 'node:fs'
export default function register(pi) {
  const { mcpServers } = JSON.parse(readFileSync(new URL('./.mcp.json', import.meta.url), 'utf8'))
  pi.registerMcpServer('huggingface', { ...mcpServers.huggingface, exposure: 'direct' })
}
`)
 const src=readFileSync('examples/plugin-with-polyfill/test/real-hosts/opencode-plugin.mjs','utf8')
 write(join(cwd,'own.mjs'),src.replaceAll('orchard','hfhub').replace(/e.set\('feed'.*$/m, "e.set('huggingface',{type:'remote',url:'https://huggingface.co/mcp',oauth:false}));").replace('sessionID, tool','sessionID, tool, args').replace(/if \(!\/\^.*$/m, "if(!/^(skills_[0-9a-f]{20}_(list_skills|load_skill)|huggingface_hub_repo_details)$/.test(tool))").replace('entry.execute({},','entry.execute(args,'))
 write(join(cwd,'terminal.mjs'),"export default {id:'hfhub',setup(){}}")

 write(join(cwd,'package.json'),{...json(join(cwd,'package.json')),exports:{'.':'./own.mjs','./tui':'./terminal.mjs'}})
 page('Bundle once')
 say('$ cat dev.json')
 say(JSON.stringify(config))
 const flags=['--host','codex,pi,opencode','--probe-config','dev.json']
 say('$ npx agentpolyfill@0.2.2 add --auto \\')
 say('    '+flags.join(' '))
 const output=command('npx',['--yes','agentpolyfill@0.2.2','add','--auto',...flags],{cwd,timeout:150000})
 console.log(output)
 for(const host of ['codex','pi','opencode']){
 const report=JSON.parse(command(cli,['doctor','--json','--host',host],{cwd}))[0]
 const f=report.bundles.find(b=>b.form==='skills')
 assert(f&&f.discovery==='automatic'&&f.files==='ok')
 say('  +',host.padEnd(12),f.form.padEnd(10),f.discovery.padEnd(15),'files',f.files)
 }
cpSync(cwd,installed,{recursive:true})
rmSync(join(installed,'dev.json'))
const before=tree(installed)

const fingerprint=hash(JSON.stringify(before))
say('Plugin',fingerprint.slice(0,16))
async function test(host){
 page(host==='codex'?'Codex':'Pi')
 const home=join(root,host)
 mkdirSync(home)
 const env={...process.env,HOME:home,CODEX_HOME:join(home,'.codex'),PI_CODING_AGENT_DIR:join(home,'.pi/agent'),PI_SKIP_VERSION_CHECK:'1'}
 if(host==='codex'){
  write(join(env.CODEX_HOME,'config.toml'),'check_for_update_on_startup = false\nmodel_provider="offline"\n[model_providers.offline]\nname="Local"\nbase_url="http://127.0.0.1:1/v1"\nwire_api="responses"\nrequires_openai_auth=false\n')
  write(join(market,'.agents/plugins/marketplace.json'),{name:'hf-market',plugins:[{name:pkg.name,source:{source:'local',path:'./hfhub'},category:'Developer Tools',policy:{installation:'AVAILABLE'}}]})
  say('$ codex plugin add hfhub@hf-market')
  for(const args of [['marketplace','add',market],['add','hfhub@hf-market']])command('codex',['plugin',...args],{env,cwd:home})
  await withRpc({root:home,env,bin:'codex',problem:console.log,elicit(p){
   say('  Approval granted for this read');console.log('Codex approval',p.message?.slice(0,130))
   return {action:'accept',content:{decision:p.message?.includes('huggingface')?'load':'no'},_meta:null}
  }},['app-server'],async rpc=>{
    const {thread}=await rpc('thread/start',{cwd:home,ephemeral:true,approvalPolicy:'on-request',sandbox:'read-only'})
    const threadId=thread.id
    console.log((await rpc('mcpServerStatus/list',{threadId})).data.map(r=>[r.name,Object.keys(r.tools)]))
    for(const tool of ['list_skills','load_skill']){
     const r=await rpc('mcpServer/tool/call',{threadId,server:'hfhub-skills',tool,arguments:tool==='list_skills'?{}:loadArgs})
     verify(host,tool,r.content.map(x=>x.text).join('\n'))
     assert(!r.isError)
    }
    const native=await rpc('mcpServer/tool/call',{threadId,server:'huggingface',tool:'hub_repo_details',arguments:input})
    const output=JSON.stringify(native.content)
    lookup(native.content.map(x=>x.text).join('\n'));console.log('Codex native',output.slice(0,380))
    assert(!native.isError&&output.includes(model)&&output.includes('fill-mask'))
  })
 }else{
  say('$ pi install ./hfhub');command(process.execPath,[PI_BIN,'install',installed],{cwd:home,env})
  const rules=['list_skills','load_skill'].map((tool,i)=>({when:'^'+tool+'$',call:{name:'skills_hfhub_'+tool,args:i?loadArgs:{}}}))
  rules.push({when:'^lookup$',call:{name:'mcp__huggingface__hub_repo_details',args:input}})
  const pi=new Pi({agentDir:env.PI_CODING_AGENT_DIR,cwd:home,extensions:[],rules,env:{HOME:home},answer:q=>{
   console.log('Pi approval',q.method,q.title?.slice(0,100))
   if(q.method==='select'&&q.options?.includes('Load it')){say('  Approval granted for this read');return 'Load it'}
  }})
  try{
    await pi.ready()
    for(const rule of rules){
      const tool=rule.when.slice(1,-1)
      await pi.prompt(tool)
      const r=pi.toolResults(rule.call.name).at(-1)
      if(!r)throw Error(pi.stderr.slice(-900)||'no tool result')
      if(tool==='lookup'){lookup(r.text);console.log('Pi native',r.text.slice(0,380));assert(r.text.includes(model)&&r.text.includes('fill-mask'))}else verify(host,tool,r.text)
      assert(!r.isError)
    }
  }finally{await pi.stop()}
 }
 console.log('PASS',host,checks[host])
}

await test('codex')
await test('pi')
page('OpenCode')
say('opencode serve    plugin ./hfhub')
const host='opencode'
 const w=new World({plugins:[installed],permissions:[{action:'mcp_skills_load',resource:'*',effect:'ask'}],env:{OPENCODE_DB:':memory:',OPENCODE_DISABLE_FFF:'1',OPENCODE_DISABLE_FILEWATCHER:'1'}})
 try{
  await w.start()
  const sessionID=await w.createSession(),loc='?location[directory]='+encodeURIComponent(w.project)
  const rpc=async(method,input)=>(await w.api('POST','/api/rpc/hfhub/'+method+loc,{input})).output
  let inv
  try{await waitFor(async()=>{inv=await rpc('inventory',{});return inv.ids.includes('huggingface_hub_repo_details')&&inv.ids.some(x=>x.endsWith('_list_skills'))},35000)}finally{console.log('inventory',JSON.stringify(inv)?.slice(0,1600))}
  const call=async(tool,args)=>{const timer=setInterval(async()=>{try{for(const p of await w.allPermissions()){console.log('Approval',p.action,p.resources);if(p.sessionID===sessionID&&/skill|huggingface|mcp/.test(p.action)){await w.reply(sessionID,p.id,'once');say('  Approval granted for this read')}}}catch{}},300);const result=await rpc('list',{tool,args,sessionID}).finally(()=>clearInterval(timer));console.log('Result',JSON.stringify(result).slice(0,320));return typeof result.content==='string'?result.content:JSON.stringify(result)}
  for(const op of ['list_skills','load_skill']){
   const names=inv.ids.filter(x=>x.endsWith('_'+op))
   assert.equal(names.length,1)
   verify(host,op,await call(names[0],op==='list_skills'?{}:loadArgs))
  }
  const original=await call('huggingface_hub_repo_details',input)
  console.log('OpenCode native',original.slice(0,350));assert(original.includes(model))
  lookup(JSON.parse(original).output);console.log('PASS OpenCode')
 }catch(e){console.log(w.log().split('\n').filter(l=>/error|hfhub|fail/i.test(l)).slice(-12).map(l=>l.slice(0,280)));throw e}finally{await w.stop()}

assert.deepEqual(tree(installed),before)
page('Verification')
for(const h of ['codex','pi','opencode']){
 assert.equal(checks[h],digest)
 say('PASS  '+h.padEnd(12)+'  '+entry.frontmatter.name+'    +    hub_repo_details')
}
say('Skill SHA-256')
say(digest)
say('Unchanged plugin SHA-256')
say(fingerprint)
