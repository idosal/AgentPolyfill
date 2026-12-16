import { isAbsolute } from 'node:path'
import { EventsConnection, type Occurrence } from '../../polyfills/events/core/src/events-client'
import { nextOccurrence } from '../../polyfills/events/muse/src/poll'
import { deliverOnce, destination } from '../../polyfills/events/grok-bot/src/deliver'
import { privateFile } from '../../polyfills/events/grok-bot/src/private-file'
import { serve, type Tool } from '../../polyfills/server-cards/codex/src/mcp'
import { schema, stringField, text } from '../muse-grok/runtime'
import { names, owner, source, target, version } from './scope'

// A routine is an explicit operator action. Neither its URL nor its key is a
// tool argument, sent to the publisher or stored in the distributed plugin.
async function wakeOnce(label: string, event: string) {
    const file = process.env.GROK_ROUTINE_FILE, receipts = process.env.GROK_RECEIPT_DIR
    const cfg = target(label)
    if (!('url' in cfg) || !file || !receipts || !isAbsolute(file) || !isAbsolute(receipts) || !event) throw Error()
    const secret = JSON.parse(privateFile(file, { secret: true }))
    const url = destination(secret.url)
    const match = await nextOccurrence(cfg, label, event, AbortSignal.timeout(600000))
    if (!match || !('url' in target(label))) throw Error()
    const status = await deliverOnce(url, secret.key, receipts)
    if (status < 200 || status >= 300) throw Error()
    console.log('Grok accepted the routine trigger.')
}

async function first(wire: EventsConnection, request: {name: string, arguments: Record<string, unknown>, cursor: string | null}) {
    let stream: ReturnType<EventsConnection['stream']> | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
        return await new Promise<{ events: Occurrence[]; cursor?: string | null }>((resolve, reject) => {
            stream = wire.stream(request, {
                event: event => {
                    if (event.name === request.name && event.eventId) resolve({ events: [event], cursor: event.cursor })
                },
                error: reject
            })
            timer = setTimeout(() => resolve({ events: [], cursor: request.cursor }), 15000)
            stream.done.then(() => resolve({ events: [], cursor: request.cursor }), reject)
        })
    } finally { clearTimeout(timer); stream?.cancel() }
}

function operation(list: boolean): Tool {
    return {
        name: list ? 'list_events' : 'read_events',
        description: list ? 'List the events this publisher advertises and their delivery modes.' :
            'Read one page of events or wait up to 15 seconds for one push. Reuse the returned cursor for the same source, event and filter.',
        inputSchema: list ? schema({ source }) : schema({
            source, event: stringField, arguments: { type: 'object' }, cursor: stringField
        }, ['source', 'event']),
        annotations: { readOnlyHint: true, openWorldHint: true },
        async run(args) {
            const label = String(args.source)
            const wire = new EventsConnection(label, target(label))
            try {
                await wire.connect(10000)
                const events = await wire.list()
                if (list) return text(events)
                const event = events.find(e => e.name === args.event)
                if (!event) return { isError: true, text: 'Choose an advertised event.' }
                const request = { name: event.name, arguments: (args.arguments ?? {}) as Record<string, unknown>,
                    cursor: typeof args.cursor === 'string' ? args.cursor : null }
                target(label)
                if (event.delivery.includes('poll')) return text(await wire.poll({ ...request, maxEvents: 20 }))
                if (event.delivery.includes('push')) return text(await first(wire, request))
                return { isError: true, text: 'Webhook-only sources need a separately configured receiver.' }
            } catch { return { isError: true, text: 'Could not read this event source.' } }
            finally { await wire.close() }
        }
    }
}
if (process.argv[2] === '--arm-once') {
    try { await wakeOnce(process.argv[3]!, process.argv[4]!) }
    catch { console.error('Watch ended. Check the private routine configuration, receipt and Bot history before rearming.'); process.exitCode = 1 }
} else serve({ name: owner + '-events', version, tools: names.length ? [operation(true), operation(false)] : [] })
