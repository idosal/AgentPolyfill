// A helper's essentials on any platform (Windows, Linux, macOS), for CI where
// the other checks' process tools (ps, pgrep) aren't there:
// - the ready line and its token (a request without it is refused);
// - /ping, and /discover against a small MCP server in this process;
// - Chrome started, and a view opened, its first frame drawn, then closed;
// - a view's own tool calls: one Claude Code runs, one only apps may call;
// - half an emoji (text cut through one) in a view's text, in its requests
//   and in a tool's result; a server that answers a read with no content;
// - on macOS, an editing key (Ctrl+Left) in a text field;
// - the helper ended outright, with Chrome running: no Chrome of it left
//   (Unix: its watcher; Windows: its job object).
//
//   MCP_APPS_CLI_HELPER=<binary> node smoke-check.mjs
//
// Prints PASS or FAIL per check; exits 1 on a failure. Needs Chrome (or
// MCP_APPS_CLI_CHROME) and the helper's packages (npm ci in ../mod/helper)
// for the MCP SDK this file's server uses.

import { execFileSync } from "node:child_process";
import { spawn } from "./answer-checks.mjs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HELPER = path.join(HERE, "..", "mod", "helper");
const sdk = (p) => pathToFileURL(path.join(HELPER, "node_modules", "@modelcontextprotocol", "sdk", "dist", "esm", p)).href;
const { McpServer } = await import(sdk("server/mcp.js"));
const { StreamableHTTPServerTransport } = await import(sdk("server/streamableHttp.js"));

const APP = `<!doctype html><html><body style="margin:0;font:16px sans-serif;background:#fff"><h1>Smoke</h1><p>a view</p></body></html>`;
// Says in its text what it got: the tool result, then the answer to each request it makes.
const CALLS = `<!doctype html><html><body style="margin:0;font:16px sans-serif;background:#fff"><input value="one two" style="border:0;outline:0;background:none"><h1>Calls</h1><script>
const HALF = "party \\u{1F389}".slice(0, 7);
let last = 0;
const waiting = {};
const send = (m) => parent.postMessage({ jsonrpc: "2.0", ...m }, "*");
const line = (text) => document.body.append(Object.assign(document.createElement("p"), { textContent: text }));
const ask = (method, params) => new Promise((done) => { waiting[++last] = done; send({ id: last, method, params }); });
const answer = ({ result, error }) => (error ? "error " + error.code : result.content[0].text);
addEventListener("message", ({ data: m }) => {
  if (m.method === "ui/notifications/tool-result") line("result " + m.params.content[0].text.length);
  if (!m.method && waiting[m.id]) waiting[m.id](m);
});
(async () => {
  await ask("ui/initialize", { protocolVersion: "2026-01-26", appInfo: { name: "calls", version: "1" }, appCapabilities: {} });
  send({ method: "ui/notifications/initialized" });
  line("typed " + HALF + ".");
  line("refresh " + answer(await ask("tools/call", { name: "refresh", arguments: { text: "whole" } })));
  line("half " + answer(await ask("tools/call", { name: "refresh", arguments: { text: HALF } })));
  line("app-only " + answer(await ask("tools/call", { name: "app-only", arguments: {} })));
})();
</script></body></html>`;
const ui = (uri) => ({ inputSchema: {}, _meta: { ui: { resourceUri: uri } } });
const text = (value) => async () => ({ content: [{ type: "text", text: value }] });
let emptied = false; // from then on, a read of ui://smoke/app has no content
function mcpServer() {
  const server = new McpServer({ name: "smoke", version: "1.0.0" });
  server.registerTool("show", { description: "Has a UI", ...ui("ui://smoke/app") }, text("ok"));
  server.registerTool("calls", { description: "Has a UI that calls tools", ...ui("ui://smoke/calls") }, text("ok"));
  server.registerTool("empty", { description: "Its UI has no content", ...ui("ui://smoke/empty") }, text("ok"));
  server.registerTool("refresh", { description: "A tool" }, text("by the server"));
  server.registerTool("app-only", { description: "For apps", _meta: { ui: { visibility: ["app"] } } }, text("by the server"));
  for (const [name, html] of [["app", APP], ["calls", CALLS], ["empty"]]) {
    const uri = `ui://smoke/${name}`;
    server.registerResource(name, uri, { mimeType: "text/html;profile=mcp-app" }, async () => ({
      contents: html && !(emptied && name === "app") ? [{ uri, mimeType: "text/html;profile=mcp-app", text: html }] : [],
    }));
  }
  return server;
}
const mcp = http.createServer(async (req, res) => {
  const server = mcpServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => void transport.close());
  await server.connect(transport);
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => void transport.handleRequest(req, res, body ? JSON.parse(body) : undefined));
});
await new Promise((r) => mcp.listen(0, "127.0.0.1", r));
const config = JSON.stringify({ mcpServers: { smoke: { type: "http", url: `http://127.0.0.1:${mcp.address().port}/mcp` } } });

let failed = 0;
const check = (label, ok, got) => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${got === undefined ? "" : `: ${got}`}`);
};

const [cmd, args] = process.env.MCP_APPS_CLI_HELPER
  ? [process.env.MCP_APPS_CLI_HELPER, ["--mcp-config", config]]
  : [process.execPath, [path.join(HELPER, "helper.mjs"), "--mcp-config", config]];
console.log(`helper: ${process.env.MCP_APPS_CLI_HELPER ? path.basename(process.env.MCP_APPS_CLI_HELPER) : "helper.mjs (Node)"} on ${process.platform}-${process.arch}`);
// Full colour: cell frames carry their text as styled rows, which the check reads.
const helper = spawn(cmd, args, { env: { ...process.env, TERM_PROGRAM: "Apple_Terminal", COLORTERM: "truecolor", MCP_APPS_CLI_CHROME_IDLE_S: "0" }, stdio: ["pipe", "pipe", "pipe"] });
let stderr = "";
helper.stderr.on("data", (d) => (stderr += d));
const frames = [];
let buf = "";
const exited = new Promise((r) => helper.on("exit", r));
const ready = await Promise.race([
  new Promise((resolve) =>
    helper.stdout.on("data", (d) => {
      buf += d;
      let k;
      while ((k = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, k);
        buf = buf.slice(k + 1);
        let m;
        try { m = JSON.parse(line); } catch { continue; }
        if (m.type === "ready") resolve(m);
        if (m.type === "frame") frames.push(m);
        // What the mod does: allows the call, and has Claude Code run it.
        if (m.type === "request") {
          const result = m.method === "tools/call" ? { content: [{ type: "text", text: "by Claude Code" }] } : { allow: true, epoch: 0 };
          void post("/reply", { id: m.id, gen: m.gen, result });
        }
      }
    }),
  ),
  exited.then(() => null),
  new Promise((r) => setTimeout(() => r(null), 30_000)),
]);
check("ready line with a token", ready && /^[0-9a-f]{64}$/.test(ready.token ?? "") && (ready.socket || ready.url), ready ? (ready.socket ? "socket" : ready.url) : `none; stderr: ${stderr.slice(-500)}`);
if (!ready) process.exit(1);

const post = (route, body, token = ready.token) =>
  new Promise((resolve) => {
    const where = ready.socket ? { socketPath: ready.socket } : { host: "127.0.0.1", port: new URL(ready.url).port };
    const q = http.request({ ...where, path: route, method: "POST", headers: token ? { "x-mcp-apps-cli-token": token } : {} }, (r) => {
      let t = "";
      r.on("data", (c) => (t += c));
      r.on("end", () => {
        let json;
        try { json = JSON.parse(t); } catch { json = t; }
        resolve({ status: r.statusCode, json });
      });
    });
    q.on("error", (e) => resolve({ status: 0, json: String(e) }));
    q.end(JSON.stringify(body ?? {}));
  });

check("a request without the token is refused", (await post("/ping", {}, "")).status === 403);
const ping = await post("/ping");
check("/ping", ping.status === 200 && ping.json.ok === true, JSON.stringify(ping.json));
const found = (await post("/discover", { server: "smoke" })).json;
check("/discover finds the tool's UI", found.ok && found.tools?.show?.resourceUri === "ui://smoke/app", JSON.stringify(found).slice(0, 200));
const warm = await post("/prewarm");
check("Chrome starts", warm.json.ok === true, JSON.stringify(warm.json));
const opened = await post("/open", { viewId: "v", server: "smoke", toolName: "show", toolInput: {}, cols: 60, maxRows: 8, theme: "light", mode: "cells" });
check("a view opens", opened.json.ok === true, JSON.stringify(opened.json));
const until = async (done, ms = 20_000) => {
  const deadline = Date.now() + ms;
  while (!done() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
};
await until(() => frames.some((f) => f.viewId === "v"));
const frame = frames.find((f) => f.viewId === "v")?.frame;
// Rows of styled runs, [text, fg, bg, flags]: a row's text is its runs' joined.
const drawn = (frame) => (frame?.styled ?? []).map((row) => row.map((run) => run[0]).join(""));
const rows = drawn(frame);
const heading = rows.find((row) => row.includes("Smoke"));
check("its first frame is drawn, with the app's text", Boolean(heading), frame ? `${frame.cols}x${frame.rows}: ${JSON.stringify((heading ?? rows.join("|")).trim().slice(0, 60))}` : "no frame");
check("/close", (await post("/close", { viewId: "v" })).json.ok === true);

const half = "party \u{1F389}".slice(0, 7);
const calls = await post("/open", { viewId: "c", server: "smoke", toolName: "calls", toolInput: {}, toolResult: { content: [{ type: "text", text: half }] }, cols: 60, maxRows: 24, theme: "light", mode: "cells" });
check("a view opens with half an emoji in its tool's result", calls.json.ok === true, JSON.stringify(calls.json));
const shown = () => drawn(frames.findLast((f) => f.viewId === "c")?.frame).map((row) => row.trim()).filter((row) => /[a-z]/.test(row));
await until(() => shown().some((row) => row.startsWith("app-only")), calls.json.ok ? 20_000 : 0);
const says = (line) => shown().some((row) => row.startsWith(line));
check("the view gets that result", says("result 7"), shown().join(" | ") || "nothing drawn");
check("text with half an emoji is drawn", says("typed party"));
check("the view's call of a tool goes to Claude Code", says("refresh by Claude Code"));
check("so does one with half an emoji in its arguments", says("half by Claude Code"));
check("its call of an app-only tool goes to the server", says("app-only by the server"));
const empty = await post("/open", { viewId: "e", server: "smoke", toolName: "empty", toolInput: {}, cols: 60, maxRows: 8, theme: "light", mode: "cells" });
check("a UI with no content is refused, with the reason", empty.json.ok === false && /no content/.test(empty.json.error), JSON.stringify(empty.json));
check("and the helper goes on", (await post("/ping")).json.views?.includes("c"));
// A UI read before opens as it was, and is read again behind it.
emptied = true;
await post("/open", { viewId: "a", server: "smoke", toolName: "show", toolInput: {}, cols: 60, maxRows: 8, theme: "light", mode: "cells" });
await new Promise((r) => setTimeout(r, 500));
check("nor does a UI that lost its content end it", (await post("/ping")).json.views?.includes("c"));
if (process.platform === "darwin" && says("Calls")) {
  const input = (event) => post("/input", { viewId: "c", event });
  for (const type of ["down", "up"]) await input({ kind: "pointer", type, x: 15, y: 0, button: "left" });
  await input({ kind: "key", key: "left", ctrl: true });
  await input({ kind: "key", key: "x" });
  await until(() => says("xone two"), 5_000);
  check("Ctrl+Left goes to the start of a field's line", says("xone two"), shown()[0]);
}
await post("/close", { viewId: "c" });
await post("/open", { viewId: "w", server: "smoke", toolName: "show", toolInput: {}, cols: 60, maxRows: 8, theme: "light", mode: "cells" });

// Chrome processes on this helper's profile (its folder is named for its pid).
const marker = `mcp-apps-cli-${helper.pid}.tmp`;
const chromes = () => {
  try {
    const out =
      process.platform === "win32"
        ? execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "Get-CimInstance Win32_Process | ForEach-Object { $_.CommandLine }"], { encoding: "utf8", windowsHide: true })
        : execFileSync("ps", ["-A", "-ww", "-o", "args="], { encoding: "utf8" });
    return out.split(/\r?\n/).filter((l) => l.includes(marker) && /chrom|msedge|brave/i.test(l)).length;
  } catch {
    return -1;
  }
};
const before = chromes();
check("Chrome runs on the helper's own profile", before > 0, `${before} process(es)`);
helper.kill("SIGKILL");
await exited;
let after = before;
for (let i = 0; i < 20 && after > 0; i++) {
  await new Promise((r) => setTimeout(r, 500));
  after = chromes();
}
check("the helper ended outright leaves no Chrome", after === 0, `${after} left`);
mcp.close();
console.log(`smoke: ${failed ? `${failed} failed` : "all passed"} (${os.platform()})`);
process.exit(failed ? 1 : 0);
