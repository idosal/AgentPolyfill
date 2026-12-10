import { providerReceipt } from './sendblue-status.mjs';

// The reference identifies one result. Opening it requires the receiver's local conversation pairing.
export function resultReference(board, id, origin = 'https://mcp-apps.invalid') {
    return `${origin}/result/${board}/${id}`;
}

export function resultPreview(tool, result, textTools = []) {
    let summary = tool.title || tool.name;
    if (textTools.includes(tool.name) && !result.isError) {
        const block = result.content?.find(item => item.type === 'text' && typeof item.text === 'string' && item.text.trim() &&
            (!item.annotations?.audience || item.annotations.audience.includes('user')));
        // The one-line template subcaption may be truncated by Messages. Prefer
        // the first detail when the result opens with a Markdown document title.
        const excerpt = block?.text.slice(0, 1024).trim().replace(/^[^\n]+\r?\n[=-]{3,}[ \t]*\r?\n/u, '');
        const lines = excerpt?.split(/\r?\n/).map(line => line.trim()).filter(line => line && !/^[-=*_#\s]+$/.test(line));
        if (lines?.length) summary = lines.slice(0, 2).join(' · ');
    }
    const clean = summary.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/gu, ' ').trim();
    const characters = Array.from(clean);
    return characters.length > 120 ? characters.slice(0, 119).join('') + '…' : clean;
}

// Only standard user-visible result blocks can supply an inline thumbnail. The
// paired extension reads these bytes privately, independently of provider artwork.
const maxPreviewBytes = 1024 * 1024;
const signatures = new Map([
    ['image/png', Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])],
    ['image/jpeg', Buffer.from([255, 216, 255])],
]);

const enabledFor = (setting, name) => setting === true || (Array.isArray(setting) && setting.includes(name));
const userVisible = ({annotations}) => annotations?.audience === undefined ||
    (Array.isArray(annotations.audience) && annotations.audience.includes('user'));

export function mirrorEligible(app, setting = true) {
    return enabledFor(setting, app.tool.name) && !app.result.isError && !app.warnings.length &&
        (app.result.content ?? []).every(userVisible);
}

export function resultImage(tool, result, resultImages = true) {
    if (result.isError || !enabledFor(resultImages, tool.name)) return;
    for (const block of result.content ?? []) {
        if (block.type !== 'image' || !userVisible(block)) continue;
        const magic = signatures.get(block.mimeType);
        if (!magic || typeof block.data !== 'string' || block.data.length > 4 * Math.ceil(maxPreviewBytes / 3)) continue;
        const bytes = Buffer.from(block.data, 'base64');
        if (bytes.length <= maxPreviewBytes && bytes.subarray(0, magic.length).equals(magic) &&
            bytes.toString('base64') === block.data) return {mimeType: block.mimeType, data: block.data};
    }
}

function replyTarget({ teamId, bundleId, appStoreId, preview = {} }, chatId) {
    if (appStoreId !== undefined && (!Number.isSafeInteger(appStoreId) || appStoreId <= 0))
        throw Error('appStoreId must be a positive numeric App Store ID.');
    const toolNames = list => Array.isArray(list) && list.every(name => typeof name === 'string');
    if (preview.textTools !== undefined && !toolNames(preview.textTools)) throw Error('Expected tool names in preview.textTools.');
    if (preview.resultImages !== undefined && typeof preview.resultImages !== 'boolean' && !toolNames(preview.resultImages))
        throw Error('Expected true, false or tool names in preview.resultImages.');
    if (preview.appSnapshots !== undefined && typeof preview.appSnapshots !== 'boolean' && !toolNames(preview.appSnapshots))
        throw Error('Expected true, false or tool names in preview.appSnapshots.');
    if (preview.imageUrl !== undefined) {
        const image = new URL(preview.imageUrl);
        if (image.protocol !== 'https:' || image.username || image.password || image.hash)
            throw Error('Preview artwork requires a public HTTPS image URL.');
    }
    const target = /^iMessage;-;(\+[1-9][0-9]{6,14})$/.exec(chatId)?.[1];
    if (!target || !/^[A-Z0-9]{10}$/.test(teamId ?? '') ||
        typeof bundleId !== 'string' || bundleId.length > 255 || !/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(bundleId)) {
        throw Error('Native replies require a phone-number iMessage DM and signed extension identity.');
    }
    return target;
}

async function receiptFrom(response) {
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body ?? []) {
        length += chunk.length;
        if (length > 65536) return;
        chunks.push(chunk);
    }
    try { return providerReceipt(JSON.parse(Buffer.concat(chunks).toString())); } catch { return; }
}

async function submit(request, endpoint, headers, id, body, withReceipt = false) {
    const response = await request(endpoint, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
        headers: { ...headers, 'Content-Type': 'application/json', 'Idempotency-Key': id },
        body: JSON.stringify(body),
    });
    if (withReceipt) {
        const receipt = await receiptFrom(response);
        if (response.ok || receipt?.status === 'declined' || receipt?.status === 'failed') return receipt;
    } else await response.body?.cancel();
    if (!response.ok) throw Error('Native reply submission failed.');
}

export function bubbleSender(config, chatId, { env = process.env, request = fetch } = {}) {
    if (!config) return undefined;
    const target = replyTarget(config, chatId);
    const { channelId, teamId, bundleId, preview = {} } = config;
    const key = env.BLOOIO_API_KEY;
    if (!key || !/^[A-Za-z0-9_-]{1,128}$/.test(channelId ?? ''))
        throw Error('Blooio native replies require a channel ID and API key.');
    const endpoint = `https://api.blooio.com/v4/channels/${channelId}/messages`;
    return ({ url, label, id, subcaption }) => submit(request, endpoint, { Authorization: 'Bearer ' + key }, id, {
        to: target,
        imessage_app: { team_id: teamId, bundle_id: bundleId, url, caption: label, app_name: 'MCP Apps',
            ...(config.appStoreId && {app_store_id:config.appStoreId}),
            ...(subcaption && { subcaption }), ...(preview.imageUrl && { image_url: preview.imageUrl }) },
    });
}

export function sendblueSender(config, chatId, { env = process.env, request = fetch } = {}) {
    const target = replyTarget(config, chatId);
    const { fromNumber, teamId, bundleId, preview = {} } = config;
    if (!/^\+[1-9][0-9]{6,14}$/.test(fromNumber ?? '') || !env.SENDBLUE_API_KEY_ID || !env.SENDBLUE_API_SECRET_KEY)
        throw Error('Sendblue native replies require the sending V2 line and both API credentials.');
    if (preview.imageUrl?.length > 2048) throw Error('Preview image URL exceeds the Sendblue limit.');
    const headers = { 'sb-api-key-id': env.SENDBLUE_API_KEY_ID, 'sb-api-secret-key': env.SENDBLUE_API_SECRET_KEY };
    const send = ({ url, label, id, subcaption, statusCallback }) => {
        // The extension can read the full saved caption from its paired service.
        let caption = label;
        if (caption.length > 1024) caption = caption.slice(0, 1023).replace(/[\uD800-\uDBFF]$/u, '') + '…';
        return submit(request, 'https://api.sendblue.com/api/send-message', headers, id, {
            number: target, from_number: fromNumber,
            ...(statusCallback && {status_callback:statusCallback}),
            app_card: { appName: 'MCP Apps', teamId, extensionBundleId: bundleId, url, interactive: !url.startsWith('data:?ver=1&mcp='),
                ...(config.appStoreId && {appStoreId:config.appStoreId}),
                layout: { caption, summary: caption, ...(subcaption && { subcaption }),
                    ...(preview.imageUrl && { imageUrl: preview.imageUrl }) } },
        }, true);
    };
    send.lookup = async handle => {
        const url = new URL('https://api.sendblue.com/api/status');
        url.searchParams.set('handle',handle);
        const response = await request(url, {headers, redirect:'error',signal:AbortSignal.timeout(3500)});
        if (response.ok) return receiptFrom(response);
        await response.body?.cancel();
    };
    return send;
}
