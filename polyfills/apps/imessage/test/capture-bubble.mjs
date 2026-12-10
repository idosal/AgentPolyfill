// Provider delivery is always intercepted. The optional Arcade scenario calls its public MCP endpoint.
import assert from 'node:assert/strict';
import { appendFile } from 'node:fs/promises';
const original = globalThis.fetch;
globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (process.env.MCP_DIRECT_TEST_PORT && url.href === 'https://93.184.216.34/mcp') {
        const port = Number(process.env.MCP_DIRECT_TEST_PORT);
        assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
        return original('http://127.0.0.1:'+port+'/mcp',init);
    }
    if (url.hostname === '127.0.0.1') return original(input, init);
    if (process.env.MCP_ARCADE_TRACE && url.href === 'https://mcp-apps-arcade.idosalomon.workers.dev/mcp') {
        if (init.method === 'POST') {
            const {method, params} = JSON.parse(init.body);
            if (method === 'tools/call') {
                assert.deepEqual(params.arguments, {gameId: 'msdos_DOOM_1993'});
                assert.equal(params.name, 'get_game_by_id');
            }
            if (['initialize', 'resources/read', 'tools/call'].includes(method)) {
                await appendFile(process.env.MCP_ARCADE_TRACE, JSON.stringify({pid:process.pid, method, name:params?.name}) + '\n', {mode:0o600});
            }
        }
        return original(input, {...init, redirect:'error'});
    }
    assert.equal(init.method, 'POST');
    const body = JSON.parse(init.body);
    if (url.href === 'https://api.sendblue.com/api/send-message') {
        assert.equal(init.headers['sb-api-key-id'], 'fixture-id');
        assert.equal(init.headers['sb-api-secret-key'], 'fixture-secret');
        assert.equal(body.number, '+18885551212');
        assert.equal(body.from_number, '+12025550102');
        assert.equal(body.app_card.interactive, !body.app_card.url.startsWith('data:?ver=1&mcp='));
        const state=body.app_card.url;
        // The legacy gateway simulator fixture uses a local HTTP origin for device enrollment.
        const fixtureOrigin = new URL(state);
        const localGateway = fixtureOrigin.origin.startsWith('http://127.0.0.1:') && fixtureOrigin.pathname.startsWith('/result/');
        assert.ok(localGateway || (state.startsWith('https://') && state.length<=2048) || (state.startsWith('data:?ver=') && state.length<=5000));
    } else {
        assert.equal(url.href, 'https://api.blooio.com/v4/channels/ch_fixture/messages');
        assert.equal(init.headers.Authorization, 'Bearer fixture-only');
        assert.equal(body.to, '+18885551212');
    }
    const reference = (body.imessage_app ?? body.app_card).url;
    assert.equal(init.headers['Idempotency-Key'], (new URL(reference).searchParams.get('mcp') ?? new URL(reference).pathname).split('/').pop());
    await appendFile(process.env.MCP_BUBBLE_CAPTURE, JSON.stringify(body) + '\n', { mode: 0o600 });
    const lostAck = process.env.MCP_TEST_LOST_ACK_CAPTION;
    if (lostAck && (body.imessage_app ?? body.app_card.layout).caption === lostAck)
        await new Promise(() => {}); // The crash test kills the broker after observing the request.
    return Response.json({ status: 'queued', message_handle:'qa_'+init.headers['Idempotency-Key'] }, { status: 202 });
};
