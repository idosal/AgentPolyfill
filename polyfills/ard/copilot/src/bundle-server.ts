// Copilot can ask about the installation on tools/list and about a search on tools/call.
import { LookupFailure, warn } from '../../../events/copilot/src/bundle-kit/diagnostics.ts'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import type { SelectChoice } from '../../../events/copilot/src/bundle-kit/index.ts'
import { offersForm, PROTOCOL_VERSIONS, type CallContext, type Elicited, type Tool } from '../../../server-cards/codex/src/mcp'
import { choiceSchema } from '../../../server-cards/codex/src/tools'

type Json = Record<string, unknown>
type Service = { tools: Tool[]; release(): Promise<void> }
type Open = (select: SelectChoice | undefined, tell: (text: string) => void) => Promise<Service | undefined>
const object = (value: unknown): Json => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {}

export async function serveCopy(name: string, version: string, active: Service | undefined, open: Open) {
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
  const calls = new Map<string | number, AbortController>()
  const forms = new Map<string, (answer: unknown) => void>()
  let protocol = PROTOCOL_VERSIONS[0]
  let canAsk = false
  let closed = false
  let service = active ? Promise.resolve<Service | undefined>(active) : undefined
  const send = (message: Json) => {
    if (!closed) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  }

  function elicit(message: string, requestedSchema: Json, signal: AbortSignal, timeout: number): Promise<Elicited> {
    return new Promise((resolve, reject) => {
      if (closed || signal.aborted || !canAsk) return reject(Error('No form is available.'))
      const id = randomUUID()
      function finish(value: unknown) {
        clearTimeout(timer)
        forms.delete(id)
        signal.removeEventListener('abort', cancel)
        const { action, content } = object(value)
        if (action === 'accept' || action === 'decline' || action === 'cancel') resolve({ action, content: object(content) })
        else reject(Error('The form was unavailable.'))
      }
      function cancel() {
        send({ method: 'notifications/cancelled', params: { requestId: id } })
        finish(undefined)
      }
      const timer = setTimeout(cancel, timeout)
      forms.set(id, finish)
      signal.addEventListener('abort', cancel, { once: true })
      send({ id, method: 'elicitation/create', params: { ...(protocol >= '2025-11-25' && { mode: 'form' }), message, requestedSchema } })
    })
  }

  async function handle({ id, method, params, result }: Json) {
    if (method === undefined) {
      if (typeof id === 'string') forms.get(id)?.(result)
      return
    }
    const args = object(params)
    if (method === 'notifications/cancelled') {
      const request = args.requestId
      if (typeof request === 'number' || typeof request === 'string') calls.get(request)?.abort()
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

    const controller = new AbortController()
    calls.set(id, controller)
    const { signal } = controller
    try {
      if (!service) {
        const select: SelectChoice = async (message, options) => {
          const schema = choiceSchema(protocol, options.map(title => ({ value: title, title })))
          const answer = await elicit(message, schema, signal, 30_000)
          const decision = answer.content?.decision
          return answer.action === 'accept' && typeof decision === 'string' && options.includes(decision) ? decision : undefined
        }
        const tell = (text: string) => send({ method: 'notifications/message', params: { level: 'notice', logger: name, data: text } })
        service = open(canAsk ? select : undefined, tell).catch(error => {
          if (!(error instanceof LookupFailure)) throw error
          warn(error.message)
          tell(error.message)
          return undefined
        })
      }
      const tools = (await service)?.tools ?? []
      if (signal.aborted || closed) return
      if (method === 'tools/list') return reply({ tools: tools.map(({ run, ...definition }) => definition) })
      const tool = tools.find(t => t.name === args.name)
      if (!tool) return send({ id, error: { code: -32602, message: 'Unknown tool' } })
      const ctx: CallContext = { canElicit: canAsk, protocol, signal, meta: object(args._meta),
        elicit: (message, schema) => elicit(message, schema, signal, 10 * 60_000) }
      const answer = await tool.run(object(args.arguments), ctx)
      if (!signal.aborted) reply({ content: [{ type: 'text', text: answer.text }], isError: !!answer.isError })
    } catch (error) {
      if (!(error instanceof LookupFailure)) throw error
      warn(error.message)
      reply({ content: [{ type: 'text', text: error.message }], isError: true })
    } finally { calls.delete(id) }
  }

  const done = new Promise<void>(resolve => lines.once('close', resolve))
  lines.on('line', line => {
    let message: Json
    try { message = object(JSON.parse(line)) }
    catch { return send({ id: null, error: { code: -32700, message: 'Parse error' } }) }
    void handle(message).catch(() => send({ id: message.id, error: { code: -32603, message: 'ARD could not complete this request.' } }))
  })
  await done
  closed = true
  for (const call of calls.values()) call.abort()
  await (await service)?.release()
}
