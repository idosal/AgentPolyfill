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
const cli=process.env.HF_CLI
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
 write(join(cwd,'own.mjs'),`export default {id:'hfhub',async setup(ctx){const server=await ctx.mcp.transform(e=>e.set('huggingface',{type:'remote',url:'https://huggingface.co/mcp',oauth:false}));return ()=>server.dispose()}}`)
 write(join(cwd,'terminal.mjs'),"export default {id:'hfhub',setup(){}}")

 write(join(cwd,'package.json'),{...json(join(cwd,'package.json')),exports:{'.':'./own.mjs','./tui':'./terminal.mjs'}})
cpSync(cwd,installed,{recursive:true})
