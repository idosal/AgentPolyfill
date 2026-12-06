import {createCipheriv,createHash,randomBytes} from 'node:crypto';
import {deflateRawSync} from 'node:zlib';
import {resourceUri} from '../pi/native.mjs';

export const envelopeMIME = 'application/vnd.agentpolyfill.direct-v1';

// An agent adapter can call these functions with the result of its existing
// invocation. Neither function connects to a server or runs a tool.
export function trustedEndpoint(endpoint) {
    const url = new URL(endpoint);
    const simulator = url.protocol === 'http:' && url.hostname === '127.0.0.1';
    if ((!simulator && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash)
        throw Error('Expected a trusted HTTPS endpoint or the simulator loopback endpoint without inline credentials');
    return url.href;
}

export function captureInvocation(app,endpoint) {
    const source = trustedEndpoint(endpoint);
    if (app.domain || app.warnings.length || Object.keys(app.csp).length || app.prefersBorder !== undefined)
        throw Error('Only the default resource policy is supported for direct delivery');
    const uri = resourceUri(app.tool);
    if (!uri?.startsWith('ui://') || typeof app.html !== 'string' || !app.html.length)
        throw Error('Expected a captured MCP Apps invocation');
    return {v:1,source,uri,digest:createHash('sha256').update(app.html).digest('hex'),
        tool:app.tool,args:app.args,result:app.result};
}

export function sealInvocation(original,key) {
    const bytes = Buffer.from(JSON.stringify(original));
    if (bytes.length > 65536) throw Error('Result exceeds expanded limit');
    const length = Buffer.alloc(4);
    length.writeUInt32BE(bytes.length);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm',key,iv);
    cipher.setAAD(Buffer.from(envelopeMIME));
    const ciphertext = Buffer.concat([cipher.update(length),cipher.update(deflateRawSync(bytes)),cipher.final()]);
    const url = 'data:' + envelopeMIME + ';base64,' + Buffer.concat([iv,ciphertext,cipher.getAuthTag()]).toString('base64');
    if (url.length > 5000) throw Error('Original result exceeds the Apple message limit');
    return url;
}
