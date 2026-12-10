// Bind every request to the session and opening receipt captured by this panel.
export function panelConnection(item, sessionID, rpc, signal) {
    const receipt = {sessionID, receipt:item.receipt};
    return {
        tool:item.definition, result:item.result, hasResources:true, current:() => !signal.aborted,
        definition:name => item.tools.find(tool => tool.name === name),
        resource(method, args, requestSignal = signal) {
            if (method === 'tools/list') return {tools:item.tools};
            if (!['resources/read', 'resources/list', 'resources/templates/list'].includes(method) ||
                (method === 'resources/read' && args.uri !== item.definition._meta.ui.resourceUri)) {
                throw Error('Unknown counter resource.');
            }
            return rpc.resource({...receipt, method}, {signal:requestSignal});
        },
        toolCall(tool, args, requestSignal = signal) {
            if (tool.name !== 'increment' || Object.keys(args).length) throw Error('Unknown counter action.');
            return rpc.increment(receipt, {signal:requestSignal});
        }
    };
}
