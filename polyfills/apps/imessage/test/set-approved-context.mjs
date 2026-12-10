// Exercise the trusted host side of an approved update in the synthetic agent tests.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

export async function setApprovedContext(marker) {
    const pair = new URL(process.env.MCP_TEST_PAIR_URL);
    assert.equal(pair.hostname, '127.0.0.1');
    const headers = {Authorization: 'Bearer ' + pair.hash.slice(1)};
    const {items} = await (await fetch(new URL('/inbox', pair), {headers})).json();
    const {url} = await (await fetch(new URL('/v/' + items[0].id + '/open', pair), {headers})).json();
    const launch = new URL(url);
    const response = await fetch(new URL('./context', launch), {
        method:'POST',
        headers: {Origin:launch.origin, Authorization:'Bearer ' + launch.hash.slice(1), 'Content-Type':'application/json'},
        body:JSON.stringify({params:{content:[{type:'text', text:marker}]}}),
    });
    assert.equal(response.status, 200);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
    await setApprovedContext(process.argv[2]);
