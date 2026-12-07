// Open the service on the first tools/list so the client's form can be used before any tool is offered.
import { LookupFailure, warn } from '../../../events/copilot/src/bundle-kit/diagnostics.ts'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import type { SelectChoice } from '../../../events/copilot/src/bundle-kit/index.ts'
import { offersForm, PROTOCOL_VERSIONS, type Tool } from '../../codex/src/mcp'
import { choiceSchema } from '../../codex/src/tools'

type Json = Record<string, unknown>
const object = (value: unknown): Json => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {}
type Service = { tools: Tool[]; release(): Promise<void> }

export async function serveCopy(name: string, version: string,
  open: (select: SelectChoice | undefined, tell: (text: string) => void) => Promise<Service | undefined>) {
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
  let protocol = PROTOCOL_VERSIONS[0]
  let canAsk = false
  let closed = false
  let service: Promise<Service | undefined> | undefined
  let form: { id: string; finish(answer?: string): void } | undefined
  let openingRequest: unknown
  let cancelled = false
  const send = (message: Json) => {
    if (!closed) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  }

  const select: SelectChoice = (message, options) => new Promise(resolve => {
    if (closed || cancelled) return resolve(undefined)
    const id = randomUUID()
    const finish = (answer?: string) => {
      clearTimeout(timer)
      form = undefined
      resolve(answer)
    }
    const timer = setTimeout(() => {
      send({ method: 'notifications/cancelled', params: { requestId: id } })
      finish()
    }, 30_000)
    form = { id, finish }
    const requestedSchema = choiceSchema(protocol, options.map(title => ({ title, value: title })))
    send({ id, method: 'elicitation/create', params: { ...(protocol >= '2025-11-25' && { mode: 'form' }), message, requestedSchema } })
  })

  async function handle({ method, id, params, result }: Json) {
    if (form && method === undefined && id === form.id) {
      const answer = object(result)
      const decision = object(answer.content).decision
      form.finish(answer.action === 'accept' && typeof decision === 'string' ? decision : undefined)
      return
    }
    const args = object(params)
    if (method === 'notifications/cancelled' && openingRequest !== undefined && args.requestId === openingRequest) {
      cancelled = true
      if (form) send({ method: 'notifications/cancelled', params: { requestId: form.id } })
      form?.finish()
      return
    }
    if (typeof id !== 'string' && typeof id !== 'number') return
    const reply = (result: Json) => send({ id, result })
    if (method === 'initialize') {
      protocol = PROTOCOL_VERSIONS.includes(String(args.protocolVersion)) ? String(args.protocolVersion) : PROTOCOL_VERSIONS[0]
      canAsk = offersForm(args.capabilities)
      return reply({ protocolVersion: protocol, capabilities: { tools: {}, logging: {} }, serverInfo: { name, version } })
    }
    if (method === 'ping' || method === 'logging/setLevel') return reply({})
    if (method !== 'tools/list' && method !== 'tools/call') return send({ id, error: { code: -32601, message: 'Method not found' } })
    if (!service) {
      openingRequest = id
      const tell = (text: string) => send({ method: 'notifications/message', params: { level: 'notice', logger: name, data: text } })
      service = open(canAsk ? select : undefined, tell).catch(error => {
        if (!(error instanceof LookupFailure)) throw error
        warn(error.message)
        tell(error.message)
        return undefined
      })
    }
    const tools = (await service)?.tools ?? []
    if (closed) return
    if (method === 'tools/list') return reply({ tools: tools.map(({ run, ...definition }) => definition) })
    const tool = tools.find(t => t.name === args.name)
    if (!tool) return send({ id, error: { code: -32602, message: 'Unknown tool' } })
    const answer = await tool.run(object(args.arguments), { protocol, meta: object(args._meta),
      canElicit: false, elicit: async () => { throw Error('The bundled lookup is read-only.') } })
    reply({ content: [{ type: 'text', text: answer.text }], isError: !!answer.isError })
  }

  const done = new Promise<void>(resolve => lines.once('close', resolve))
  lines.on('line', line => {
    let message: Json
    try { message = object(JSON.parse(line)) }
    catch { return send({ id: null, error: { code: -32700, message: 'Parse error' } }) }
    void handle(message).catch(() => send({ id: message.id, error: { code: -32603, message: 'Server Cards could not complete this request.' } }))
  })
  await done
  closed = true
  form?.finish()
  await (await service)?.release()
}
