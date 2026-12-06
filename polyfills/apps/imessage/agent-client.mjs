import http from 'node:http';
export function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value !== null && typeof value === 'object') {
        return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
    }
    return value;
}

export function agentRequest(socket, path, data, timeout = 125000) {
    return new Promise((resolve, reject) => {
        const req = http.request(
            { socketPath: socket, path, method: 'POST', headers: { 'Content-Type': 'application/json' } },
            (res) => {
                let body = '';
                res.setEncoding('utf8');
                res.on('data', (part) => {
                    body += part;
                });
                res.on('error', reject);
                res.on('end', () => {
                    try {
                        if (res.statusCode !== 200) throw Error('Agent service declined the request.');
                        resolve(JSON.parse(body));
                    } catch (e) {
                        reject(e);
                    }
                });
            },
        );
        req.setTimeout(timeout, () => req.destroy(Error('Agent service timed out.')));
        req.on('error', reject);
        req.end(JSON.stringify(data));
    });
}
