var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// ../claude-code/mod/helper/row-frames.mjs
var row_frames_exports = {};
__export(row_frames_exports, {
  decodeRows: () => decodeRows,
  encodeRows: () => encodeRows
});
function sameRow(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const left = a[i], right = b[i];
    if (left[0] !== right[0] || left[1] !== right[1] || left[2] !== right[2] || left[3] !== right[3]) return false;
  }
  return true;
}
function encodeRows(previous, frame, version) {
  const rows = frame.styled ?? frame.lines;
  const state = { cols: frame.cols, rows, version };
  const full = { cols: frame.cols, rows: rows.length, lines: rows };
  if (!previous || previous.cols !== frame.cols || rows.length !== previous.rows.length) return { state, frame: full };
  const changes = [];
  let saved2 = 0;
  for (let i = 0; i < rows.length; i++) {
    if (sameRow(rows[i], previous.rows[i])) {
      for (const run of rows[i]) saved2 += 10 + run[0].length + run[1].length + run[2].length;
    } else changes.push([i, rows[i]]);
  }
  return { state, frame: saved2 > 48 + changes.length * 12 ? { cols: frame.cols, rows: rows.length, base: previous.version, changes } : full };
}
function decodeRows(previous, frame, version) {
  const full = frame.styled ?? frame.lines;
  if (full) return { cols: frame.cols, lines: full, version };
  if (!previous || previous.version !== frame.base || previous.cols !== frame.cols || previous.lines.length !== frame.rows || !Array.isArray(frame.changes)) throw Error("Missing base for MCP App frame.");
  const lines = previous.lines.slice();
  for (const [i, row] of frame.changes) {
    if (!Number.isInteger(i) || i < 0 || i >= lines.length || !Array.isArray(row)) throw Error("Invalid MCP App row.");
    lines[i] = row;
  }
  return { cols: frame.cols, lines, version };
}
var init_row_frames = __esm({
  "../claude-code/mod/helper/row-frames.mjs"() {
    "use strict";
  }
});

// input.ts
import { decodeKittyPrintable, isKeyRelease, parseKey } from "@earendil-works/pi-tui";
function terminalInput(data) {
  if (data.startsWith("\x1B[200~") && data.endsWith("\x1B[201~")) {
    return { text: data.slice(6, -6).replace(/\r\n?/g, "\n") };
  }
  if (isKeyRelease(data)) return;
  const key = parseKey(data);
  const decoded = decodeKittyPrintable(data);
  if (decoded && /[^\x20-\x7e]/.test(decoded) && !/[\x00-\x1f\x7f-\x9f]/.test(decoded)) return { text: decoded };
  if (key) return { key };
  const text = decoded ?? data;
  if (text && !/[\x00-\x1f\x7f-\x9f]/.test(text)) return { text };
}
function rendererKey(name) {
  const parts = name.split("+");
  const base = parts.pop() || "+";
  if (base === "clear") return;
  const shift = parts.includes("shift");
  const key = base === "enter" ? "return" : base === "space" ? " " : base === "pageUp" || base === "pageDown" ? base.toLowerCase() : shift && /^[a-z]$/.test(base) ? base.toUpperCase() : base;
  return { kind: "key", key, shift, ctrl: parts.includes("ctrl"), meta: parts.includes("alt") };
}

// index.ts
import { copyToClipboard, getPackageDir, VERSION } from "@earendil-works/pi-coding-agent";
import { getCapabilities, parseKey as parseKey2, truncateToWidth as truncateToWidth2 } from "@earendil-works/pi-tui";

// ../../events/pi/src/task-output.ts
var viewEvent = "agentpolyfill.pi.task-view.v1";

// ../../events/pi/src/pi-config.ts
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
var isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var strings = (v) => isRecord(v) ? Object.fromEntries(Object.entries(v).filter((e) => typeof e[1] === "string")) : void 0;
var SERVER_NAME = /^[A-Za-z0-9_-]+$/;
var OVERRIDE_KEYS = /* @__PURE__ */ new Set(["enabled", "exposure", "toolExposure"]);
var EXPOSURES = ["codemode", "deferred", "direct", "hidden"];
var EXPOSURE_ALIASES = { "codemode-deferred": "codemode" };
var LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];
var stringRecord = (v) => isRecord(v) && Object.values(v).every((x) => typeof x === "string");
var alias = (v) => typeof v === "string" ? EXPOSURE_ALIASES[v] ?? v : v;
var loopbackRedirect = (v) => {
  if (!URL.canParse(v)) return false;
  const u = new URL(v);
  return u.protocol === "http:" && LOOPBACK.includes(u.hostname) && u.search === "" && u.hash === "";
};
function oauthError(o) {
  if (o === void 0) return void 0;
  if (!isRecord(o)) return "oauth must be an object";
  if (o.clientId !== void 0 && typeof o.clientId !== "string") return "oauth.clientId must be a string";
  if (o.clientSecret !== void 0 && typeof o.clientSecret !== "string") return "oauth.clientSecret must be a string";
  const port = o.callbackPort;
  if (port !== void 0 && (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535)) return "oauth.callbackPort must be a port number";
  if (o.callbackUrl !== void 0) {
    if (typeof o.callbackUrl !== "string" || !loopbackRedirect(o.callbackUrl)) return "oauth.callbackUrl must be an http URI on localhost, 127.0.0.1, or [::1]";
    const urlPort = new URL(o.callbackUrl).port;
    if (urlPort && port !== void 0 && Number(urlPort) !== port) return "oauth.callbackUrl and oauth.callbackPort name different ports";
  }
  if (o.scope !== void 0 && typeof o.scope !== "string") return "oauth.scope must be a string";
  if (o.clientName !== void 0 && (typeof o.clientName !== "string" || !o.clientName.trim())) return "oauth.clientName must be a non-empty string";
  const registration = o.clientRegistration;
  if (registration !== void 0 && registration !== "auto" && registration !== "dcr") {
    if (registration !== "cimd") return 'oauth.clientRegistration must be "auto", "dcr", or "cimd"';
    if (o.clientId !== void 0 || o.clientName !== void 0) return 'oauth.clientRegistration "cimd" cannot be combined with oauth.clientId or oauth.clientName';
    if (typeof o.callbackUrl === "string") {
      const u = new URL(o.callbackUrl);
      if (u.hostname === "[::1]" || u.pathname !== "/callback") return 'oauth.clientRegistration "cimd" requires oauth.callbackUrl on localhost or 127.0.0.1 with path /callback';
    }
  }
  const metadata = o.authServerMetadataUrl;
  if (metadata !== void 0) {
    const u = typeof metadata === "string" && URL.canParse(metadata) ? new URL(metadata) : void 0;
    if (!u || !(u.protocol === "https:" || u.protocol === "http:" && LOOPBACK.includes(u.hostname))) return "oauth.authServerMetadataUrl must be an https URL, or http on localhost";
  }
  return void 0;
}
function entryError(name, v) {
  if (!SERVER_NAME.test(name)) return `invalid server name "${name}"`;
  if (!isRecord(v)) return `server "${name}" must be an object`;
  if (v.enabled !== void 0 && typeof v.enabled !== "boolean") return "enabled must be a boolean";
  if (v.description !== void 0 && typeof v.description !== "string") return "description must be a string";
  if (v.timeout !== void 0 && (typeof v.timeout !== "number" || !(v.timeout > 0))) return "timeout must be a positive number of seconds";
  if (v.type === "sse") return "legacy SSE transport is not supported";
  let fields;
  if (typeof v.url === "string" && (v.type === void 0 || v.type === "http" || v.type === "streamable-http")) {
    if (!URL.canParse(v.url) || !/^https?:$/.test(new URL(v.url).protocol)) fields = "url must be an http or https URL";
    else if (v.headers !== void 0 && !stringRecord(v.headers)) fields = "headers must map names to strings";
    else fields = oauthError(v.oauth);
    if (!fields && v.auth !== void 0) {
      if (!isRecord(v.auth) || typeof v.auth.provider !== "string" || !v.auth.provider) fields = "auth.provider must be a provider name";
      else if (new URL(v.url).protocol !== "https:" && !LOOPBACK.includes(new URL(v.url).hostname)) fields = "auth requires an https URL";
    }
  } else if (typeof v.command === "string" && (v.type === void 0 || v.type === "stdio")) {
    if (v.args !== void 0 && !(Array.isArray(v.args) && v.args.every((a) => typeof a === "string"))) fields = "args must be an array of strings";
    else if (v.env !== void 0 && !stringRecord(v.env)) fields = "env must map names to strings";
    else if (v.cwd !== void 0 && typeof v.cwd !== "string") fields = "cwd must be a string";
  } else return `server "${name}" needs either "command" (stdio) or "url" (streamable HTTP)`;
  if (fields) return `server "${name}": ${fields}`;
  if (v.exposure !== void 0 && !EXPOSURES.includes(v.exposure)) return `server "${name}": exposure must be one of ${EXPOSURES.join(", ")}`;
  if (v.toolExposure !== void 0 && !(isRecord(v.toolExposure) && Object.values(v.toolExposure).every((x) => EXPOSURES.includes(x)))) return `server "${name}": toolExposure must map tool names to exposures`;
  return void 0;
}
var resolvedAliases = (v) => ({
  ...v,
  ...v.exposure !== void 0 ? { exposure: alias(v.exposure) } : {},
  ...isRecord(v.toolExposure) ? { toolExposure: Object.fromEntries(Object.entries(v.toolExposure).map(([k, x]) => [k, alias(x)])) } : {}
});
function piRunsMcp(commands) {
  const mcp = commands.filter((c) => c.name === "mcp");
  return mcp.length > 0 && mcp.every((c) => c.sourceInfo?.path === "builtin:mcp");
}
function agentDir(env = process.env) {
  const set = env.PI_CODING_AGENT_DIR?.trim();
  if (set) return set === "~" ? homedir() : set.startsWith("~/") ? join(homedir(), set.slice(2)) : set;
  return join(env.HOME || homedir(), ".pi", "agent");
}
function readPiEntries(o) {
  const env = o.env ?? process.env;
  const entries = /* @__PURE__ */ new Map();
  const errors = [];
  const read = (path, scope) => {
    if (!existsSync(path)) return;
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, ""));
    } catch {
      errors.push(`${path} is not valid JSON`);
      return;
    }
    if (!isRecord(parsed) || parsed.mcpServers !== void 0 && !isRecord(parsed.mcpServers)) {
      errors.push(`${path}: expected an object with an "mcpServers" object`);
      return;
    }
    for (const [name, value] of Object.entries(parsed.mcpServers ?? {})) {
      const isOverride = isRecord(value) && value.command === void 0 && value.url === void 0 && value.type === void 0;
      if (scope === "project" && isOverride) {
        const base = entries.get(name);
        if (!base || Object.keys(value).some((k) => !OVERRIDE_KEYS.has(k))) continue;
        const merged = resolvedAliases({ ...base.config, ...value });
        const why2 = entryError(name, merged);
        if (why2) errors.push(`${path}: ${why2}`);
        else entries.set(name, { config: merged, source: base.source });
        continue;
      }
      const config = isRecord(value) ? resolvedAliases(value) : value;
      const why = entryError(name, config);
      if (why) {
        errors.push(`${path}: ${why}`);
        continue;
      }
      if ([...entries.keys()].some((other) => other !== name && ns(other) === ns(name))) continue;
      if (scope === "project" && config.auth !== void 0 && typeof config.url === "string") continue;
      entries.set(name, { config, source: path });
    }
  };
  const ns = (n) => n.replace(/-/g, "_");
  read(join(agentDir(env), "mcp.json"), "global");
  if (o.trusted) read(join(o.cwd, ".pi", "mcp.json"), "project");
  for (const r of o.registered ?? []) {
    if (!SERVER_NAME.test(r.name) || !isRecord(r.config)) continue;
    if ([...entries.keys()].some((k) => ns(k) === ns(r.name))) continue;
    entries.set(r.name, { config: r.config, source: "extension" });
  }
  return { entries, errors };
}
var ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*/;
function resolveValue(value, env, runCommand) {
  if (value.startsWith("!")) return runCommand(value.slice(1));
  let out = "";
  for (let i = 0; i < value.length; ) {
    const at = value.indexOf("$", i);
    if (at < 0) {
      out += value.slice(i);
      break;
    }
    out += value.slice(i, at);
    const next = value[at + 1];
    if (next === "$" || next === "!") {
      out += next;
      i = at + 2;
      continue;
    }
    if (next === "{") {
      const end = value.indexOf("}", at + 2);
      if (end < 0) {
        out += "$";
        i = at + 1;
        continue;
      }
      const name = value.slice(at + 2, end);
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
        const v = env[name];
        if (!v) return void 0;
        out += v;
      } else out += value.slice(at, end + 1);
      i = end + 1;
      continue;
    }
    const m = value.slice(at + 1).match(ENV_NAME);
    if (m) {
      const v = env[m[0]];
      if (!v) return void 0;
      out += v;
      i = at + 1 + m[0].length;
      continue;
    }
    out += "$";
    i = at + 1;
  }
  return out;
}
var expandHome = (v) => v === "~" ? homedir() : v.startsWith("~/") ? join(homedir(), v.slice(2)) : v;
function parseEntry(name, v, o) {
  if (v.enabled === false) return { skip: "it is turned off in Pi (enabled: false)" };
  if (v.exposure === "hidden") return { skip: 'its exposure in Pi is "hidden"' };
  const missing = (what) => ({ skip: `${what} could not be resolved (a variable it names is not set, or its command failed)` });
  const http = typeof v.url === "string" && (v.type === void 0 || v.type === "http" || v.type === "streamable-http");
  const stdio = !http && typeof v.command === "string" && (v.type === void 0 || v.type === "stdio");
  if (stdio) {
    const args = Array.isArray(v.args) ? v.args.filter((a) => typeof a === "string").map(expandHome) : [];
    const env = {};
    for (const [k, raw] of Object.entries(strings(v.env) ?? {})) {
      const r = resolveValue(raw, o.env, o.runCommand);
      if (r === void 0) return missing(`its env value ${k}`);
      env[k] = r;
    }
    const cwd = typeof v.cwd === "string" && v.cwd ? isAbsolute(expandHome(v.cwd)) ? expandHome(v.cwd) : resolve(o.cwd, v.cwd) : o.cwd;
    return { command: expandHome(v.command), args, env: Object.keys(env).length ? env : void 0, cwd };
  }
  if (http) {
    if (isRecord(v.oauth)) return { skip: "it signs in through Pi (an oauth setting), and this extension has no access to Pi's sign-in" };
    if (isRecord(v.auth)) return { skip: "its token comes from a Pi provider sign-in (auth.provider), which this extension has no access to" };
    const headers = {};
    for (const [k, raw] of Object.entries(strings(v.headers) ?? {})) {
      const r = resolveValue(raw, o.env, o.runCommand);
      if (r === void 0) return missing(`its header ${k}`);
      headers[k] = r;
    }
    return { url: v.url, headers: Object.keys(headers).length ? headers : void 0 };
  }
  return void 0;
}

// ../../events/pi/src/bundle-kit/family.ts
var inventoryChannel = (family) => "agentpolyfill." + family.key + ".pi.inventory.v1";
var fullChannel = (family) => "agentpolyfill." + family.key + ".pi.full.v1";
function announceFull(pi, family) {
  pi.events.on(inventoryChannel(family), (scan) => {
    scan.full = true;
  });
  const arrival = {};
  pi.events.emit(fullChannel(family), arrival);
  return arrival;
}

// ../../events/core/src/bundle/object.ts
function plainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype === null || prototype === Object.prototype) return true;
  const constructor = Object.getOwnPropertyDescriptor(prototype, "constructor")?.value;
  return Object.getPrototypeOf(prototype) === null && typeof constructor === "function" && constructor.prototype === prototype && Function.prototype.toString.call(constructor) === Function.prototype.toString.call(Object);
}

// ../../events/core/src/bundle/family.ts
function defineFamily(value) {
  if (!plainObject(value)) throw Error("Expected a family object with an id.");
  function field(name, input, pattern) {
    if (typeof input !== "string" || !pattern.test(input)) throw Error("Invalid family " + name + ".");
    return input;
  }
  const token = /^[a-z][a-z0-9-]{0,31}$/;
  const plugin = /^[a-z0-9][a-z0-9._-]{0,63}$/;
  const id = field("id", value.id, token);
  const key = field("key", value.key, token);
  const label = field("label", value.label, /^[ -~]{1,32}$/);
  const full = field("full", value.full, plugin);
  const variable = /^[A-Z][A-Z0-9_]{0,63}$/;
  const off = field("off", value.off, variable);
  const aliases = value.offAliases ?? [];
  if (!Array.isArray(aliases) || aliases.length > 4) throw Error("Invalid family offAliases.");
  const offAliases = Object.freeze(aliases.map((alias2) => field("offAliases", alias2, variable)));
  const marker = field("marker", value.marker, plugin);
  const { askDefault, names } = value;
  if (typeof askDefault !== "boolean") throw Error("Invalid family askDefault.");
  if (!plainObject(names)) throw Error("Invalid family names.");
  const folders = Object.entries(names).map(([key2, folder]) => {
    if (typeof folder !== "string" || !folder || new RegExp("\\\\|\\.\\.|\\p{Cc}|^\\/|\\/$|\\/\\/", "u").test(folder)) throw Error("Invalid family names.");
    return [key2, folder];
  });
  return Object.freeze({ id, key, label, full, off, offAliases, marker, askDefault, names: Object.freeze(Object.fromEntries(folders)) });
}

// src/family.ts
var appsFamily = defineFamily({
  id: "apps",
  key: "apps",
  label: "Apps",
  full: "agentpolyfill-pi-apps",
  off: "MCP_APPS_OFF",
  marker: "mcp-apps-pi",
  askDefault: false,
  names: { copy: "vendor/apps", choices: "agentpolyfill-pi-apps-choices", state: "agentpolyfill-pi-apps/bundled" }
});

// native.mjs
import { isDeepStrictEqual } from "node:util";
import { AsyncLocalStorage } from "node:async_hooks";
var bridgeKey = "agentpolyfill.pi.apps.native.v2";
var results = /* @__PURE__ */ new WeakMap();
var catalogs = /* @__PURE__ */ new WeakMap();
var catalogListeners = /* @__PURE__ */ new WeakMap();
var dispatch = new AsyncLocalStorage();
function modelVisible(tool) {
  const v = tool._meta?.ui?.visibility;
  return v === void 0 || Array.isArray(v) && v.includes("model");
}
function appVisible(tool) {
  const v = tool?._meta?.ui?.visibility;
  return tool && (v === void 0 || Array.isArray(v) && v.includes("app"));
}
function resourceUri(tool) {
  return tool?._meta?.ui?.resourceUri ?? tool?._meta?.["ui/resourceUri"];
}
function definition(client, name) {
  return catalogs.get(client)?.find((tool) => tool.name === name);
}
function checkDispatch(owner, client, name, args) {
  const expected = dispatch.getStore();
  if (expected && (!expected.current() || expected.client !== client || expected.owner !== owner || expected.name !== name || !isDeepStrictEqual(expected.args, args))) throw Error("The approved Pi tool or connection changed.");
}
var nativeBridge = {
  interactive: false,
  started: (
    /** @type {((receipt: ReturnType<typeof bind>) => void) | undefined} */
    void 0
  ),
  connected(owner, client) {
    if (!Object.hasOwn(this, "servers")) this.servers = /* @__PURE__ */ new Map();
    const previous = this.servers.get(owner.entry.name);
    if (previous?.owner.deref() === owner && previous.client.deref() === client) return;
    this.servers.set(owner.entry.name, { owner: new WeakRef(owner), client: new WeakRef(client) });
  },
  // Bind an already completed task to Pi's live catalog. Never replay the originating call.
  completed(server, name, uri, args, result) {
    const record = this.servers?.get(server);
    const owner = record?.owner.deref(), client = record?.client.deref();
    if (!this.interactive || !owner || !client) return;
    const tool = definition(client, name);
    if (!tool || !modelVisible(tool) || resourceUri(tool) !== uri || !uri?.startsWith("ui://")) return;
    const owns = (active) => {
      if (this.servers?.get(server) !== record || this.owns && !this.owns(active)) return false;
      const live = definition(client, name);
      const config = active.entry.config;
      return !!live && modelVisible(live) && (Object.hasOwn(config.toolExposure ?? {}, name) ? config.toolExposure[name] : config.exposure) !== "hidden";
    };
    const receipt = bind({
      openTool: this.openTool,
      owns,
      owner,
      client,
      name,
      tool,
      args,
      state: { result },
      outcome: Promise.resolve({ result }),
      nested: false
    });
    if (receipt.current()) return receipt;
  },
  capabilities() {
    return this.interactive ? { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } } } : {};
  },
  catalog(client, tools) {
    catalogs.set(client, tools);
    for (const listener of catalogListeners.get(client) ?? []) listener();
    return tools.filter(modelVisible);
  },
  async call(owner, client, name, args, options) {
    const expected = dispatch.getStore();
    if (expected && (expected.client !== client || expected.owner !== owner || expected.name !== name || !isDeepStrictEqual(expected.args, args) || !appVisible(definition(client, name)) || !isDeepStrictEqual(expected.record, definition(client, name)))) throw Error("The approved Pi tool or connection changed.");
    const tool = definition(client, name);
    const uri = resourceUri(tool);
    if (!this.interactive || !expected && (typeof uri !== "string" || !uri.startsWith("ui://"))) {
      return client.callTool(name, args, options);
    }
    const outcome = Promise.withResolvers();
    const state = { result: void 0 };
    const receipt = bind({ openTool: this.openTool, owns: this.owns, owner, client, name, tool, args, state, outcome: outcome.promise, nested: Boolean(expected) });
    if (!expected) {
      try {
        this.started?.(receipt);
      } catch {
      }
    }
    try {
      const result = await client.callTool(name, args, options);
      state.result = result;
      outcome.resolve({ result });
      const content = [...result.content];
      results.set(content, receipt);
      return { content, ...result.isError === void 0 ? {} : { isError: result.isError } };
    } catch (error) {
      outcome.resolve({ cancelled: options?.signal?.aborted ? "The call was cancelled." : "The call did not complete." });
      throw error;
    }
  },
  lookup(content) {
    return results.get(content);
  },
  take(content) {
    const receipt = results.get(content);
    results.delete(content);
    return receipt;
  }
};
function bind({ openTool, owns, owner, client, name, tool, args, state, outcome, nested }) {
  const current = () => (!owns || owns(owner)) && !owner.closed && owner.client === client && client.connectionState === "connected" && resourceUri(definition(client, name)) === resourceUri(tool);
  function check() {
    if (!current()) throw Error("The original Pi MCP connection or app changed. Run the tool again.");
  }
  function reviewed(target, record) {
    check();
    const config = owner.entry.config;
    const live = definition(client, target);
    if (!appVisible(live) || JSON.stringify(live) !== JSON.stringify(record) || (Object.hasOwn(config.toolExposure ?? {}, target) ? config.toolExposure[target] : config.exposure) === "hidden") {
      throw Error("Pi does not grant this app access to the requested tool.");
    }
  }
  return {
    server: owner.entry.name,
    name,
    args,
    get result() {
      return state.result;
    },
    outcome,
    tool,
    current,
    nested,
    matchesConfig: (config, trusted) => (owner.entry.scope !== "project" || trusted) && isDeepStrictEqual(owner.entry.config, config),
    hasResources: Boolean(client.serverCapabilities?.resources),
    hasPrompts: Boolean(client.serverCapabilities?.prompts),
    changes: Object.fromEntries(["tools", "resources", "prompts"].map((key) => [key, Boolean(client.serverCapabilities?.[key]?.listChanged)])),
    subscribe(callback, revoke) {
      const toolsChanged = () => {
        if (!current()) revoke();
        else if (client.serverCapabilities?.tools?.listChanged) callback("tools");
      };
      const listeners = catalogListeners.get(client) ?? /* @__PURE__ */ new Set();
      catalogListeners.set(client, listeners);
      listeners.add(toolsChanged);
      const remove = ["resources", "prompts"].filter((key) => client.serverCapabilities?.[key]?.listChanged).map((key) => client.onNotification("notifications/" + key + "/list_changed", () => {
        if (current()) callback(key);
      }));
      remove.push(client.onClose(revoke), () => listeners.delete(toolsChanged));
      return () => remove.forEach((stop) => stop());
    },
    definition(target) {
      check();
      return definition(client, target);
    },
    async resource(method, params, signal) {
      check();
      const options = { signal };
      if (method === "prompts/list" && client.serverCapabilities?.prompts) return client.request(method, params, options);
      if (method === "tools/list") return { tools: (catalogs.get(client) ?? []).filter(appVisible).filter((tool2) => (owner.entry.config.toolExposure?.[tool2.name] ?? owner.entry.config.exposure) !== "hidden") };
      if (!client.serverCapabilities?.resources) throw Error("The original server has no resources capability.");
      if (method === "resources/read") return client.readResource(params.uri, options);
      if (method === "resources/list") return client.listResourcesPage(params.cursor, options);
      if (method === "resources/templates/list") return client.listResourceTemplatesPage(params.cursor, options);
      throw Error("Unsupported Pi resource request.");
    },
    async toolCall(record, args2, signal, runPiTool) {
      const target = record.name;
      reviewed(target, record);
      if (!modelVisible(record)) return client.callTool(target, args2, { signal });
      if (!runPiTool) throw Error("Open the view with " + (openTool ?? "open_mcp_app") + " to use Pi tool permissions.");
      return dispatch.run({ current, owner, client, name: target, args: args2, record }, () => runPiTool(target, args2));
    }
  };
}

// visibility.mjs
import { createHash } from "node:crypto";
import { readFileSync as readFileSync2, realpathSync } from "node:fs";
import * as nodeModule from "node:module";
import { join as join2 } from "node:path";
import { pathToFileURL } from "node:url";

// routing.mjs
var routingKey = "agentpolyfill.pi.apps.routing.v1";
function createRouter(full = nativeBridge) {
  const groups = /* @__PURE__ */ new Set();
  const connections = /* @__PURE__ */ new Map();
  const refs = /* @__PURE__ */ new WeakMap();
  const collected = new FinalizationRegistry((ref) => connections.delete(ref));
  let pending;
  function select(owner) {
    if (full.started || full.interactive) return full;
    if (owner.entry.scope === "extension") {
      for (const group of groups) if (group.owns(owner)) return group;
    }
  }
  const mode = (bridge) => bridge ? bridge.interactive ? "viewer" : "catalog" : "native";
  function changed() {
    if (pending) return;
    pending = setImmediate(() => {
      pending = void 0;
      for (const [ref, previous] of connections) {
        const owner = ref.deref();
        if (!owner || owner.closed) {
          connections.delete(ref);
          continue;
        }
        if (mode(select(owner)) !== previous) {
          connections.delete(ref);
          void owner.reconnect().catch(() => {
          });
        }
      }
    });
  }
  return {
    full,
    changed,
    add(owns) {
      const bridge = Object.create(nativeBridge);
      bridge.owns = (owner) => groups.has(bridge) && owns(owner);
      groups.add(bridge);
      changed();
      return { bridge, stop() {
        groups.delete(bridge);
        changed();
      } };
    },
    capabilities(owner) {
      const bridge = select(owner);
      let ref = refs.get(owner);
      if (!ref) {
        ref = new WeakRef(owner);
        collected.register(owner, ref);
        refs.set(owner, ref);
      }
      connections.set(ref, mode(bridge));
      return bridge?.capabilities() ?? {};
    },
    catalog(owner, client, tools) {
      const bridge = select(owner);
      if (bridge) bridge.connected?.(owner, client);
      return bridge?.catalog(client, tools) ?? tools;
    },
    call(owner, client, name, args, options) {
      checkDispatch(owner, client, name, args);
      const bridge = select(owner);
      return bridge ? bridge.call(owner, client, name, args, options) : client.callTool(name, args, options);
    }
  };
}

// visibility.mjs
var releases = {
  "1.6.0": ["chunk-E6LJTZYC.js", "6129fa4537b28cfdc0669052d6f69d8b3563b52adc8c55132409ae3b3dbb7f97"],
  "1.6.1": ["chunk-VUZTGLGT.js", "2451dad9d2a61442579015572f103f5efc53bbcdf33586fa09ee278a19944f84"],
  "1.7.0": ["chunk-AIIDHDL2.js", "8ad9373ed0be3750ba4326f0f91b3eba9160f7784cded40839bbcc3ccc4316bd"]
};
var sourceDigest = "1ed03790749c1c494f6ff3891652a4ad895cb25bf2ad4ed61202837c5e3055fb";
var installed = /* @__PURE__ */ Symbol.for("agentpolyfill.pi.apps.model-catalog.v1");
function protectModelCatalog(packageDir, version) {
  install(packageDir, version);
  return globalThis[Symbol.for(bridgeKey)];
}
function refreshNativeConnections() {
  globalThis[Symbol.for(routingKey)]?.changed();
}
function install(packageDir, version) {
  if (!Object.hasOwn(releases, version) || !nodeModule.registerHooks) {
    throw new Error(`Pi Apps needs a supported Node build of Pi (${Object.keys(releases).join(", ")}).`);
  }
  const root = realpathSync(packageDir);
  const entry = realpathSync(process.argv[1]);
  const [chunk, bundleDigest] = releases[version];
  const bundled = entry === join2(root, "dist/bundle/cli.js") || entry === join2(root, "dist/bundle/rpc-entry.js");
  if (!bundled && entry !== join2(root, "dist/cli.js")) throw new Error("Pi Apps cannot verify this Pi entry point.");
  const path = bundled ? join2(root, "dist/bundle/chunks", chunk) : join2(root, "dist/extensions/mcp/runtime.js");
  const url = pathToFileURL(path).href;
  const known = globalThis[installed] ??= /* @__PURE__ */ new Set();
  if (known.has(url)) return;
  const source = readFileSync2(path);
  if (createHash("sha256").update(source).digest("hex") !== (bundled ? bundleDigest : sourceDigest)) {
    throw new Error("Pi Apps does not recognize this MCP runtime build.");
  }
  const ref = "globalThis[Symbol.for(" + JSON.stringify(routingKey) + ")]";
  const runtime = source.toString("utf8");
  const lookup = "await client.listTools()";
  const parts = runtime.split(lookup);
  if (parts.length !== 3) throw new Error("Pi Apps could not verify the native tool catalog.");
  let transformed = parts.join(ref + ".catalog(this,client, " + lookup + ")");
  const timeout = bundled ? "requestTimeoutMs:this.timeoutMs" : "requestTimeoutMs: this.timeoutMs";
  const nativeCall = "client.callTool(name, args, options)";
  const call = bundled ? nativeCall.replaceAll(" ", "") : nativeCall;
  if (runtime.split(timeout).length !== 2 || runtime.split(call).length !== 2) throw Error("Pi MCP connection could not be verified.");
  transformed = transformed.replace(timeout, "capabilities:" + ref + ".capabilities(this)," + timeout).replace(call, ref + ".call(this,client,name,args,options)");
  let applied = false;
  const hook = nodeModule.registerHooks({ load(id, context, next) {
    const loaded = next(id, context);
    if (id !== url || !loaded.source || !source.equals(Buffer.from(loaded.source))) return loaded;
    applied = true;
    return { ...loaded, source: transformed };
  } });
  try {
    nodeModule.createRequire(import.meta.url)(path);
    if (!applied) throw new Error("Restart Pi to enable MCP Apps tool visibility.");
    const full = globalThis[Symbol.for(bridgeKey)] ??= nativeBridge;
    globalThis[Symbol.for(routingKey)] ??= createRouter(full);
    known.add(url);
  } finally {
    hook.deregister();
  }
}

// policy.mjs
function reviewMessage(server, tool, csp, review = {}) {
  const destinations = [...new Set(Object.values(csp).flat().filter((source) => source !== "blob:"))].sort();
  const quoted = (value) => JSON.stringify(value);
  const lines = [
    "Share the original input and result of " + quoted(tool) + " with its app?",
    "The app can list and read resources from " + quoted(server) + ".",
    "Chat messages, model context, tool calls, opening links and downloads each ask for approval.",
    ...review.clipboard ? ["This app requests permission to copy text after you approve it."] : [],
    ...review.warnings ?? [],
    ...csp.frameDomains?.includes("blob:") ? ["The app can create embedded pages from its own data."] : [],
    destinations.length ? "External destinations: " + destinations.map(quoted).join(", ") : "External destinations: none."
  ];
  const message = lines.join("\n");
  if (message.length > 3e3 || /[\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/u.test(message)) {
    throw new Error("Pi cannot display the complete access request for this app.");
  }
  return message;
}

// surface.ts
import {
  allocateImageId,
  getPngDimensions,
  renderImage,
  truncateToWidth,
  visibleWidth
} from "@earendil-works/pi-tui";
function color(hex, code) {
  if (!/^#[a-f0-9]{6}$/i.test(hex)) return "";
  const rgb = parseInt(hex.slice(1), 16);
  return "\x1B[" + code + ";2;" + (rgb >> 16) + ";" + (rgb >> 8 & 255) + ";" + (rgb & 255) + "m";
}
function cellRowWidth(text) {
  if (/[^\x20-\x7e\u2500-\u259f\u2800-\u28ff\u{1fb00}-\u{1fb3b}]/u.test(text)) return visibleWidth(text);
  let columns = 0;
  for (const _ of text) columns++;
  return columns;
}
var AppSurface = class {
  cells = ["Opening MCP App\u2026"];
  cellWidth = 0;
  encoded = /* @__PURE__ */ new WeakMap();
  picture;
  frame;
  drawn;
  imageLines;
  held;
  imageId;
  protocol;
  send;
  constructor(protocol, send) {
    this.protocol = protocol;
    this.send = send;
    if (protocol === "kitty") this.imageId = allocateImageId();
  }
  setImage(png, grid) {
    const dimensions = getPngDimensions(png.slice(0, 32));
    if (!dimensions) return;
    this.picture = { png, dimensions };
    this.frame = grid;
    this.invalidate();
  }
  setCells(frame, cols) {
    this.cellWidth = 0;
    this.cells = frame.map((line) => {
      const cached = this.encoded.get(line);
      if (cached) {
        this.cellWidth = Math.max(this.cellWidth, cached.width);
        return cached.row;
      }
      let row = "", plain = "", foreground = "", background = "", attributes = 0;
      for (const [text, fg, bg, flags = 0] of line) {
        if (flags !== attributes) {
          if ((flags ^ attributes) & 5) {
            row += "\x1B[22m";
            if (flags & 1) row += "\x1B[1m";
            if (flags & 4) row += "\x1B[2m";
          }
          if ((flags ^ attributes) & 2) row += flags & 2 ? "\x1B[7m" : "\x1B[27m";
          attributes = flags;
        }
        if (fg !== foreground) row += color(fg, 38) || "\x1B[39m";
        if (bg !== background) row += color(bg, 48) || "\x1B[49m";
        foreground = fg;
        background = bg;
        const glyphs = text.replace(/[\x00-\x1f\x7f-\x9f]/g, "");
        row += glyphs;
        plain += glyphs;
      }
      const width = cellRowWidth(plain);
      this.cellWidth = Math.max(this.cellWidth, width);
      row += "\x1B[0m";
      this.encoded.set(line, { width, row });
      return row;
    });
    this.frame = { cols, rows: frame.length };
  }
  invalidate() {
    this.imageLines = void 0;
  }
  render(width, height) {
    if (this.picture && this.protocol && this.frame) {
      if (this.imageLines?.width === width && this.imageLines.height === height) return this.imageLines.lines;
      const image = renderImage(this.picture.png, this.picture.dimensions, {
        maxWidthCells: Math.max(1, width - 2),
        maxHeightCells: height,
        moveCursor: false,
        imageId: this.imageId
      });
      if (image) {
        this.drawn = {
          box: { cols: image.columns, rows: image.rows },
          scaleX: this.frame.cols / image.columns,
          scaleY: this.frame.rows / image.rows
        };
        const lines = Array(image.rows).fill("");
        if (this.protocol === "iterm2") {
          const up = image.rows > 1 ? "\x1B[" + (image.rows - 1) + "A" : "";
          lines[image.rows - 1] = up + image.sequence;
        } else lines[0] = image.sequence;
        this.imageLines = { width, height, lines };
        return lines;
      }
    }
    this.drawn = this.frame && {
      box: { cols: Math.min(width, this.frame.cols), rows: Math.min(height, this.frame.rows) },
      scaleX: 1,
      scaleY: 1
    };
    const rows = this.cells.slice(0, height);
    return this.frame && width >= this.cellWidth ? rows : rows.map((line) => truncateToWidth(line, width));
  }
  handleMouse(event) {
    if (!this.drawn) return;
    const { box, scaleX, scaleY } = this.drawn;
    const inside = event.x >= 0 && event.x < box.cols && event.y >= 0 && event.y < box.rows;
    if (!inside && !(this.held && (event.type === "drag" || event.type === "release"))) return;
    const fine = {
      x: (event.x + 0.5) * scaleX,
      y: (event.y + 0.5) * scaleY
    };
    const move = () => this.send({ kind: "pointer", type: "move", fine, button: this.held });
    switch (event.type) {
      case "press":
        if (event.button === "none" || this.held) return;
        this.held = event.button;
        this.send({ kind: "pointer", type: "down", fine, button: this.held });
        return { capture: true, render: false };
      case "release":
        if (!this.held) return;
        this.send({ kind: "pointer", type: "up", fine, button: this.held });
        this.held = void 0;
        break;
      case "move":
      case "drag":
        move();
        break;
      case "wheel":
        move();
        if (event.wheelDelta) this.send({ kind: "wheel", by: Math.sign(event.wheelDelta) });
        break;
      case "click":
        break;
    }
    return { handled: true, render: false };
  }
};

// index.ts
import { randomUUID as randomUUID2 } from "node:crypto";

// actions.mjs
import { execFile } from "node:child_process";
import { promisify } from "node:util";
var exec = promisify(execFile);
async function openBrowser(url) {
  const [command, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["rundll32.exe", ["url.dll,FileProtocolHandler", url]] : ["xdg-open", [url]];
  await exec(command, args, { timeout: 15e3, cwd: process.platform === "win32" ? void 0 : "/" });
}
function reviewText(value, host = "Pi") {
  if (typeof value !== "string" || value.length > 8e3 || /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/u.test(value)) {
    throw Error(host + " cannot show this request in full.");
  }
  return value;
}
function hostActions({ confirm, send, setContext, display, copy, inspectImage, launch = openBrowser, host = "Pi" }) {
  let reviewing = false;
  async function approve(title, text) {
    if (reviewing) throw Error("Another app request is waiting for review.");
    reviewing = true;
    try {
      return await confirm(title, reviewText(text, host));
    } finally {
      reviewing = false;
    }
  }
  async function request(method, params) {
    switch (method) {
      case "ui/request-display-mode":
        return { mode: await display(params.mode) };
      case "ui/open-link": {
        const raw = reviewText(params.url, host);
        const url = new URL(raw);
        if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || !await approve("Open link in your browser?", url.href)) throw Error("Link declined.");
        await launch(url.href);
        return {};
      }
      case "ui/message":
      case "ui/update-model-context": {
        const message = method === "ui/message";
        const blocks = params.content ?? [];
        if (message && params.role !== "user" || !Array.isArray(blocks)) throw Error("Unsupported " + host + " message.");
        const content = [], labels = [];
        for (const block of blocks) {
          if (block?.type === "text") {
            const text2 = reviewText(block.text, host);
            content.push({ type: "text", text: text2 });
            labels.push(text2);
          } else if (block?.type === "image" && inspectImage && Array.isArray(block.cells)) {
            if (reviewing) throw Error("Another app request is waiting for review.");
            reviewing = true;
            try {
              if (!await inspectImage(block)) throw Error("Image declined.");
            } finally {
              reviewing = false;
            }
            content.push({ type: "image", data: block.data, mimeType: "image/png" });
            labels.push("[Reviewed image]");
          } else throw Error(host + " cannot review this content type.");
        }
        if (!message && params.structuredContent !== void 0) {
          const text2 = reviewText(JSON.stringify(params.structuredContent), host);
          content.push({ type: "text", text: text2 });
          labels.push(text2);
        }
        const text = labels.join("\n");
        if (message && !text.trim()) throw Error("The app message is empty.");
        if (!await approve(message ? "Send this message to " + host + "?" : "Use this app context in future turns?", text || "Clear previous app context")) {
          throw Error("App request declined.");
        }
        const value = content.some((b) => b.type === "image") ? content : text;
        if (message) send(value);
        else setContext(value);
        return {};
      }
      case "ui/copy":
        if (!await approve("Copy app text to your clipboard?", params.text)) throw Error("Copy declined.");
        await copy(params.text);
        return {};
      case "ui/allow-download":
        return { allow: await approve("Save to your Downloads folder?", params.files.map((f) => f.name + " (" + f.size + " bytes)").join("\n")) };
      default:
        throw Error("Unsupported " + host + " host request.");
    }
  }
  return { request, approve };
}

// renderer.mjs
import { spawn } from "node:child_process";
import { createRequire as createRequire2 } from "node:module";
import { existsSync as existsSync2 } from "node:fs";
import { dirname, join as join3 } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
function defaultHelper() {
  const source = fileURLToPath(new URL("../claude-code/mod/helper/helper.mjs", import.meta.url));
  if (existsSync2(source) && !rendererSetupMessage(source)) return source;
  const portable = fileURLToPath(new URL("./bundle/renderer/helper.mjs", import.meta.url));
  return existsSync2(portable) && existsSync2(join3(dirname(portable), "playwright/index.mjs")) ? portable : source;
}
function rendererSetupMessage(helper = defaultHelper()) {
  if (existsSync2(join3(dirname(helper), "playwright/index.mjs")) && existsSync2(helper)) return;
  const resolve2 = createRequire2(helper).resolve;
  try {
    if (!existsSync2(helper)) return `Reinstall the Pi package to restore the Apps viewer. For a source checkout, restore ${helper} and run npm ci --omit=dev --ignore-scripts in its directory.`;
    resolve2("@modelcontextprotocol/sdk/client/index.js");
    resolve2("playwright-core");
    return void 0;
  } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") throw error;
    return `To enable MCP Apps, open ${dirname(helper)}, run npm ci --omit=dev --ignore-scripts, then restart Pi.`;
  }
}
function originalMcpResult(result) {
  const wrapped = result.structuredContent;
  const mcp = Array.isArray(wrapped?.content) ? wrapped : result;
  return { content: mcp.content, structuredContent: mcp.structuredContent, isError: mcp.isError };
}
async function openRenderer({ helper = defaultHelper(), nodeExecutable = process.execPath, userAgent = "Pi (AgentPolyfill)", onChild = void 0, server, config, tool, input, result, cwd, cols, rows, onFrame, onImage, onTool, allowTool, confirmOpen, signal: callerSignal, native, kittyGraphics = false, trueColor = void 0, onRequest = void 0, theme = void 0, modes = void 0, modelContext = true, images = false, hover = false, audit = void 0, onLog = void 0, isCurrent = () => true, canNotifyCancellation = isCurrent }) {
  const { decodeRows: decodeRows2 } = await Promise.resolve().then(() => (init_row_frames(), row_frames_exports));
  const lifetime = new AbortController();
  const signal = callerSignal ? AbortSignal.any([callerSignal, lifetime.signal]) : lifetime.signal;
  signal.throwIfAborted();
  const runtimeEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(PATH|HOME|USERPROFILE|TMP|TEMP|TMPDIR|LANG|LC_.*|TZ|TERM|TERM_PROGRAM|TERM_PROGRAM_VERSION|KITTY_WINDOW_ID|GHOSTTY_RESOURCES_DIR|COLORTERM|COLORFGBG|DISPLAY|WAYLAND_DISPLAY|XDG_(RUNTIME|CONFIG|CACHE)_HOME|XDG_RUNTIME_DIR|SYSTEMROOT|WINDIR|LOCALAPPDATA|APPDATA|PROGRAMFILES.*|PROGRAMDATA|MCP_APPS_CLI_.*)$/i.test(key)));
  const child = spawn(nodeExecutable, [helper, "--pi", "--cwd", cwd], {
    cwd,
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...runtimeEnv, ...trueColor === void 0 ? {} : { COLORTERM: trueColor ? "truecolor" : "" }, MCP_APPS_CLI_TRANSPORT: "tcp", MCP_APPS_CLI_MODE: onImage ? "image" : "cells", MCP_APPS_CLI_IMAGE_FILES: "0", MCP_APPS_CLI_STRIPS: "0", MCP_APPS_CLI_STORAGE_DIR: "off", MCP_APPS_CLI_LINES: "1" }
  });
  const close = () => lifetime.abort(new Error("Apps renderer closed."));
  const kill = () => child.kill();
  signal.addEventListener("abort", kill, { once: true });
  if (process.env.MCP_APPS_CLI_DEBUG) child.stderr.pipe(process.stderr);
  else child.stderr.resume();
  child.stdin.on("error", () => {
  });
  child.stdin.end(JSON.stringify({ server, config }));
  const ready = Promise.withResolvers();
  const closed = Promise.withResolvers();
  onChild?.(closed.promise);
  const lines = createInterface({ input: child.stdout });
  child.once("error", (error) => lifetime.abort(error));
  child.once("close", () => {
    signal.removeEventListener("abort", kill);
    lifetime.abort(new Error("Apps renderer exited. Check the renderer installation."));
    closed.resolve();
    lines.close();
  });
  const viewId = randomUUID();
  const offers = (mode) => modes === true || Array.isArray(modes) && modes.includes(mode);
  async function post(route, body, { startup = false, limit = 2e4 } = {}) {
    signal.throwIfAborted();
    const { url, token } = await ready.promise;
    const response = await fetch(url + route, {
      method: "POST",
      headers: { "content-type": "application/json", "x-mcp-apps-cli-token": token },
      body: JSON.stringify({ viewId, ...body }),
      signal: startup ? signal : AbortSignal.any([signal, AbortSignal.timeout(limit)])
    });
    const answer2 = await response.json();
    if (!response.ok || !answer2.ok) throw new Error(answer2.error ?? "Renderer request failed");
    return answer2;
  }
  async function answer(m) {
    if (signal?.aborted || !isCurrent() || !native.current()) throw Error("The view has closed or the server changed.");
    const { name, arguments: args = {} } = m.params ?? {};
    if (m.method.startsWith("resources/") || m.method === "prompts/list" || m.method === "tools/list") return native.resource(m.method, m.params ?? {}, signal);
    if (m.method === "tools/call") {
      const record = native.definition(name);
      const visibility = record?._meta?.ui?.visibility ?? ["model", "app"];
      if (!record || !Array.isArray(visibility) || !visibility.includes("app") || !await allowTool?.(name, args)) {
        throw Error("The requested app tool was unavailable or declined.");
      }
      if (signal?.aborted || !isCurrent() || !native.current()) throw Error("The view closed.");
      return native.toolCall(record, args, signal, onTool);
    }
    if (onRequest) return onRequest(m.method, m.params ?? {});
    throw Error("This view does not grant this request.");
  }
  let lastFrame;
  lines.on("line", (line) => {
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      return;
    }
    if (m.type === "fatal" && typeof m.text === "string") {
      lifetime.abort(new Error(m.text.replace(/[\x00-\x1f\x7f-\x9f]/g, " ").slice(0, 500)));
      return;
    }
    if (m.type === "ready") ready.resolve(m);
    if (m.viewId !== viewId) return;
    if (m.type === "frame" && m.image?.png) onImage?.(m.image.png, { cols: m.image.cols, rows: m.image.rows });
    if (m.type === "frame" && m.frame) {
      try {
        lastFrame = decodeRows2(lastFrame, m.frame, m.v);
      } catch {
        close();
        return;
      }
      onFrame(lastFrame.lines, lastFrame.cols);
    }
    if (m.type === "notify" && m.method === "ui/request-teardown") close();
    if (m.type === "notify" && m.method === "ui/audit") audit?.(m.params.method);
    if (m.type === "notify" && m.method === "log") onLog?.(m.params.text);
    if (m.type === "request") {
      void answer(m).then((result2) => ({ result: result2 }), (error) => ({ error: error.message })).then((reply) => post("/reply", { id: m.id, gen: m.gen, ...reply })).catch(() => {
      });
    }
  });
  const timedOut = () => lifetime.abort(new Error("Apps renderer startup timed out."));
  let timeout = setTimeout(timedOut, 3e4);
  async function start() {
    signal.throwIfAborted();
    const definition2 = native.tool;
    const uri = definition2._meta?.ui?.resourceUri ?? definition2._meta?.["ui/resourceUri"];
    const [, read] = await Promise.all([ready.promise, native.resource("resources/read", { uri }, signal)]);
    const resource = read.contents.find((part) => part.uri === uri);
    const { csp, hash, clipboard, warnings } = await post("/pi/review", { server, toolName: tool, definition: definition2, resource });
    signal.throwIfAborted();
    clearTimeout(timeout);
    if (!await confirmOpen?.(csp, { hash, clipboard, warnings }, signal) || signal.aborted) return;
    timeout = setTimeout(timedOut, 3e4);
    if (!isCurrent() || !native.current()) throw Error("The originating connection changed.");
    const openingResult = native.result ?? result;
    await post("/open", {
      server,
      toolName: tool,
      toolInput: input,
      toolResult: openingResult,
      serverTools: Boolean(allowTool),
      resources: native.hasResources,
      actions: Boolean(onRequest),
      modelContext,
      clipboard: Boolean(onRequest && clipboard),
      changes: native.changes,
      prompts: native.hasPrompts,
      rowPatches: true,
      fullscreen: offers("fullscreen"),
      pip: offers("pip"),
      kittyGraphics,
      images,
      hover,
      theme,
      mode: onImage ? "image" : "cells",
      cols,
      maxRows: rows,
      userAgent
    }, { startup: true });
    signal.throwIfAborted();
    let queued = Promise.resolve();
    function enqueue(route, body) {
      const next = queued.then(() => {
        if (!signal?.aborted) return post(route, body);
      });
      queued = next.catch(() => {
      });
      return next;
    }
    const callViewTool = (name, args) => queued.then(() => post("/pi/view-tool", { name, args }, { limit: 25e4 }));
    if (!openingResult && native.outcome) {
      void native.outcome.then((outcome) => {
        if (signal?.aborted || !native.current()) return;
        if (outcome.result ? !isCurrent() : !canNotifyCancellation()) return;
        return outcome.result ? enqueue("/result", { result: outcome.result }) : enqueue("/cancel", { reason: outcome.cancelled });
      }).catch(() => {
      });
    }
    const unsubscribe = native.subscribe?.((kind) => {
      void enqueue("/pi/change", { kind }).catch(() => {
      });
    }, close);
    if (unsubscribe) void closed.promise.then(unsubscribe);
    return {
      close,
      controls: () => enqueue("/controls", {}),
      focus: (control) => enqueue("/focus-control", { control }),
      viewTools: () => enqueue("/pi/view-tools", {}),
      callViewTool,
      closed: closed.promise,
      input: (event) => enqueue("/input", { event }),
      theme: (theme2) => enqueue("/theme", { theme: theme2 }),
      resize: (cols2, maxRows, display) => enqueue("/resize", { cols: cols2, maxRows, display })
    };
  }
  const stopped = Promise.withResolvers();
  const interrupt = () => stopped.reject(signal.reason);
  signal.addEventListener("abort", interrupt, { once: true });
  if (signal.aborted) interrupt();
  try {
    const viewer = await Promise.race([stopped.promise, start()]);
    if (!viewer) close();
    return viewer;
  } catch (error) {
    close();
    throw error;
  } finally {
    signal.removeEventListener("abort", interrupt);
    clearTimeout(timeout);
  }
}

// index.ts
function displayError(error) {
  try {
    return reviewText(error instanceof Error ? error.message : "Pi could not complete the app request.");
  } catch {
    return "Pi could not safely display the app error.";
  }
}
function apps(pi) {
  if (process.env.MCP_APPS_OFF === "1") return;
  const setup = rendererSetupMessage();
  if (setup) {
    pi.events.on("agentpolyfill.apps.pi.setup.v1", (data) => {
      data.pending = true;
    });
    pi.registerCommand("mcp-app", {
      description: "Set up the MCP Apps renderer",
      handler: async (_args, ctx) => ctx.ui.notify(setup, "info")
    });
    return;
  }
  let bridge;
  try {
    bridge = protectModelCatalog(getPackageDir(), VERSION);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Unknown Pi build.";
    pi.on("session_start", (_event, ctx) => ctx.ui.notify("MCP Apps disabled. " + reason, "warning"));
    return;
  }
  const snapshot = (server, ctx) => {
    if (!piRunsMcp(pi.getCommands())) return;
    const entry = readPiEntries({ cwd: ctx.cwd, trusted: ctx.isProjectTrusted(), registered: pi.getMcpServers() }).entries.get(server);
    if (entry && entry.config.enabled !== false) return entry;
  };
  const viewer = createViewer(pi, bridge, snapshot);
  const { session } = announceFull(pi, appsFamily);
  let registered = false;
  function start(ctx) {
    viewer.start(ctx);
    refreshNativeConnections();
    if (ctx.mode === "tui" && !registered) {
      registered = true;
      pi.registerTool(viewer.tool);
    }
  }
  pi.registerCommand("mcp-app", {
    description: "Choose an MCP App result, or reopen one by ID or with last",
    handler: (args, ctx) => viewer.open(ctx, void 0, void 0, args.trim())
  });
  pi.on("session_start", (_event, ctx) => start(ctx));
  pi.on("session_shutdown", () => viewer.stop());
  if (session) void session.stopped.then(() => {
    if (!session.shutdown.aborted) start(session.context);
  });
}
function createViewer(pi, bridge, snapshot, prefix = "", helper) {
  const entryType = (name) => prefix + "mcp-app-" + name;
  const lifetime = prefix ? new AbortController() : void 0;
  const children = /* @__PURE__ */ new Set();
  const track = (closed) => {
    children.add(closed);
    void closed.then(() => children.delete(closed));
  };
  const history = /* @__PURE__ */ new Map();
  let last;
  const sameOrigin = (item, ctx) => item.native.current() && item.session === ctx.sessionManager.getSessionId() && JSON.stringify(snapshot(item.server, ctx)) === item.config && item.native.matchesConfig(snapshot(item.server, ctx)?.config, ctx.isProjectTrusted());
  const validResult = (item, ctx) => history.get(item.id) === item && sameOrigin(item, ctx);
  let controller;
  const remember = (native, ctx) => {
    const config = snapshot(native.server, ctx);
    if (!config || !native.matchesConfig(config.config, ctx.isProjectTrusted())) return;
    for (const item2 of history.values()) if (item2.native === native) return item2;
    const id = randomUUID2().slice(0, 8);
    const item = {
      id,
      server: native.server,
      tool: native.name,
      native,
      input: native.args,
      result: native.result,
      config: JSON.stringify(config),
      session: ctx.sessionManager.getSessionId()
    };
    history.set(id, item);
    if (history.size > 12) history.delete(history.keys().next().value);
    void native.outcome.then((outcome) => {
      if (outcome.cancelled) history.delete(id);
    });
    return item;
  };
  const command = prefix ? prefix + "open_mcp_app" : "/mcp-app";
  let offView;
  function start(ctx) {
    offView?.();
    offView = pi.events.on(viewEvent, (data) => {
      const offer = data;
      if (ctx.mode !== "tui" || offer.view || offer.session !== ctx.sessionManager.getSessionId()) return;
      const entry = snapshot(offer.server, ctx);
      if (!entry || offer.owner !== entry.owner) return;
      const config = parseEntry(offer.server, entry.config, { env: process.env, cwd: ctx.cwd, runCommand: () => void 0 });
      if (!config || "skip" in config || !offer.matches(config)) return;
      offer.view = ({ task, tool: tool2, uri, args, result }) => {
        const native = bridge.completed?.(offer.server, tool2, uri, args, result);
        if (!native) return;
        const previous = task && [...history.values()].find((item2) => item2.task === task && item2.server === offer.server && item2.tool === tool2 && resourceUri(item2.native.tool) === uri && validResult(item2, ctx));
        const item = previous || remember(native, ctx);
        if (!item) return;
        item.task = task;
        return command + " " + item.id;
      };
    });
    bridge.interactive = ctx.mode === "tui";
    bridge.started = (receipt) => remember(receipt, ctx);
  }
  function stop() {
    offView?.();
    offView = void 0;
    bridge.interactive = false;
    bridge.started = void 0;
    history.clear();
    last = void 0;
    controller?.abort();
  }
  const offContext = pi.on("context", (event, ctx) => {
    const latest = /* @__PURE__ */ new Map();
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type !== "custom" || entry.customType !== entryType("context")) continue;
      const value = entry.data;
      if (prefix && (!value.owner || snapshot(value.server, ctx)?.owner !== value.owner)) continue;
      if (value.text.length) latest.set(value.view, { server: value.server, content: value.text });
      else latest.delete(value.view);
    }
    if (latest.size) return { messages: [...event.messages, ...Array.from(latest.values(), (value) => ({
      role: "custom",
      customType: entryType("context"),
      display: false,
      timestamp: Date.now(),
      content: [
        { type: "text", text: "Reviewed MCP App context from " + JSON.stringify(value.server) },
        ...typeof value.content === "string" ? [{ type: "text", text: value.content }] : value.content.map((block) => block.type === "image" && !ctx.model?.input.includes("image") ? { type: "text", text: "[Reviewed image omitted because this model accepts text only.]" } : block)
      ]
    }))] };
  });
  const offResult = pi.on("tool_result", (event, ctx) => {
    if (ctx.mode !== "tui") return;
    const source = pi.getAllTools().find((item) => item.name === event.toolName)?.sourceInfo.path;
    if (source !== "builtin:mcp") return;
    const content = event.structuredContent?.content;
    const pending = bridge.lookup(content);
    if (!pending || pending.nested || prefix && !snapshot(pending.server, ctx)) return;
    const native = bridge.take(content);
    const { server, tool: tool2 } = event.details ?? {};
    if (native && native.server === server && native.name === tool2) {
      const item = remember(native, ctx);
      if (item && validResult(item, ctx)) ctx.ui.notify("Open app \xB7 " + command + " " + item.id, "info");
    }
  });
  async function open(ctx, nested, signal, requested) {
    const choices = [...history.values()].reverse().filter((item2) => validResult(item2, ctx));
    if (ctx.mode !== "tui" || !choices.length) {
      ctx.ui.notify("Run an MCP tool with an app in this Pi terminal session first.", "info");
      return;
    }
    let id = requested === "last" ? last : requested;
    if (!requested && choices.length > 1) {
      const labels = choices.map((item2) => `${item2.id} \xB7 ${JSON.stringify(item2.server + "/" + item2.tool).replace(/[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu, "").slice(0, 110)}${item2.id === last ? " \xB7 last opened" : ""}`);
      const selected = await ctx.ui.select("Open MCP App \xB7 newest first", labels, { signal });
      if (!selected) return;
      id = choices[labels.indexOf(selected)]?.id;
      if (!id) return;
    }
    const item = !requested && !id ? choices[0] : choices.find((entry) => entry.id === id);
    if (!item || !validResult(item, ctx)) {
      ctx.ui.notify("That app result is no longer available in this session.", "warning");
      return;
    }
    const config = snapshot(item.server, ctx);
    if (!config || JSON.stringify(config) !== item.config) {
      ctx.ui.notify("The server configuration changed. Run the tool again.", "warning");
      return;
    }
    const source = JSON.stringify({ server: item.server, tool: item.tool });
    if (source.length > 1e3 || /[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(source)) return;
    if (!await ctx.ui.confirm("Inspect MCP App?", "Connect to this server to read its app and review the access it requests? " + source, lifetime && { signal: lifetime.signal })) return;
    if (!validResult(item, ctx) || signal?.aborted) return;
    controller?.abort();
    const active = controller = new AbortController();
    const abort = () => active.abort();
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) active.abort();
    try {
      await ctx.ui.custom((tui, _theme, _keys, done) => {
        const { images: protocol, trueColor } = getCapabilities();
        const maxRows = () => Math.max(4, tui.terminal.rows - 5);
        let cols = Math.max(20, tui.terminal.columns - 2), height = maxRows();
        const surface = new AppSurface(protocol, (event) => {
          void renderer.then((r) => r?.input(event)).catch(() => {
          });
        });
        let closed = false;
        const finish = () => {
          if (!closed) {
            closed = true;
            overlay?.hide();
            done();
          }
        };
        let inspecting = false, running = false;
        let mode = "inline", overlay;
        let theme = ctx.ui.theme.appearance;
        const counts = /* @__PURE__ */ new Map();
        const logs = [];
        const valid = () => !active.signal.aborted && validResult(item, ctx);
        const actions = hostActions({
          confirm: async (title, body) => {
            if (!valid() || inspecting && !running) return false;
            const was = overlay;
            was?.setHidden(true);
            try {
              return await ctx.ui.confirm(title, body, { signal: active.signal }) && valid();
            } finally {
              if (overlay === was && !closed) was?.setHidden(false);
            }
          },
          copy: copyToClipboard,
          inspectImage: async (image) => {
            if (!valid() || inspecting && !running || !ctx.model?.input.includes("image")) return false;
            const preview = new AppSurface(protocol, () => {
            });
            if (protocol) preview.setImage(image.data, { cols: image.cells[0].length, rows: image.cells.length });
            else preview.setCells(image.cells, image.cells[0].length);
            const consent = await ctx.ui.custom((screen, _theme2, _keys2, done2) => {
              const abort2 = () => done2(false);
              active.signal.addEventListener("abort", abort2, { once: true });
              return {
                render: (width) => [
                  "Image from " + JSON.stringify(item.server),
                  ...preview.render(width, Math.max(1, screen.terminal.rows - 6)),
                  "Y to include this image \xB7 N or Esc to decline"
                ],
                handleInput(data) {
                  const key = parseKey2(data);
                  if (key === "y") done2(true);
                  if (key === "n" || key === "escape" || key === "ctrl+c") done2(false);
                },
                invalidate: () => preview.invalidate(),
                dispose: () => active.signal.removeEventListener("abort", abort2)
              };
            }, { overlay: true, overlayOptions: { width: "90%", maxHeight: "95%" } });
            return consent && valid();
          },
          send: (text) => pi.sendUserMessage(text, { deliverAs: "followUp", expandPromptTemplates: false }),
          setContext: (text) => pi.appendEntry(entryType("context"), { ...config.owner ? { owner: config.owner } : {}, view: item.session + "/" + viewId, server: item.server, text }),
          display: async (requested2) => {
            if (!valid() || requested2 === mode || !["inline", "fullscreen", "pip"].includes(requested2)) return mode;
            if (requested2 === "pip" && (tui.terminal.columns < 48 || tui.terminal.rows < 16)) return mode;
            overlay?.hide();
            overlay = void 0;
            mode = requested2;
            if (mode !== "inline") overlay = tui.showOverlay(component, mode === "pip" ? { width: "60%", maxHeight: "55%", anchor: "bottom-right" } : { width: "100%", maxHeight: "100%", anchor: "top-left" });
            tui.requestRender();
            const r = await renderer;
            await r?.resize(cols, height, mode);
            return mode;
          }
        });
        const viewId = randomUUID2();
        const policyConfig = typeof config.config.url === "string" ? { url: (() => {
          try {
            return new URL(config.config.url).origin;
          } catch {
            return "https://unresolved.invalid";
          }
        })() } : { command: "stdio" };
        const renderer = openRenderer({
          ...item,
          helper,
          onChild: lifetime && track,
          config: policyConfig,
          native: item.native,
          theme,
          trueColor,
          kittyGraphics: protocol === "kitty",
          modes: true,
          images: ctx.model?.input.includes("image"),
          isCurrent: valid,
          // A cancelled call is removed from history immediately. Only the open view gets its terminal notice.
          canNotifyCancellation: () => !active.signal.aborted && sameOrigin(item, ctx),
          hover: tui.mode === "fullscreen",
          onRequest: actions.request,
          onLog: (line) => {
            logs.push(line);
            if (logs.length > 50) logs.shift();
          },
          audit: (method) => {
            const key = /^[a-zA-Z][a-zA-Z0-9_/-]{0,79}$/.test(method) && (counts.has(method) || counts.size < 64) ? method : "(other)";
            counts.set(key, (counts.get(key) ?? 0) + 1);
          },
          cwd: ctx.cwd,
          cols,
          rows: height,
          signal: active.signal,
          confirmOpen: async (csp, review, reviewSignal) => {
            pi.appendEntry(entryType("policy"), { server: item.server, tool: item.tool, hash: review.hash, csp });
            const hashes = (key) => (process.env[key] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
            const allowed = hashes("PI_MCP_APPS_ALLOW_HASHES");
            if (hashes("PI_MCP_APPS_DENY_HASHES").includes(review.hash) || allowed.length && !allowed.includes(review.hash)) {
              throw Error("This version of the app is blocked by your resource hash policy.");
            }
            if (active.signal.aborted) return false;
            const accepted = await ctx.ui.confirm("Open MCP App?", reviewMessage(item.server, item.tool, csp, review), { signal: reviewSignal });
            if (!accepted || !valid()) return false;
            last = item.id;
            return true;
          },
          allowTool: async (name, args) => {
            return valid() && actions.approve("Call this MCP tool?", JSON.stringify({ server: item.server, tool: name, arguments: args }, null, 2));
          },
          onTool: nested ? async (name, args) => {
            if (!valid()) throw Error("The original Pi session changed.");
            const callable = nested.tools.find((tool2) => tool2.label === item.server + "/" + name);
            const target = pi.getAllTools().find((tool2) => tool2.sourceInfo.path === "builtin:mcp" && tool2.namespace?.aliases?.includes(item.server) && tool2.name === callable?.name);
            if (!target || target.exposure === "hidden" || !nested.tools.some((tool2) => tool2.name === target.name)) throw Error("Pi does not expose this tool.");
            if (JSON.stringify(snapshot(item.server, ctx)) !== item.config) throw Error("The server configuration changed.");
            const response = await nested.executeTool(target.name, args, { signal: active.signal });
            const result = bridge.take(response.result.structuredContent?.content)?.result ?? originalMcpResult(response.result);
            return { ...result, isError: response.isError || result.isError };
          } : void 0,
          onImage: protocol ? (png, grid) => {
            surface.setImage(png, grid);
            tui.requestRender();
          } : void 0,
          onFrame: (frame, frameCols) => {
            surface.setCells(frame, frameCols);
            tui.requestRender();
          }
        });
        void renderer.then((r) => r ? r.closed.then(finish) : finish(), (e) => {
          ctx.ui.notify(displayError(e), "error");
          finish();
        });
        async function inspectView(section) {
          if (inspecting || !valid()) return;
          inspecting = true;
          const was = overlay;
          was?.setHidden(true);
          const show = () => {
            if (was === overlay && !closed) was?.setHidden(false);
          };
          try {
            if (section === "logs") {
              await ctx.ui.select("App log \xB7 most recent first", logs.length ? logs.slice().reverse() : ["No messages yet"], { signal: active.signal });
              return;
            }
            const r = await renderer;
            if (section === "controls") {
              const controls = (await r?.controls())?.controls ?? [];
              if (!controls.length) {
                ctx.ui.notify("This app has no focusable controls.", "info");
                return;
              }
              const labels = controls.map((c, i) => i + 1 + ". " + c.role + " \xB7 " + c.name);
              const pick = await ctx.ui.select("Focus an app control", labels, { signal: active.signal });
              if (pick && valid()) await r?.focus(controls[labels.indexOf(pick)]);
              return;
            }
            const catalog = (await r?.viewTools())?.tools ?? [];
            const names = catalog.map((tool2) => reviewText(tool2.name));
            if (!names.length) {
              ctx.ui.notify("This view offers no tools.", "info");
              return;
            }
            const name = await ctx.ui.select("Run a tool provided by this app", names, { signal: active.signal });
            if (!name || !valid()) return;
            const definition2 = catalog.find((tool2) => tool2.name === name);
            const input = await ctx.ui.input("Arguments for " + name, reviewText(JSON.stringify(definition2.inputSchema)), { signal: active.signal });
            if (input === void 0 || !valid()) return;
            const args = JSON.parse(input || "{}");
            if (!args || Array.isArray(args) || typeof args !== "object") throw Error("Expected a JSON object.");
            running = true;
            show();
            const reply = await r?.callViewTool(name, args);
            ctx.ui.notify(reviewText(JSON.stringify(reply?.result)), "info");
          } catch (e) {
            ctx.ui.notify(displayError(e), "warning");
          } finally {
            inspecting = running = false;
            show();
          }
        }
        const component = {
          invalidate: () => surface.invalidate(),
          render(width) {
            if (ctx.ui.theme.appearance !== theme) {
              theme = ctx.ui.theme.appearance;
              void renderer.then((r) => r?.theme(theme)).catch(() => {
              });
            }
            const nextCols = Math.min(240, Math.max(20, width - 2)), nextHeight = Math.min(80, mode === "pip" ? Math.max(4, Math.floor(tui.terminal.rows * 0.55) - 1) : mode === "fullscreen" ? tui.terminal.rows - 1 : maxRows());
            if (nextCols !== cols || nextHeight !== height) {
              cols = nextCols;
              height = nextHeight;
              void renderer.then((r) => r?.resize(nextCols, nextHeight, mode)).catch(() => {
              });
            }
            const hint = tui.mode === "fullscreen" ? "Click or drag \xB7 Ctrl+O controls \xB7 Tab to focus \xB7 Ctrl+G app tools \xB7 Esc to close" : "Ctrl+O controls \xB7 Tab to focus \xB7 Ctrl+G app tools \xB7 Esc to close";
            return [...surface.render(width, height), truncateToWidth2(hint, width)];
          },
          handleMouse: (event) => surface.handleMouse(event),
          handleInput(data) {
            const input = terminalInput(data);
            if (!input) return;
            if ("text" in input) {
              void renderer.then((r) => r?.input({ kind: "text", text: input.text })).catch(() => {
              });
              return;
            }
            const key = input.key;
            if (key === "ctrl+g" || key === "ctrl+l" || key === "ctrl+o") {
              void inspectView(key === "ctrl+l" ? "logs" : key === "ctrl+o" ? "controls" : "tools");
              return;
            }
            if (key === "escape" || key === "ctrl+c") {
              active.abort();
              finish();
              return;
            }
            const event = rendererKey(key);
            if (event) void renderer.then((r) => r?.input(event)).catch(() => {
            });
          }
        };
        return {
          ...component,
          render: (width) => overlay ? [] : component.render(width),
          dispose: () => {
            overlay?.hide();
            active.abort();
            if (counts.size && item.session === ctx.sessionManager.getSessionId()) pi.appendEntry(entryType("rpc"), {
              server: item.server,
              tool: item.tool,
              methods: Object.fromEntries(counts)
            });
          }
        };
      });
    } finally {
      signal?.removeEventListener("abort", abort);
      active.abort();
      if (controller === active) controller = void 0;
    }
  }
  const tool = {
    name: "open_mcp_app",
    label: "Open MCP App",
    description: "Open a previous interactive result without running the tool again. Omit result to let the user choose.",
    parameters: { type: "object", properties: { result: { type: "string", pattern: "^(last|[a-f0-9]{8})$", description: "Result ID or last for the last opened view." } }, additionalProperties: false },
    reachesTools: () => "all",
    executionMode: "sequential",
    async execute(_id, _args, signal, _update, ctx) {
      const result = _args?.result;
      await open(ctx, ctx, signal, result);
      return { content: [{ type: "text", text: "The MCP App viewer is closed." }], details: {} };
    }
  };
  return { start, stop, open, tool, async dispose() {
    lifetime?.abort();
    stop();
    offContext();
    offResult();
    await Promise.all(children);
  } };
}
export {
  createViewer,
  apps as default
};
