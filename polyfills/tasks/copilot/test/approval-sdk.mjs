// Add Tasks approval forms to the shared Copilot test session using its scripted choices.
import { registerHooks } from 'node:module';
import { joinSession as joinTestSession } from '../../../events/copilot/test/fake-sdk/extension.mjs';

registerHooks({ resolve(specifier, context, next) {
    if (specifier === '@github/copilot-sdk/extension') return { url: import.meta.url, shortCircuit: true };
    return next(specifier, context);
} });

export async function joinSession(config) {
    const session = await joinTestSession(config);
    session.ui.elicitation = async ({ message, requestedSchema }) => {
        const decision = await session.ui.select(message, requestedSchema.properties.decision.enum);
        return { action: 'accept', content: { decision } };
    };
    return session;
}
