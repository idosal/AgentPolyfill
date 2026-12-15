import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bestMatch, suggestion } from '../src/intent.ts';
import type { SessionContextHook } from '../src/opencode.ts';

const catalog = [
    ['hf-space-static', 'Publish a static HTML website on Hugging Face Spaces.'],
    ['huggingface-spaces', 'Deploy Gradio, Docker or static applications on Hugging Face Spaces.'],
    ['hf-share-trace', 'Share an agent session trace on Hugging Face.'],
    ['hf-mem', 'Estimate GPU memory for a model or choose a GGUF quantization.'],
    ['postgres-backup', 'Create or restore a PostgreSQL database backup.']
].map(([name, description]) => ({ id: 'docs:' + name, name: name!, description: description! }));
const task = 'I have an index.html. How do I publish it as a static Hugging Face Space?';

test('plain tasks distinguish specific skills from broader ones and match description-only vocabulary', () => {
    assert.equal(bestMatch(task, catalog), 'docs:hf-space-static');
    assert.equal(bestMatch('Which GGUF quantization should I use to run a 7B model on a 16 GB Mac?', catalog), 'docs:hf-mem');
    assert.equal(bestMatch('Share this agent session trace on Hugging Face', catalog), 'docs:hf-share-trace');
    assert.equal(bestMatch('Can I restore my Postgres backup?', catalog), 'docs:postgres-backup');
    assert.equal(bestMatch('How much GPU memory will my model need?', catalog), 'docs:hf-mem');
});

test('weak, repeated, unrelated or tied signals leave discovery to OpenCode', () => {
    for (const prompt of ['What is Hugging Face?', 'static static static', 'Center the text on a static HTML page',
        'How do I host my static website on GitHub Pages?', 'What is 4 + 5?']) {
        assert.equal(bestMatch(prompt, catalog), undefined, prompt);
    }
    assert.equal(bestMatch(task, [...catalog, { ...catalog[0]!, id: 'local-copy' }]), undefined);
});

test('only a plain user turn and the host skill instruction source can supply a match', () => {
    const text = '<skill><id>one</id><name>space-static</name><description>Publish static HTML</description></skill>';
    const entry = { key: 'core/skill-guidance', text };
    const part = { type: 'text', text: task };
    const message = { role: 'user', content: [part] };
    const event: SessionContextHook = {
        sessionID: 'ses_one', tools: {}, messages: [message],
        system: [{ type: 'text', text, metadata: { experimental: { instructions: [entry] } } }]
    };
    assert.equal(suggestion(event), 'one');
    message.role = 'tool';
    assert.equal(suggestion(event), undefined);
    message.role = 'user';
    for (const prefix of ['Do not use tools. ', 'Without any skills, ', 'Read skill://space-static/SKILL.md. ', 'Without using tools, ', 'Call skill {"id":"one"} ', 'No MCP tools. ', '<skill_content>']) {
        part.text = prefix + task;
        assert.equal(suggestion(event), undefined);
    }
    part.text = task + text;
    entry.key = 'project';
    assert.equal(suggestion(event), undefined);
    entry.key = 'core/skill-guidance';
    event.system[0]!.text = '';
    assert.equal(suggestion(event), undefined);
});
