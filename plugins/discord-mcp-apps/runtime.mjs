import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {createReadStream} from 'node:fs';
import {access, lstat, mkdir, mkdtemp, rename, rm} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const extract = promisify(execFile);
export const runtimeDigest = '082b2b15c561f0a29155a0b45a9a0580792ce0c555439b5ab02d6f879270b91f';
const archive = fileURLToPath(new URL('./assets/personal-discord-apps.tgz', import.meta.url));

export async function privateDirectory(path) {
  await mkdir(path, {recursive: true, mode: 0o700});
  const stat = await lstat(path);
  if (!stat.isDirectory() || (process.platform !== 'win32' && (stat.uid !== process.getuid() || (stat.mode & 0o077)))) {
    throw Error('Discord MCP Apps needs an owner-only directory: ' + path);
  }
}

// Agent plugin caches can move or be read-only. Only a completely extracted
// runtime becomes visible, including when two local agents start together.
export async function runtimeDirectory() {
  const base = join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'agentpolyfill-discord');
  await privateDirectory(base);
  const dest = join(base, runtimeDigest);
  try { await access(join(dest, 'start.mjs')); return dest; }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(archive)) hash.update(bytes);
  if (hash.digest('hex') !== runtimeDigest) throw Error('The packaged Discord runtime failed its integrity check. Reinstall the plugin.');
  const temp = await mkdtemp(join(base, '.extract-'));
  try {
    await extract('tar', ['-xzf', archive, '-C', temp]);
    try { await rename(temp, dest); }
    catch (error) {
      if (!['EEXIST', 'ENOTEMPTY', 'EPERM'].includes(error.code)) throw error;
      await access(join(dest, 'start.mjs'));
    }
    return dest;
  } finally { await rm(temp, {recursive: true, force: true}); }
}
