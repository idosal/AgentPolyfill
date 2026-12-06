import assert from 'node:assert/strict';
import test from 'node:test';
import { mirrorEligible, bubbleSender, sendblueSender, resultImage, resultPreview, resultReference } from '../bubble-reply.mjs';

const config = {
    channelId: 'ch_demo',
    teamId: 'ABCDE12345',
    bundleId: 'org.agentpolyfill.MCPApps.MessagesExtension',
};
const chat = 'iMessage;-;+12025550193';
const env = { BLOOIO_API_KEY: 'test-secret' };
const url = resultReference('a'.repeat(32), 'b'.repeat(32));

test('app snapshots default on for eligible results and respect explicit restrictions', () => {
    const app = {tool:{name:'get-budget-data'}, result:{content:[{type:'text',text:'budget'}]}, warnings:[], csp:{}};
    assert.ok(mirrorEligible(app, [app.tool.name]));
    assert.ok(mirrorEligible(app, true));
    assert.ok(mirrorEligible({...app,csp:{resourceDomains:['https://example.org']}}));
    for (const setting of [false, [], ['other']]) assert.equal(mirrorEligible(app, setting), false);
    for (const change of [{warnings:['review required']},
        {result:{isError:true}}, {result:{content:[{type:'text', annotations:{audience:['assistant']}}]}}]) {
        assert.equal(mirrorEligible({...app,...change}, true), false);
    }
});

test('native reply contains an opaque reference and targets the pinned iMessage DM', async () => {
    const requests = [];
    const request = async (endpoint, init) => {
        requests.push([endpoint, init]);
        return new Response('{}', { status: 202 });
    };
    const send = bubbleSender(config, chat, { env, request });
    await send({ url, label: 'Get Budget Data · 1', id: 'original-id' });
    assert.equal(requests.length, 1);
    const [endpoint, init] = requests[0];
    assert.equal(endpoint, 'https://api.blooio.com/v4/channels/ch_demo/messages');
    assert.equal(init.headers['Idempotency-Key'], 'original-id');
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers.Authorization, 'Bearer test-secret');
    assert.deepEqual(JSON.parse(init.body), {
        to: '+12025550193',
        imessage_app: {
            team_id: config.teamId,
            bundle_id: config.bundleId,
            url,
            caption: 'Get Budget Data · 1',
            app_name: 'MCP Apps',
        },
    });
    assert.equal(new URL(url).hash, '');
    assert.throws(() => bubbleSender(config, 'iMessage;+;group', { env }));
    assert.throws(() => bubbleSender(config, chat, { env: {} }));
    assert.throws(() => bubbleSender({ ...config, channelId: '../other' }, chat, { env }));
});

test('an ambiguous submission is attempted once', async () => {
    let attempts = 0;
    const send = bubbleSender(config, chat, {
        env,
        request: async () => {
            attempts++;
            throw Error('Connection closed.');
        },
    });
    await assert.rejects(send({ url, label: 'Budget', id: 'original-id' }));
    assert.equal(attempts, 1);
});

test('public excerpts are per-tool, audience-aware, and bounded', () => {
    const tool = { name: 'budget', title: 'Budget Allocator' };
    const result = {
        content: [
            { type: 'text', text: 'private notes', annotations: { audience: ['assistant'] } },
            { type: 'text', text: 'Budget\n======\n\nDefault budget $100,000\nBalance $42\nMore' },
        ],
        structuredContent: { balance: 'hidden' }, _meta: { preview: 'hidden' },
    };
    assert.equal(resultPreview(tool, result), 'Budget Allocator');
    assert.equal(resultPreview(tool, result, ['budget']), 'Default budget $100,000 · Balance $42');
    assert.equal(resultPreview(tool, { ...result, isError: true }, ['budget']), 'Budget Allocator');
    assert.equal(resultPreview(tool, { ...result, content: result.content.slice(0, 1) }, ['budget']), 'Budget Allocator');
    const long = resultPreview(tool, { content: [{ type: 'text', text: 'A\u202e' + '🌍'.repeat(130) }] }, ['budget']);
    assert.equal(Array.from(long).length, 120);
    assert.ok(long.startsWith('A 🌍') && long.endsWith('…'));
});

test('provider receives the configured artwork and the result subcaption', async () => {
    const imageUrl = 'https://art.example/budget.png';
    let card;
    const send = bubbleSender({ ...config, appStoreId:123456, preview: { imageUrl } }, chat, { env, request: async (_, init) => {
        card = JSON.parse(init.body).imessage_app;
        return new Response(null, { status: 202 });
    } });
    await send({ id: 'original-id', url, label: 'Here is your budget', subcaption: 'Default budget $100,000' });
    assert.equal(card.app_store_id,123456);
    assert.equal(card.image_url, imageUrl);
    assert.equal(card.subcaption, 'Default budget $100,000');
    assert.equal(card.caption, 'Here is your budget');
    assert.equal(card.url, url);
    for (const imageUrl of ['http://art.example/image', 'file:///image', 'https://user:pass@art.example/i', url+'#secret']) {
        assert.throws(() => bubbleSender({ ...config, preview: { imageUrl } }, chat, { env }));
    }
});

test('Sendblue submits one interactive card from the pinned line with the original reference and public artwork', async () => {
    const setting = { appStoreId:123456, fromNumber: '+12025550104', teamId: config.teamId, bundleId: config.bundleId,
        preview: { imageUrl: 'https://art.example/budget.png' } };
    const keys = { SENDBLUE_API_KEY_ID: 'fixture-id', SENDBLUE_API_SECRET_KEY: 'fixture-secret' };
    const requests = [];
    const send = sendblueSender(setting, chat, { env: keys, request: async (endpoint, init) => {
        requests.push({ endpoint, init });
        return new Response(null, { status: 202 });
    } });
    await send({ id: 'saved-id', url, label: 'Your budget', subcaption: 'Default budget $100,000' });
    assert.equal(requests.length, 1);
    const { endpoint, init } = requests[0];
    assert.equal(endpoint, 'https://api.sendblue.com/api/send-message');
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers['Idempotency-Key'], 'saved-id');
    assert.equal(init.headers['sb-api-key-id'], keys.SENDBLUE_API_KEY_ID);
    assert.equal(init.headers['sb-api-secret-key'], keys.SENDBLUE_API_SECRET_KEY);
    assert.deepEqual(JSON.parse(init.body), { number: '+12025550193', from_number: setting.fromNumber,
        app_card: { appName: 'MCP Apps', extensionBundleId: setting.bundleId, teamId: setting.teamId, appStoreId:123456,
            url, interactive: true, layout: { caption: 'Your budget', summary: 'Your budget',
                subcaption: 'Default budget $100,000', imageUrl: setting.preview.imageUrl } } });
    for (const [cfg, dm, credentials] of [[setting, 'iMessage;+;group', keys], [setting, chat, {}], [{...setting, appStoreId:0}, chat, keys],
        [{...setting, fromNumber: 'auto'}, chat, keys], [{...setting, preview: {imageUrl:'file:///pic'}}, chat, keys]])
        assert.throws(() => sendblueSender(cfg, dm, {env: credentials}));
    await send({ id: 'long', url, label: 'a'.repeat(1022) + '🌍'.repeat(3) });
    const { caption } = JSON.parse(requests[1].init.body).app_card.layout;
    assert.ok(caption.length <= 1024 && caption.isWellFormed() && caption.endsWith('…'));
});


test('eligible result images appear by default and respect audience and explicit restrictions', () => {
    const tool = {name: 'generate_qr'};
    const enabled = [tool.name];
    const png = {type:'image', mimeType:'image/png',
        data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg=='};
    const saved = {mimeType:png.mimeType, data:png.data};
    const jpeg = {type:'image', mimeType:'image/jpeg',
        data:'/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AP7//2Q=='};
    const oversized = Buffer.alloc(1024 * 1024 + 1);
    Buffer.from(png.data, 'base64').copy(oversized);
    const hidden = {...png, annotations:{audience:['assistant']}};
    const publicBlock = {...png, annotations:{audience:['user']}};
    const result = {content:[hidden, publicBlock], structuredContent:{image:png}, _meta:{preview:png}};

    assert.deepEqual(resultImage(tool, result, enabled), saved);
    assert.deepEqual(resultImage(tool, {content:[png]}, enabled), saved);
    assert.deepEqual(resultImage(tool, {content:[jpeg]}, enabled), {mimeType:jpeg.mimeType, data:jpeg.data});
    assert.deepEqual(resultImage(tool, result), saved);
    assert.equal(resultImage(tool, result, false), undefined);
    assert.equal(resultImage(tool, result, ['different_tool']), undefined);
    assert.deepEqual(resultImage(tool, result, true), saved);
    assert.equal(resultImage(tool, {...result, isError:true}, enabled), undefined);
    assert.equal(resultImage(tool, {...result, content:[hidden]}, enabled), undefined);
    assert.equal(resultImage(tool, {...result, content:[]}, enabled), undefined);
    for (const block of [
        {...png, type:'resource_link'}, {...png, mimeType:'image/svg+xml'}, {...png, mimeType:'image/jpeg'},
        {...png, data:png.data+'!'}, {...png, data:'AAAA'}, {...png, annotations:{audience:[]}},
        {...png, annotations:{audience:'user'}},
        {...png, data:oversized.toString('base64')},
    ]) {
        assert.equal(resultImage(tool, {content:[block]}, enabled), undefined);
        assert.deepEqual(resultImage(tool, {content:[block, png]}, enabled), saved);
    }
    assert.throws(() => sendblueSender({ fromNumber:'+12025550104', teamId:config.teamId,
        bundleId:config.bundleId, preview:{resultImages:'all'} }, chat, {env:{}}), /resultImages/);
});
