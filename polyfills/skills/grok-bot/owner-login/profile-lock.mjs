import { chmodSync, lstatSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createRequire as moduleRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
const localRequire = moduleRequire(import.meta.url);

// SQLite holds only a process lock. OS crash recovery releases it. Grant material lives in Keychain.
export function lockProfile(profile) {
    const dir = join(homedir(), 'Library', 'Application Support', 'AgentPolyfill', 'Publisher Login');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const st = lstatSync(dir);
    if (!st.isDirectory() || st.uid !== process.getuid() || st.mode & 0o077)
        throw Error('Owner login needs a private local application directory.');
    const file = join(dir, profile.key + '.lock');
    const { DatabaseSync } = localRequire('node:sqlite');
    const db = new DatabaseSync(file);
    try {
        chmodSync(file, 0o600);
        db.exec('BEGIN IMMEDIATE');
    } catch (error) {
        db.close();
        if (error.errcode !== 5) throw error;
        throw Object.assign(Error('This publisher already has an active login or reader.'), {code:'PROFILE_BUSY'});
    }
    return () => db.close();
}

export async function acquireProfile(profile) {
    const until = Date.now() + 20000;
    for (;;) {
        try { return lockProfile(profile); } catch (error) {
            if (error.code !== 'PROFILE_BUSY' || Date.now() >= until) throw error;
            await delay(60);
        }
    }
}

