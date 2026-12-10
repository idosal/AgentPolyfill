// Install the optional native compositor next to a source or installed renderer.
import { execFileSync } from 'node:child_process';
import { accessSync, chmodSync, copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const workspace = fileURLToPath(new URL('../claude-code/helper-rs/Cargo.toml', import.meta.url));
const renderer = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../claude-code/mod/helper', import.meta.url));
accessSync(join(renderer, 'cell-frame.mjs'));
const name = 'mcp-apps-cell-worker';
const host = /^host: (\S+)$/m.exec(execFileSync('rustc', ['-vV'], {encoding:'utf8'}))?.[1];
const target = process.env.CARGO_BUILD_TARGET || host;
if (!target) throw Error('rustc did not report its host target.');
// Remap paths in dependencies as well as the worker before packaging it.
const remaps = [homedir(), dirname(workspace)].map((path, i) =>
  '--remap-path-prefix=' + path + '=' + (i ? 'helper-rs' : '~'));
const inherited = process.env.CARGO_ENCODED_RUSTFLAGS?.split('\x1f') ?? (process.env.RUSTFLAGS?.split(/\s+/).filter(Boolean) ?? []);
const env = {...process.env, CARGO_ENCODED_RUSTFLAGS:[...inherited, ...remaps].join('\x1f')};
const output = execFileSync('cargo', ['build', '--locked', '--release', '--target', target, '--manifest-path', workspace, '-p', name,
  '--message-format=json-render-diagnostics'], {env, encoding:'utf8', stdio:['ignore', 'pipe', 'inherit'], maxBuffer:16 << 20});
const artifact = output.trim().split('\n').map(line => JSON.parse(line)).find(m => m.target?.name === name && m.executable);
if (!artifact) throw Error('Cargo did not return the executable path');
const arch = target.split('-')[0];
const os = target.includes('-apple-darwin') ? 'darwin' : target.includes('-windows-') ? 'win32' : target.split('-')[2];
const nodeArch = {x86_64:'x64', aarch64:'arm64', i686:'ia32', armv7:'arm', powerpc64le:'ppc64'}[arch] ?? arch;
const folder = join(renderer, 'bin', os + '-' + nodeArch);
mkdirSync(folder, {recursive:true});
const dest = join(folder, basename(artifact.executable));
const temp = mkdtempSync(join(dirname(dest), '.cell-worker-'));
try {
  const staged = join(temp, basename(dest));
  copyFileSync(artifact.executable, staged);
  chmodSync(staged, 0o755);
  renameSync(staged, dest);
} finally { rmSync(temp, {recursive:true, force:true}); }
console.log(dest);
