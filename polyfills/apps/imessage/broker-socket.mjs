import { createConnection } from 'node:net';
import { lstat, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// The OS releases the SQLite lock on exit, including SIGKILL. It serializes
// socket cleanup and protects the private directory's archive from a second broker.
export async function ownBrokerDirectory(socket) {
    const lock = new DatabaseSync(join(dirname(socket), 'broker-lock.sqlite'));
    try {
        lock.exec('BEGIN EXCLUSIVE');
        const previous = await lstat(socket).catch(error => {
            if (error.code !== 'ENOENT') throw error;
        });
        if (previous) {
            if (!previous.isSocket() || previous.uid !== process.getuid()) throw Error('Agent socket path is occupied.');
            const refused = await new Promise(resolve => {
                const peer = createConnection(socket);
                const finish = available => { peer.destroy(); resolve(available); };
                peer.once('connect', () => finish(false));
                peer.once('error', error => finish(error.code === 'ECONNREFUSED'));
                peer.setTimeout(1500, () => finish(false));
            });
            const current = await lstat(socket);
            if (!refused || previous.dev !== current.dev || previous.ino !== current.ino)
                throw Error('Agent socket is already in use.');
            await unlink(socket);
        }
        return lock;
    } catch (error) { lock.close(); throw error; }
}
