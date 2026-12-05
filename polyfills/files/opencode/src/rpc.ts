// How the plugin, in OpenCode's server, puts its question to the terminal or Desktop window showing the session.
// The server announces a question (`question`, with a ticket); the frontend showing that session fetches it
// (`question`, which hands out a proof once), and answers with the proof (`reply`). A window that opens the
// session later asks whether a question is waiting (`pending`).

import { Rpc } from '@opencode/plugin/rpc';

const text = { type: 'string' } as const;
const request = { sessionID: text, ticket: text };
export const Dialog = Rpc.define({
    id: 'mcp-files-dialog',
    methods: {
        pending: {
            input: { type: 'object', properties: { sessionID: text }, required: ['sessionID'], additionalProperties: false },
            output: { type: 'object', properties: { ticket: text }, additionalProperties: false },
            errors: {}
        },
        question: {
            input: { type: 'object', properties: request, required: ['sessionID', 'ticket'], additionalProperties: false },
            output: { type: 'object', properties: { title: text, message: text, proof: text }, additionalProperties: false },
            errors: {}
        },
        reply: {
            input: { type: 'object', properties: { ...request, proof: text, action: { type: 'string', enum: ['accept', 'decline', 'cancel'] } }, required: ['sessionID', 'ticket', 'proof', 'action'], additionalProperties: false },
            output: { type: 'object', additionalProperties: false },
            errors: {}
        }
    },
    events: {
        question: { schema: { type: 'object', properties: request, required: ['sessionID', 'ticket'], additionalProperties: false } }
    }
});
