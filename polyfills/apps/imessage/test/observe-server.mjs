// Test-only preload for the unchanged example CLI. Restrict its listener to this
// Mac's loopback and record method names, never the original arguments or result.
import {Server} from 'node:http';
import {appendFileSync, writeFileSync} from 'node:fs';
const listen = Server.prototype.listen, emit = Server.prototype.emit;
Server.prototype.listen = function(port, ...args) {
    if (typeof port !== 'number') throw Error('Expected the published HTTP example');
    this.once('listening', () => writeFileSync(process.env.DIRECT_PORT_FILE, String(this.address().port), {mode:0o600}));
    return listen.call(this, port, '127.0.0.1', ...args);
};
Server.prototype.emit = function(event, ...args) {
    if (event === 'request') {
        const [req,res] = args;
        const chunks = [];
        req.on('data', chunk => chunks.push(chunk));
        res.on('finish', () => {
            const rpc = JSON.parse(Buffer.concat(chunks).toString() || '{}');
            appendFileSync(process.env.DIRECT_TRACE, JSON.stringify({client:req.headers['user-agent'] === 'MCPAppsDirectReceiver/1' ? 'receiver' : 'sender',
                method:rpc.method ?? req.method, status:res.statusCode}) + '\n', {mode:0o600});
        });
    }
    return emit.call(this,event,...args);
};
