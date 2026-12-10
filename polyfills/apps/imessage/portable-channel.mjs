import { createHash, randomBytes } from 'node:crypto';
import { checkAdmission, openChannel } from './channel-client.mjs';

const secret = () => randomBytes(32).toString('base64url');
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const hostNames = ['codex', 't3-codex', 'pi', 'opencode', 'copilot', 'antigravity', 'cursor', 'grok-bot'];
export const eventName = 'imessage.received';
const lifetime = 15 * 60_000;

// Only the private Unix-socket front end supplies host scope. The two random keys issued at
// pairing have distinct roles: the session can act, while a watcher can only see opaque IDs.
export async function portableChannel(config, { chatId, invoke, reply, replyStatus, context, inbox, canonical, enrollment, connectChannel = openChannel }) {
    if (!hostNames.includes(config.host) || !config.channel?.command) throw Error('Invalid portable channel configuration.');
    const saved = inbox.restore();
    let owner = saved?.owner, seq = saved?.seq ?? 0;
    let code = owner ? undefined : secret();
    const entries = new Map((saved?.pending ?? []).map(item => [item.id, {...item, operations:new Set()}]));
    function expire() {
        const now = Date.now();
        for (const [id, item] of entries) if (item.time + lifetime <= now) entries.delete(id);
    }
    const source = await connectChannel(config.channel, ({ params: { content, meta } }) => {
        if (!owner || meta.chat_id !== chatId || !meta.user || !meta.message_id || meta.message_id.length > 512) return;
        expire();
        if (Buffer.byteLength(content) > 64 * 1024) return;
        const item = {id:secret(), seq:seq + 1, time:Date.now(), content, guid:meta.message_id};
        if (!inbox.admit(digest([chatId, meta.message_id]), item, lifetime)) return;
        seq = item.seq;
        if (entries.size === 64) entries.delete(entries.keys().next().value);
        entries.set(item.id, {...item, operations:new Set()});
    });
    let connected = true;
    source.onclose = () => { connected = false; };
    function current(input) {
        if (!owner || input.grant !== owner.grant || input.scope !== owner.scope || input.host !== config.host)
            throw Error('This host session does not own the conversation.');
        return owner;
    }
    async function permitted(input, message, dispatch) {
        const access = await checkAdmission(source, chatId);
        current(input);
        expire();
        if (access.isError || !connected || (message && entries.get(message.id) !== message)) throw Error('Message admission ended.');
        return dispatch?.();
    }
    async function poll(input) {
        const binding = owner;
        if (!binding || binding.watch !== input.watch || !connected) return { error: 'watch' };
        const access = await checkAdmission(source, chatId);
        if (access.isError || binding !== owner || !connected) return { error: 'watch' };
        expire();
        const cursor = n => owner.epoch + '.' + n;
        if (input.cursor == null) return { events: [], cursor: cursor(seq), truncated: false, hasMore: false, nextPollMs: 2000 };
        const [epoch, raw, extra] = String(input.cursor).split('.');
        const position = Number(raw);
        if (epoch !== owner.epoch || extra !== undefined || !/^(0|[1-9][0-9]*)$/.test(raw) || !Number.isSafeInteger(position) || position > seq)
            return { error: 'cursor' };
        const oldest = entries.values().next().value?.seq ?? seq + 1;
        const available = [...entries.values()].filter(m => m.seq > position);
        const floor = input.maxAgeMs === undefined ? 0 : Date.now() - input.maxAgeMs;
        const eligible = available.filter(m => m.time >= floor);
        const batch = eligible.slice(0, Math.min(64, input.maxEvents ?? 64));
        const hasMore = eligible.length > batch.length;
        return { events: batch.map(m => ({ eventId: m.id, name: eventName, timestamp: new Date(m.time).toISOString(),
            cursor: cursor(m.seq), data: { message: m.id } })), cursor: cursor(hasMore ? batch.at(-1).seq : seq),
            truncated: position < oldest - 1 || eligible.length < available.length, hasMore, nextPollMs: 2000 };
    }
    function reset() {
        inbox.reset();
        entries.clear();
        owner = undefined;
        seq = 0;
        code = secret();
        enrollment(code);
    }
    async function handle(action, input) {
        expire();
        if (action === 'poll') return poll(input);
        if (!connected) throw Error('The iMessage channel is offline.');
        if (action === 'pair') {
            if (owner || input.host !== config.host || typeof input.scope !== 'string' || !input.scope ||
                input.scope.length > 256 || code !== input.code) throw Error('Pairing refused.');
            const next = { scope: input.scope, grant: secret(), watch: secret(), epoch: secret() };
            inbox.pair(next);
            owner = next;
            code = undefined;
            return { grant: owner.grant, watch: owner.watch };
        }
        const binding = current(input);
        const agentSession = 'portable:' + binding.epoch;
        if (action === 'disconnect') {
            reset();
            return { disconnected: true };
        }
        if (action === 'receive') {
            await permitted(input);
            const m = input.message ? entries.get(input.message) : [...entries.values()].find(m => !m.submission);
            if (input.message && !m) throw Error('Message unavailable.');
            if (!m || m.submission) return { message: null };
            return { message: m.id, text: m.content, ...(context(agentSession) && { appContext: context(agentSession) }) };
        }
        const m = entries.get(input.message);
        if (!m) throw Error('Unknown or expired message.');
        await permitted(input, m);
        const turn = agentSession + ':' + m.id;
        if (action === 'delivery') {
            const result = await replyStatus(turn);
            await permitted(input,m);
            return result;
        }
        const outbound = action === 'invoke' ? JSON.stringify(input.args) : input.text;
        if (typeof outbound !== 'string' || [binding.grant, binding.watch].some(key => outbound.includes(key)))
            throw Error('Private connector credentials cannot be forwarded.');
        if (action === 'invoke') {
            if (m.submission) throw Error('This message has already been answered.');
            const callId = 'portable:' + digest([chatId, m.guid, input.tool, canonical(input.args)]);
            inbox.retire(m.seq);
            const op = invoke({ callId, chatId, turn, agentSession, tool: input.tool, args: input.args, descriptor: input.descriptor },
                dispatch => permitted(input, m, dispatch));
            m.operations.add(op);
            try {
                const { result } = await op;
                await permitted(input, m);
                return result;
            } finally { m.operations.delete(op); }
        }
        if (action !== 'reply' || typeof input.text !== 'string' || !input.text.trim() || input.text.length > 32768)
            throw Error('Invalid reply.');
        if (m.submission && m.answer !== input.text) throw Error('This message has already been answered.');
        if (!m.submission) {
            inbox.retire(m.seq);
            m.answer = input.text;
            m.submission = (async () => {
                await Promise.all([...m.operations]);
                await permitted(input, m);
                const sent = await reply({ turn, text: input.text }, () => permitted(input, m));
                if (sent.handled) return { status: sent.status };
                await permitted(input, m);
                const plain = await source.callTool({ name: 'reply', arguments: { chat_id: chatId, text: input.text } });
                return { status: plain.isError ? 'unconfirmed' : 'submitted' };
            })().catch(() => ({ status: 'unconfirmed' }));
        }
        return m.submission;
    }
    return { handle, reset, enrollment: () => { if (code) enrollment(code); }, close: () => source.close() };
}
