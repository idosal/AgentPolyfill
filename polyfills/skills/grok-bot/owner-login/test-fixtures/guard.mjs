// Process-only injection for the stdio tests. The installed helpers have no test switches.
import { registerHooks } from 'node:module';
const original = new URL('../publisher.mjs', import.meta.url).href;
registerHooks({
    resolve(specifier, context, resolve) {
        const resolved = resolve(specifier, context);
        if (resolved.url !== original || context.parentURL === import.meta.url || specifier.endsWith('?original')) return resolved;
        return {url:new URL('./injected.mjs', import.meta.url).href, shortCircuit:true};
    }
});
