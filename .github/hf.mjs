import {withRpc} from '../examples/plugin-with-polyfill/test/real-hosts/rpc.mjs'
import {write,command,json,tree} from '../examples/plugin-with-polyfill/test/real-hosts/common.mjs'
import {Pi,PI_BIN} from '../polyfills/events/pi/test/pi-rpc.ts'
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
const flags=host=>host==='pi'?['--probe-config','dev.json']:[]
for(const host of ['codex','pi']){
 const cwd=join(root,host+'-baseline')
 setup(host,cwd)
 try{console.log(command('npx',['--yes','agentpolyfill@0.2.1','add','--auto',...flags(host)],{cwd}))}catch(e){console.log(e.message.slice(-500))}
 console.log('baseline',host,command('npx',['--yes','agentpolyfill@0.2.1','doctor','--json','--host',host],{cwd}).slice(0,500))
}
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

const cli=resolve('examples/plugin-with-polyfill/add-polyfill.cjs')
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
async function test(host){
 const home=join(root,host),cwd=join(home,'source'), market=join(home,'market'),installed=join(market,pkg.name)
 setup(host,cwd)
 const env={...process.env,HOME:home,CODEX_HOME:join(home,'.codex'),PI_CODING_AGENT_DIR:join(home,'.pi/agent'),PI_SKIP_VERSION_CHECK:'1'}
 const run=(...args)=>command(process.execPath,[cli,...args],{cwd,timeout:150000})
 const original=tree(cwd)
 console.log(run('add','--auto',...flags(host)))
 console.log(run('update','--auto','--check',...flags(host)))
 const report=JSON.parse(run('doctor','--json','--host',host))[0]
 console.log(report.bundles.map(b=>[b.form,b.discovery,b.files]))
 assert(report.bundles.some(b=>b.form==='skills'&&b.discovery==='automatic'&&b.files==='ok'))
 cpSync(cwd,installed,{recursive:true})
 rmSync(join(installed,'dev.json'),{force:true})
 console.log(run('remove','all','--host',host))
 assert.deepEqual(tree(cwd),original)
 if(host==='codex'){
  write(join(env.CODEX_HOME,'config.toml'),'check_for_update_on_startup = false\nmodel_provider="offline"\n[model_providers.offline]\nname="Local"\nbase_url="http://127.0.0.1:1/v1"\nwire_api="responses"\nrequires_openai_auth=false\n')
  write(join(market,'.agents/plugins/marketplace.json'),{name:'hf-market',plugins:[{name:pkg.name,source:{source:'local',path:'./hfhub'},category:'Developer Tools',policy:{installation:'AVAILABLE'}}]})
  for(const args of [['marketplace','add',market],['add','hfhub@hf-market']])command('codex',['plugin',...args],{env,cwd:home})
  await withRpc({root:home,env,bin:'codex',problem:console.log,elicit(p){
   console.log('Codex approval',p.message?.slice(0,130))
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
    console.log('Codex native',output.slice(0,380))
    assert(!native.isError&&output.includes(model))
  })
 }else{
  command(process.execPath,[PI_BIN,'install',installed],{cwd:home,env})
  const rules=['list_skills','load_skill'].map((tool,i)=>({when:'^'+tool+'$',call:{name:'skills_hfhub_'+tool,args:i?loadArgs:{}}}))
  rules.push({when:'^lookup Pi({agentDir:env.PI_CODING_AGENT_DIR,cwd:home,extensions:[],rules,env:{HOME:home},answer:q=>{
   console.log('Pi approval',q.method,q.title?.slice(0,100))
   if(q.method==='select'&&q.options?.includes('Load it'))return 'Load it'
  }})
  try{
    await pi.ready()
    for(const rule of rules){
      const tool=rule.when.slice(1,-1)
      await pi.prompt(tool)
      const r=pi.toolResults(rule.call.name).at(-1)
      if(!r)throw Error(pi.stderr.slice(-900)||'no tool result')
      if(tool==='lookup'){console.log('Pi native',r.text.slice(0,380));assert(r.text.includes(model))}else verify(host,tool,r.text)
      assert(!r.isError)
    }
  }finally{await pi.stop()}
 }
 console.log('PASS',host,checks[host])
}
for(const host of ['codex','pi'])try{await test(host)}catch(e){console.log(host,e.stack.slice(0,1100));process.exitCode=1}
assert(checks.codex&&checks.codex===checks.pi)
,call:{name:'mcp__huggingface__hub_repo_details',args:input}})
  const pi=new Pi({agentDir:env.PI_CODING_AGENT_DIR,cwd:home,extensions:[],rules,env:{HOME:home},answer:q=>{
   console.log('Pi approval',q.method,q.title)
   if(q.method==='select'&&q.options?.includes('Load it'))return 'Load it'
  }})
  try{
    await pi.ready()
    for(const rule of rules){
      const tool=rule.when.slice(1,-1)
      await pi.prompt(tool)
      const r=pi.toolResults(rule.call.name).at(-1)
      if(!r)throw Error(pi.stderr.slice(-900)||'no tool result')
      verify(host,tool,r.text)
      assert(!r.isError)
    }
  }finally{await pi.stop()}
 }
 console.log('PASS',host,checks[host])
}
for(const host of ['codex','pi'])try{await test(host)}catch(e){console.log(host,e.stack.slice(0,1100));process.exitCode=1}
assert(checks.codex&&checks.codex===checks.pi)
