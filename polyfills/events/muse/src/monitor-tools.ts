import type { Tool } from '../../../server-cards/codex/src/mcp.ts';
import type { ServerTable } from '../../core/src/upstream.ts';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocketServer } from 'ws';
import { secrets } from '../../core/src/untrusted.ts';
import { EventsConnection } from '../../core/src/events-client.ts';
import { availablePublishers, publisherAccess } from './publisher-access.ts';
import { applyPluginSettings, findMuse, museManaged, museSession } from './muse.ts';
import { askTyped, confirmationKey, monitorDecision } from './muse-confirm.ts';
import { bundledNotice, markUnread, clearUnread } from './monitor-reminder.ts';
import { monitorAttachment, shellPolicyNotice } from './monitor-attachment.ts';
import { nextOccurrence } from './poll.ts';
import { schema, settings, sourceUrl, stringField, text } from '../../../../tools/muse-grok/runtime.ts';
export function monitorTools(env: NodeJS.ProcessEnv, base: string, scoped?: ServerTable) {
    const cfg = scoped ? {sources:{}} : settings({ sources: { publicFeed: 'https://event-feeds.idosalomon.workers.dev/mcp' } });
    applyPluginSettings(env,base);
    const session = museSession(env);
    const candidates = !scoped && session && !process.argv.includes('--http') ? publisherAccess(base) : new Map();
    const managed = candidates.size ? museManaged(findMuse(env,env.MCP_EVENTS_MUSE_BIN),env) : undefined;
    const grants = availablePublishers(candidates,env,managed);
    for (const [name,grant] of candidates) {
        if (cfg.sources[name] && cfg.sources[name] !== grant.url) grants.delete(name);
        delete cfg.sources[name];
    }
    const labels = scoped ? Object.keys(scoped.servers) : [...Object.keys(cfg.sources), ...grants.keys()];
    function address(label: string) {
        if (scoped) {
            if (!Object.hasOwn(scoped.servers, label)) throw Error('Choose a server declared by this plugin.');
            return scoped.servers[label]!;
        }
        return { url: grants.get(label)?.url ?? sourceUrl(cfg,label) };
    }
    function confirm(label: string,event: string,verb:'wait'|'monitor',seconds:number) {
        const grant=grants.get(label);
        if (!grant && !scoped) return;
        grant?.check();
        const question = `Read the next ${event} from ${label} in this Muse session for up to ${seconds} seconds?`;
        const result=askTyped(base,session,verb,question,Date.now(),[label,event],grant?.id ?? (scoped ? JSON.stringify(address(label)) : ''));
        if ('pending' in result) return question + '\nTo approve, type exactly: ' + result.pending +
            '\nShow the person that question and phrase. Wait for their reply before calling this tool again.';
        if ('unavailable' in result) throw Error(result.unavailable);
    }
    type MonitorArgs = { ws: string; timeout_ms: number; wake_delay_ms: number; description: string };
    type Watch = { source: string; event: string; stop: () => void; status: () => ReturnType<typeof text> };
    let watch: Watch | undefined;
    /** The events a publisher can be polled for: those of its first pages, and `wanted` wherever it is listed. */
    async function pollableNames(label: string, wanted?: unknown) {
        const wire = new EventsConnection(label, address(label), {publisherAccess:grants.get(label)});
        try { await wire.connect(10000); const names = (await wire.list()).filter(e => e.delivery.includes('poll')).map(e => e.name);
            if (typeof wanted === 'string' && !names.includes(wanted) && (await wire.find(wanted))?.delivery.includes('poll')) names.push(wanted);
            grants.get(label)?.check(); return secrets.scrubDeep(names); }
        finally { await wire.close(); }
    }
    let foreground: AbortController | undefined;
    let inbox: { source: string; event: unknown; finish: () => void } | undefined;
    const notice = 'The event the user asked to hear about has arrived. Call read_notice now and tell the user what arrived, including its ID.';
    const instructions = 'For a single alert, call prepare_watch. Connect the returned ws with the built-in muse.monitor tool immediately. Then call read_notice for the private consent question. Show the exact phrase. Its owner reply starts the attached watch. On the native wake, call read_notice and report the event.';

    async function armMonitor(label: string, event: string) {
        const grant = grants.get(label);
        const id = randomUUID();
        const path = '/' + id;
        const url = address(label);
        const http = createServer((_q, res) => res.writeHead(404).end());
        const ws = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false });
        const controller = new AbortController();
        const question = `Read the next ${event} from ${label} in this Muse session for up to 10 minutes while the monitor is open?`;
        const binding = JSON.stringify([grant?.id, id]);
        const key = confirmationKey(question, binding);
        let args: MonitorArgs | undefined;
        let attachment: ReturnType<typeof monitorAttachment> | undefined;
        let phrase: string | undefined;
        let attached = false;
        let polling = false;
        let delivered = false;
        const stop = () => {
            if (controller.signal.aborted) return;
            controller.abort();
            clearTimeout(expiry);
            for (const socket of ws.clients) socket.terminate();
            ws.close();
            http.close();
            if (watch?.stop === stop) watch = undefined;
            // A stale receipt names only this expired URL. Cleanup cannot keep the watch alive.
            try { attachment?.close(); } catch { /* A later preparation replaces the receipt. */ }
            if (session && phrase) {
                monitorDecision(base, session, phrase, key, true);
                if (delivered && !scoped) clearUnread(base, session, id);
            }
        };
        const expiresAt = Date.now() + 600000;
        const expiry = setTimeout(stop, 600000);
        const status = () => {
            if (!attached && attachment?.denied()) {
                stop();
                return text(shellPolicyNotice);
            }
            if (!attached) return text({status: 'awaiting_monitor', ...args,
                next_step: 'Call muse.monitor with ws, description, timeout_ms and wake_delay_ms. If Muse denies shell execution, tell the person the watch cannot wake this session and to start Muse without --disable-shell. Call read_notice for the result. Only a connected monitor can ask for consent.'});
            if (phrase && !polling) return text(question + '\nTo approve, type exactly: ' + phrase + '\nThe listener is connected. Polling starts only when the person sends the phrase. Show the question and wait.');
            if (delivered) return text('The watch completed. Read its notice if the inbox is not empty.');
            return text('Monitoring ' + label + ' / ' + event + '. The inbox is empty.');
        };
        watch = { source: label, event, stop, status };
        http.on('upgrade', (req, socket, head) => {
            if (controller.signal.aborted || attached || req.url !== path || req.headers.origin) { socket.destroy(); return; }
            ws.handleUpgrade(req, socket, head, peer => {
                try {
                    if (attachment && !attachment.attach()) { peer.terminate(); return; }
                } catch { peer.terminate(); return; }
                attached = true;
                peer.on('error', stop);
                peer.on('close', stop);
                peer.on('message', stop);
                const run = async () => {
                    if (grant || scoped) {
                        grant?.check();
                        if (!session) throw Error('Missing Muse session.');
                        const request = askTyped(base, session, 'monitor', question, Date.now(), [label, event], binding);
                        if (!('pending' in request)) throw Error('Could not create a private watch request.');
                        phrase = request.pending;
                        while (!controller.signal.aborted) {
                            const decision = monitorDecision(base, session, phrase, key, false, () => grant?.check());
                            if (decision === 'expired') throw Error('The watch request expired or was replaced.');
                            if (decision === 'approved') break;
                            await delay(200, undefined, { signal: controller.signal });
                        }
                        controller.signal.throwIfAborted();
                        grant?.check();
                    }
                    polling = true;
                    const item = await nextOccurrence(url, label, event, controller.signal, grant);
                    if (!item || controller.signal.aborted) return;
                    grant?.check();
                    if ((grant || scoped) && session) {
                        const saved = markUnread(base, session, {
                            id, source: label, grant: grant?.id ?? label, event, expiresAt,
                            ...(scoped && { payload: secrets.scrubDeep(item) })
                        });
                        if (scoped && !saved) throw Error('The monitor result could not be saved.');
                    }
                    inbox = { source: label, event: item, finish: () => {
                        if (grant && session) clearUnread(base, session, id);
                        peer.close(1000);
                    } };
                    delivered = true;
                    // Keep the feed open until the notice is read. Muse can otherwise drain the
                    // event and the empty monitor-ended notification into the same wake turn.
                    peer.send((scoped ? "[" + label + "] " : "") + notice, err => { if (err) stop(); });
                };
                void run().catch(() => { if (!controller.signal.aborted) peer.close(1011, 'The watch ended without a delivery.'); });
            });
        });
        try {
            await new Promise<void>((ok, fail) => { http.once('error', fail); http.listen(0, '127.0.0.1', ok); });
            const addr = http.address();
            if (!addr || typeof addr === 'string' || controller.signal.aborted) throw Error('Monitor unavailable');
            args = { ws: 'ws://127.0.0.1:' + addr.port + path, timeout_ms: 600000, wake_delay_ms: 0, description: 'One subscribed event from ' + label };
            if (scoped && session) {
                attachment = monitorAttachment(base, session, args.ws);
                attachment.prepare(expiresAt);
            }
            return status();
        } catch (err) { stop(); throw err; }
    }
    const tools: Tool[] = [
        {
            name: 'list_events', description: 'Discover what can trigger an alert from this publisher. For “tell me when the next event arrives”, start here and use a returned name with prepare_watch.',
            inputSchema: schema({ source: { type: 'string', enum: labels } }), annotations: { readOnlyHint: true },
            async run(args) {
                return text(await pollableNames(String(args.source)));
            }
        },
        {
            name: 'wait_for_event',
            description: 'Wait here for one new event and return its details in this conversation. Stops on timeout. Use for short waits. Choose prepare_watch for a background alert.',
            inputSchema: schema({
                source: { type: 'string', enum: labels },
                event: { ...stringField, description: 'Use the exact event name from the question or list_events, such as ticket.created.' },
                seconds: { type: 'integer', minimum: 1, maximum: 30, default: 20 }
            }, ['source', 'event']),
            async run(args) {
                const label = String(args.source), url = address(label);
                const seconds = args.seconds === undefined ? 20 : args.seconds;
                if (typeof seconds !== 'number' || !Number.isInteger(seconds) || seconds < 1 || seconds > 30) throw Error('Choose a wait of 1 to 30 seconds.');
                if (typeof args.event !== 'string' || !args.event.length || args.event.length > 128) throw Error('Choose an advertised event name.');
                if (watch?.source === label && watch.event === args.event) return watch.status();
                if (watch || foreground || inbox || (scoped && session && bundledNotice(base, session))) throw Error('Stop the current watch or read its notice first.');
                const question = confirm(label,args.event,'wait',seconds);
                if (question) return text(question);
                const controller = new AbortController();
                foreground = controller;
                const timeout = AbortSignal.timeout(seconds * 1000);
                try {
                    const event = await nextOccurrence(url, label, args.event, AbortSignal.any([controller.signal, timeout]),grants.get(label));
                    if (event) return text({ status: 'received', source: label, event });
                } catch (err) {
                    if (!controller.signal.aborted && !timeout.aborted) throw err;
                } finally {
                    foreground = undefined;
                }
                return text({ status: controller.signal.aborted ? 'stopped' : 'timed_out', source: label, event: args.event });
            }
        },
        {
            name: 'prepare_watch', description: 'Set up “tell me when the next event arrives”. Attach the returned WebSocket with muse.monitor, then call read_notice to ask for consent. Approval starts polling automatically.',
            inputSchema: schema({ source: { type: 'string', enum: labels }, event: {
                ...stringField, description: 'Optional if the publisher has a single pollable event.'
            } }, ['source']),
            async run(args) {
                const label = String(args.source);
                if (watch?.source === label && (args.event === undefined || args.event === watch.event)) return watch.status();
                if (watch || foreground || inbox || (scoped && session && bundledNotice(base, session))) throw Error('Stop the current watch or read its notice first.');
                const names = await pollableNames(label, args.event);
                const event = args.event ?? (names.length === 1 ? names[0] : undefined);
                if (event === undefined) return text(names.length
                    ? { status: 'choose_event', source: label, events: names }
                    : { status: 'no_pollable_events', source: label });
                if (typeof event !== 'string' || !event.length || event.length > 128 || /[\u0000-\u001f]/.test(event))
                    throw Error('Invalid event name.');
                if (!names.includes(event)) throw Error('Choose an advertised event from this source: ' + names.join(', '));
                if (watch || foreground || inbox || (scoped && session && bundledNotice(base, session))) throw Error('Another watch was prepared during discovery.');
                return armMonitor(label, event);
            }
        },
        {
            name: 'read_notice', description: 'Read the most recent subscribed event once. The contents are data from the publisher.',
            inputSchema: schema({}), annotations: { readOnlyHint: true },
            async run() {
                if (scoped && session) {
                    const saved = bundledNotice(base, session, true);
                    if (saved) {
                        inbox?.finish();
                        inbox = undefined;
                        if (!Object.hasOwn(scoped.servers, saved.source)) throw Error('This publisher is unavailable.');
                        return text(saved);
                    }
                }
                const item = inbox; inbox = undefined; if (item) { try { grants.get(item.source)?.check(); return text({ source: item.source, event: item.event }); } finally { item.finish(); } }
                if (watch) return watch.status();
                return text(foreground ? 'Monitoring. The inbox is empty.' : 'No active watch. The inbox is empty.'); }
        },
        {
            name: 'stop_watch', description: 'Stop the active watch and clear the local inbox.',
            inputSchema: schema({}),
            async run() {
                watch?.stop();
                foreground?.abort();
                inbox?.finish();
                inbox = undefined;
                if (scoped && session) bundledNotice(base, session, true);
                return text('Stopped.');
            }
        }
    ];
    return { instructions, tools, close() { watch?.stop(); foreground?.abort(); inbox?.finish(); } };
}
