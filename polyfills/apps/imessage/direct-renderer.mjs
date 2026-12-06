import {createHash} from 'node:crypto';
import {deflateRawSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {writeFile} from 'node:fs/promises';
import {snapshotDocuments} from './serve-view.mjs';
const sha = value => createHash('sha256').update(value).digest('hex');
// Generate immutable WebKit assets from the same sandbox, CSP builder and host
// bundle as the shipping renderer. Substitute only trusted local paths at runtime.
const sample=snapshotDocuments({html:'PINNED_TEMPLATE',tool:{name:'template',inputSchema:{type:'object'}},args:{},result:{},csp:{}},'direct');
const entry=(method,url)=>sample.documents.get(method+' '+url);
const host=entry('GET','https://host.invalid/app'),proxy=entry('GET','https://proxy.invalid/proxy'),view=entry('GET','https://app.invalid/view');
const template = {shell:String(host.body),js:String(entry('GET','https://host.invalid/host.js').body),proxy:String(proxy.body).replace(sha('PINNED_TEMPLATE'),'__HTML_DIGEST__'),
    headers:{host:host.headers,proxy:proxy.headers,view:view.headers}};
const bytes = Buffer.from(JSON.stringify(template));
const size = Buffer.alloc(4);
size.writeUInt32BE(bytes.length);
await writeFile(fileURLToPath(new URL('./ios/MessagesAssets.xcassets/DirectRenderer.dataset/renderer.bin',import.meta.url)),
    Buffer.concat([size,deflateRawSync(bytes)]));
