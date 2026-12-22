// One stdio worker per view. The Node host keeps its MCP connection, browser and approvals.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { terminalGlyphs } from './glyphs.mjs';

const segmenter = new Intl.Segmenter();
const suffix = process.platform === 'win32' ? '.exe' : '';
export const nativeCellBinary = fileURLToPath(new URL(
  './bin/' + process.platform + '-' + process.arch + '/mcp-apps-cell-worker' + suffix, import.meta.url));

function validRow(row) {
  return Array.isArray(row) && row.every(run => Array.isArray(run) && run.length === 4 &&
    typeof run[0] === 'string' && typeof run[1] === 'string' && typeof run[2] === 'string' &&
    Number.isInteger(run[3]));
}

function validReply(frame, {cols, rows, rowPatch}) {
  if (frame?.cols !== cols || frame.rows !== rows) return false;
  if (Array.isArray(frame.lines)) return frame.lines.length === rows && frame.lines.every(validRow);
  if (rowPatch.base == null || frame.base !== rowPatch.base || !Array.isArray(frame.changes)) return false;
  let previous = -1;
  for (const change of frame.changes) {
    if (!Array.isArray(change) || change.length !== 2) return false;
    const [i, row] = change;
    if (!Number.isInteger(i) || i <= previous || i >= rows || !validRow(row)) return false;
    previous = i;
  }
  return true;
}

export function createNativeCellWorker(binary = nativeCellBinary, timeoutMs = 5000) {
  const child = spawn(binary, [], {stdio:['pipe', 'pipe', process.env.MCP_APPS_CLI_DEBUG ? 'inherit' : 'ignore'], windowsHide:true,
    env:process.platform === 'win32' ? {SystemRoot:process.env.SystemRoot} : {}});
  const output = createInterface({input:child.stdout, crlfDelay:Infinity});
  let pending, failure;
  let reportFirstFrame = Boolean(process.env.MCP_APPS_CLI_DEBUG);
  function stop(error) {
    if (failure) return;
    failure = error;
    clearTimeout(pending?.timer);
    pending?.reject(failure);
    pending = undefined;
    child.kill('SIGKILL');
    output.close();
  }
  child.on('error', stop);
  child.stdin.on('error', stop);
  child.stdout.on('error', stop);
  child.once('close', (code, signal) => stop(Error('Cell worker closed (' + (signal ?? code) + ')')));
  output.once('close', () => stop(Error('Cell worker output closed')));
  output.on('line', line => {
    if (!pending) return stop(Error('Cell worker sent an unexpected frame'));
    try {
      const frame = JSON.parse(line);
      if (!validReply(frame, pending.options)) throw Error('Cell worker returned an invalid frame');
      if (reportFirstFrame) {
        process.stderr.write('[mcp-apps-cli] native cell worker rendered its first frame\n');
        reportFirstFrame = false;
      }
      clearTimeout(pending.timer);
      pending.resolve(frame);
      pending = undefined;
    } catch (error) { stop(error); }
  });

  return {
    async paint({png, texts, ...options}) {
      if (failure) throw failure;
      if (pending) throw Error('Cell worker already has a frame');
      // Rust consumes the same grapheme boundaries and UTF-16 caret offsets as Node.
      // It refuses JSON with half an emoji in it (text cut through one).
      const lines = texts.map(line => {
        const t = line.t.toWellFormed();
        return {...line, t, glyphs:/[^\x20-\x7e]/.test(t) ? terminalGlyphs(t, segmenter) : undefined};
      });
      // With no page background, JS treats no RGB as terminal-default.
      // Its bitwise palette comparisons still see black in the low 24 bits.
      const json = Buffer.from(JSON.stringify({...options, pageBackground:options.pageBackground ?? 0x1000000, texts:lines}));
      const header = Buffer.allocUnsafe(8);
      header.writeUInt32BE(json.length, 0);
      header.writeUInt32BE(png.byteLength, 4);
      return new Promise((resolve, reject) => {
        // A live process with a stalled fit holds the next capture behind it.
        const timer = setTimeout(() => stop(Error('Cell worker timed out')), timeoutMs);
        pending = {resolve, reject, options, timer};
        child.stdin.cork();
        child.stdin.write(header);
        child.stdin.write(json);
        child.stdin.write(png);
        child.stdin.uncork();
      });
    },
    close() { stop(Error('Cell worker closed')); },
  };
}
