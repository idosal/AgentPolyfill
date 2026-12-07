// One local model turn calls the installed Events tool and returns its result to Muse.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export async function hostTurn(home: string, env: NodeJS.ProcessEnv, namespace: string) {
    let received = '',
        catalog = '';
    const http = createServer(async (req, res) => {
        if (req.url?.endsWith('/models')) {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ object: 'list', data: [{ id: 'local-fixture', object: 'model', owned_by: 'local' }] }));
            return;
        }
        let raw = '';
        for await (const chunk of req) raw += chunk;
        const body = JSON.parse(raw);
        const available = JSON.stringify(body.tools ?? []);
        catalog += available;
        const result = body.input?.findLast((item) => item.type === 'function_call_output');
        const id = randomUUID();
        const group = body.tools?.find(
            (tool) => tool.type === 'namespace' && tool.tools?.some((t) => t.name === 'list_event_types')
        );
        const visibleName = group?.name ?? namespace;
        const final = result || !available.includes(visibleName);
        const item = final
            ? {
                  type: 'message',
                  id,
                  role: 'assistant',
                  status: 'completed',
                  content: [{ type: 'output_text', text: 'Done.', annotations: [], logprobs: [] }]
              }
            : {
                  type: 'function_call',
                  id,
                  call_id: 'call_' + id,
                  name: visibleName + '.list_event_types',
                  arguments: '{}',
                  status: 'completed'
              };
        if (result) received += JSON.stringify(result.output);
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        let sequence = 0;
        const send = (type: string, fields: Record<string, unknown>) =>
            res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, sequence_number: sequence++, ...fields }) + '\n\n');
        const response = {
            id: 'resp_' + id,
            object: 'response',
            created_at: Math.floor(Date.now() / 1000),
            model: body.model,
            error: null,
            incomplete_details: null,
            usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 }
        };
        send('response.created', { response: { ...response, status: 'in_progress', output: [] } });
        send('response.output_item.added', {
            output_index: 0,
            item: { ...item, status: 'in_progress', ...(final ? { content: [] } : { arguments: '' }) }
        });
        if (final) send('response.output_text.delta', { item_id: id, output_index: 0, content_index: 0, delta: 'Done.' });
        else send('response.function_call_arguments.delta', { item_id: id, output_index: 0, delta: '{}' });
        send('response.output_item.done', { output_index: 0, item });
        send('response.completed', { response: { ...response, status: 'completed', output: [item] } });
        res.end();
    });
    try {
        await new Promise<void>((resolve, reject) => {
            http.once('error', reject);
            http.listen(0, '127.0.0.1', resolve);
        });
        const address = http.address();
        assert.ok(address && typeof address !== 'string');
        const cwd = join(home, 'workspace');
        mkdirSync(cwd, { recursive: true });
        const args = [
            'exec',
            '--json',
            '--no-session-log',
            '--trust-workspace',
            '--disable-web-tools',
            '--disable-shell',
            '--provider',
            'meta',
            '--model',
            'local-fixture',
            '--base-url',
            'http://127.0.0.1:' + address.port + '/v1',
            '--api-key-stdin',
            '--max-model-steps',
            '3',
            '--approval-mode',
            'never',
            'List the Events publishers.'
        ];
        const started = Date.now();
        const trace = await new Promise<string>((resolve, reject) => {
            execFile('muse', args, { cwd, env, timeout: 30000, maxBuffer: 2 * 1024 * 1024 }, (error, out, err) => {
                if (error) reject(Error(`Muse exec failed after ${Date.now() - started} ms (${error.signal ?? error.code}).\n${err.slice(-800)}\n${out.slice(-800)}`));
                else resolve(out);
            }).stdin!.end('local-fixture\n');
        });
        assert.match(trace, /run.terminal.completed/);
        assert.ok(
            received,
            'Muse did not execute the fixture tool call. ' +
                [...new Set(catalog.match(/mcp__[^" ]+/g) ?? [])].join(', ') +
                ' ' +
                trace
                    .split('\n')
                    .filter((l) => /plugin|events-copy|error/i.test(l))
                    .map((l) => l.slice(-750))
                    .join('\n')
                    .slice(-2800)
        );
        console.log(`Muse completed the ${namespace} turn in ${Date.now() - started} ms.`);
        return { received, catalog };
    } finally {
        http.closeAllConnections();
        await new Promise<void>((resolve) => http.close(() => resolve()));
    }
}
