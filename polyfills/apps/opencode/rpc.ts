import { Rpc } from '@opencode/plugin/rpc';

const text = { type:'string' } as const;
const object = { type:'object', additionalProperties:true } as const;
const current = { type:'object', properties:{sessionID:text}, required:['sessionID'], additionalProperties:false } as const;
const bound = { type:'object', properties:{sessionID:text, receipt:text}, required:['sessionID', 'receipt'], additionalProperties:false } as const;

const resource = {
    ...bound,
    properties: {...bound.properties, method:{type:'string', enum:['resources/read', 'resources/list', 'resources/templates/list']}},
    required: ['sessionID', 'receipt', 'method']
} as const;

export const Counter = Rpc.define({
    id: 'mcp-app-counter',
    methods: {
        latest: {input:current, output:object, errors:{}},
        resource: {input:resource, output:object, errors:{}},
        increment: {input:bound, output:object, errors:{}}
    },
    events: { ready:{schema:current} }
});
