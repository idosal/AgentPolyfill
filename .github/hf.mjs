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
let id=0
async function hf(method,params){
 const res=await fetch(url,{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:++id,method,params}),signal:AbortSignal.timeout(25000)})
 const data=await res.text()
 console.log(method,res.status,data.slice(0,270))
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
const {skills}=await hf('skills/list',{})
const entry=skills.find(x=>x.uri.includes('local-models'))||skills[0]
console.log('picked',entry.uri,skills.length)
const file=(await hf('resources/read',{uri:entry.uri})).contents[0]
const body=file.text??Buffer.from(file.blob,'base64').toString()
console.log('reference',hash(body),body.length)
