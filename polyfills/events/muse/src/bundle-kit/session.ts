/** Muse supplies a UUID for both the process session and the hook session. */
export const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function museSession(env: NodeJS.ProcessEnv = process.env): string | undefined {
    const id = env.MUSE_SESSION_ID?.trim();
    return id && SESSION_ID.test(id) ? id.toLowerCase() : undefined;
}
