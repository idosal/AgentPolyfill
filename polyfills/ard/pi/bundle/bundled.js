// polyfills/ard/pi/src/bundled.ts
import { AsyncLocalStorage } from "node:async_hooks";
import { realpathSync as realpathSync3 } from "node:fs";
import { dirname as dirname6, join as join7 } from "node:path";
import { fileURLToPath } from "node:url";

// polyfills/events/core/src/bundle/settings.ts
import { createHash } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from "node:fs";

// polyfills/events/core/src/bundle/object.ts
function plainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype === null || prototype === Object.prototype) return true;
  const constructor = Object.getOwnPropertyDescriptor(prototype, "constructor")?.value;
  return Object.getPrototypeOf(prototype) === null && typeof constructor === "function" && constructor.prototype === prototype && Function.prototype.toString.call(constructor) === Function.prototype.toString.call(Object);
}

// polyfills/events/core/src/bundle/settings.ts
function parseSettings(value, defaults) {
  if (plainObject(value)) {
    const ask = Object.hasOwn(value, "ask") ? value.ask : defaults?.ask ?? false;
    const combine = Object.hasOwn(value, "combine") ? value.combine : defaults?.combine ?? true;
    if (typeof ask === "boolean" && typeof combine === "boolean") return { ask, combine };
  }
  return { ask: true, combine: false };
}
function readBundle(file, limit = 16384) {
  try {
    if (!lstatSync(file).isFile()) return null;
  } catch (error) {
    return error.code === "ENOENT" ? {} : null;
  }
  try {
    const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.size > limit) return null;
      const bytes = Buffer.alloc(limit + 1);
      let length2 = 0;
      while (length2 < bytes.length) {
        const count = readSync(fd, bytes, length2, bytes.length - length2, null);
        if (count === 0) break;
        length2 += count;
      }
      if (length2 > limit) return null;
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length2));
      return JSON.parse(text);
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}
function readSettings(file, defaults) {
  return parseSettings(readBundle(file), defaults);
}
var LOCKFILES = ["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "uv.lock", "poetry.lock"];
function declarations(root) {
  const cache = /* @__PURE__ */ new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file);
    if (!/^[a-zA-Z0-9_.@/ -]+\.json$/i.test(file) || cache.size >= 32) return;
    let path = root;
    for (const part of file.split("/")) {
      if (!part || part === "." || part === "..") return;
      path = join(path, part);
      if (lstatSync(path).isSymbolicLink()) return;
    }
    const doc = readBundle(path, 1024 * 1024);
    cache.set(file, doc);
    return doc;
  }
  return (source, name, hash2) => {
    if (typeof source !== "string") return false;
    try {
      let file = source;
      if (source === "@codex") {
        const manifest = load(".codex-plugin/plugin.json");
        if (!plainObject(manifest)) return false;
        const pointer = manifest.mcpServers ?? ".mcp.json";
        if (typeof pointer !== "string") return false;
        file = pointer.replace(/^\.\//, "");
      }
      const doc = load(file);
      if (!plainObject(doc)) return false;
      const table = doc.mcpServers ?? doc;
      const rows = plainObject(doc.capabilities) ? doc.capabilities.mcpServers : void 0;
      const selected = Array.isArray(rows) ? rows.filter((row) => plainObject(row) && row.id === name) : plainObject(table) && Object.hasOwn(table, name) ? [table[name]] : [];
      return selected.length === 1 && plainObject(selected[0]) && createHash("sha256").update(JSON.stringify([name, selected[0]])).digest("hex") === hash2;
    } catch {
      return false;
    }
  };
}
function currentExclusions(file, hint, entries) {
  const now = Date.now();
  if (!plainObject(hint) || typeof hint.expiresAt !== "number" || !Number.isSafeInteger(hint.expiresAt) || hint.expiresAt <= now || hint.expiresAt > now + 7 * 864e5 || !Array.isArray(hint.inputs) || !hint.inputs.length || hint.inputs.length > 32) return [];
  const parent = dirname(dirname(file));
  if (!["lib", "vendor"].includes(basename(parent))) return [];
  const root = dirname(parent);
  const matchesDeclaration = declarations(root);
  const inputs = hint.inputs;
  if (hint.version !== void 0) {
    if (hint.version !== 2 || !Array.isArray(hint.byServer)) return [];
    for (const name of LOCKFILES) {
      try {
        if (lstatSync(join(root, name), { throwIfNoEntry: false }) && !inputs.some((row) => Array.isArray(row) && row[0] === name)) return [];
      } catch {
        return [];
      }
    }
  }
  let budget = 8 * 1024 * 1024;
  const checked = hint.inputs.map((input) => {
    try {
      if (!Array.isArray(input) || input.length !== 2 || typeof input[0] !== "string" || !/^[a-zA-Z0-9_.@/ -]+$/.test(input[0]) || !/\.(?:[cm]?js|[cm]?ts|py|rb|sh|json|yaml|lock)$/i.test(input[0])) return false;
      let path = dirname(parent);
      for (const part of input[0].split("/")) {
        if (!part || part === "." || part === "..") return false;
        path = join(path, part);
        if (lstatSync(path).isSymbolicLink()) return false;
      }
      const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
      try {
        const stat = fstatSync(fd);
        if (!stat.isFile() || stat.size > budget) return false;
        budget -= stat.size;
        const hash2 = createHash("sha256"), buf = Buffer.allocUnsafe(65536);
        for (let remaining = stat.size; remaining > 0; ) {
          const n = readSync(fd, buf, 0, Math.min(buf.length, remaining), null);
          if (!n) return false;
          hash2.update(buf.subarray(0, n));
          remaining -= n;
        }
        if (hash2.digest("hex") !== input[1]) return false;
      } finally {
        closeSync(fd);
      }
      return true;
    } catch {
      return false;
    }
  });
  if (!Object.hasOwn(hint, "byServer")) return checked.every(Boolean) ? entries : [];
  if (!Array.isArray(hint.byServer)) return [];
  const matches = /* @__PURE__ */ new Set();
  for (const pair of hint.byServer) {
    if (Array.isArray(pair) && pair.length === (hint.version ? 4 : 2) && typeof pair[0] === "string" && Array.isArray(pair[1]) && pair[1].length && pair[1].length <= 32 && pair[1].every((i) => Number.isInteger(i) && checked[i] === true) && (!hint.version || matchesDeclaration(pair[2], pair[0], pair[3]))) matches.add(pair[0]);
  }
  return entries.filter((name) => matches.has(name));
}
function readList(file, key, limit) {
  const value = readBundle(file);
  if (!plainObject(value) || !Object.hasOwn(value, key)) return [];
  const entries = value[key];
  if (!Array.isArray(entries) || !Number.isSafeInteger(limit) || entries.length > limit) return [];
  const seen = /* @__PURE__ */ new Set();
  for (const entry of entries) {
    if (typeof entry !== "string" || !entry || [...entry].length > 2048 || new RegExp("\\p{Cc}", "u").test(entry) || seen.has(entry)) return [];
    seen.add(entry);
  }
  return key === "skipServers" && Object.hasOwn(value, "autoDiscovery") ? currentExclusions(file, value.autoDiscovery, entries) : entries;
}

// polyfills/events/pi/src/bundle-kit/family.ts
var inventoryChannel = (family2) => "agentpolyfill." + family2.key + ".pi.inventory.v1";
var fullChannel = (family2) => "agentpolyfill." + family2.key + ".pi.full.v1";

// polyfills/events/pi/src/bundle-kit/index.ts
import { basename as basename3, dirname as dirname5, join as join5 } from "node:path";
import { realpathSync as realpathSync2, statSync as statSync2 } from "node:fs";

// polyfills/events/pi/src/bundle-kit/choices.ts
import { randomUUID } from "node:crypto";
import { closeSync as closeSync2, constants as constants2, fstatSync as fstatSync2, lstatSync as lstatSync2, mkdirSync, openSync as openSync2, readSync as readSync2, readdirSync, rmdirSync, renameSync, fchmodSync, fsyncSync, writeFileSync, unlinkSync } from "node:fs";
import { dirname as dirname2, join as join2 } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
function smallFile(path, limit) {
  let fd;
  try {
    if (!lstatSync2(path).isFile()) throw Error("Expected a regular file");
    fd = openSync2(path, constants2.O_RDONLY | constants2.O_NOFOLLOW | constants2.O_NONBLOCK);
  } catch (e) {
    if (e.code === "ENOENT") return;
    throw e;
  }
  try {
    const stat = fstatSync2(fd);
    if (!stat.isFile() || stat.size > limit) throw Error("Invalid file");
    const buffer = Buffer.alloc(limit + 1);
    let used = 0;
    while (used < buffer.length) {
      const n = readSync2(fd, buffer, used, buffer.length - used, null);
      if (!n) break;
      used += n;
    }
    if (used > limit) throw Error("File too large");
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, used));
  } finally {
    closeSync2(fd);
  }
}
function bundleSettings(family2, folder) {
  return readSettings(join2(folder, "bundle.json"), { ask: family2.askDefault });
}
function saved(file) {
  try {
    const raw = smallFile(file, 4);
    return raw === void 0 ? void 0 : raw === "on\n";
  } catch {
    return false;
  }
}
async function choose({ family: family2, explain }, file, name, ctx, lifetime2, change = false) {
  if (!ctx.hasUI || lifetime2.aborted) return;
  const expires = Date.now() + 3e4;
  const deadline = AbortSignal.timeout(3e4);
  const signal = AbortSignal.any([lifetime2, deadline]);
  const dir = dirname2(file);
  let marker;
  try {
    while (!signal.aborted) {
      if (!change && saved(file) !== void 0) return;
      mkdirSync(dir, { recursive: true, mode: 448 });
      const ticket = "asking-" + process.pid + "-" + expires + "-" + randomUUID();
      marker = join2(dir, ticket);
      mkdirSync(marker, { mode: 448 });
      const busy = readdirSync(dir).some((entry) => {
        const match = /^asking-(\d+)-(\d+)-/.exec(entry);
        if (!match || entry === ticket) return false;
        if (Date.now() <= Number(match[2])) {
          try {
            process.kill(Number(match[1]), 0);
            return true;
          } catch (err) {
            if (err.code !== "ESRCH") return true;
          }
        }
        try {
          rmdirSync(join2(dir, entry));
        } catch {
        }
        return false;
      });
      if (!busy) {
        if (!change && saved(file) !== void 0) return;
        const detail = explain?.(name);
        const question = `Turn on ${family2.label} for ${name}? ` + (detail ? detail + " " : "") + `To change this later, type "${family2.key} preference ${name}".`;
        const answer = await ctx.ui.select(question, ["Not now", "Turn on"], { signal });
        if (signal.aborted || Date.now() >= expires) return;
        if (change && answer !== "Turn on" && answer !== "Not now") return;
        const on = answer === "Turn on";
        const tmp = `${file}.${process.pid}.tmp`;
        try {
          const fd = openSync2(tmp, constants2.O_WRONLY | constants2.O_CREAT | constants2.O_TRUNC | constants2.O_NOFOLLOW, 384);
          try {
            writeFileSync(fd, on ? "on\n" : "off\n");
            fchmodSync(fd, 384);
            fsyncSync(fd);
          } finally {
            closeSync2(fd);
          }
          renameSync(tmp, file);
        } finally {
          try {
            unlinkSync(tmp);
          } catch {
          }
        }
        return;
      }
      rmdirSync(marker);
      marker = void 0;
      await delay(50 + Math.random() * 50, void 0, { signal });
    }
  } catch {
    if (!signal.aborted) ctx.ui.notify("Pi could not save the " + family2.label + " preference for " + name + ".", "warning");
  } finally {
    if (marker) {
      try {
        rmdirSync(marker);
      } catch {
      }
    }
  }
}

// polyfills/events/pi/src/bundle-kit/registry.ts
import { createHash as createHash2 } from "node:crypto";
import { dirname as dirname4, join as join4 } from "node:path";
import { isDeepStrictEqual } from "node:util";

// polyfills/events/core/src/bundle/family.ts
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
  const offAliases = Object.freeze(aliases.map((alias) => field("offAliases", alias, variable)));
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
function familyOff(family2, env) {
  return [family2.off, ...family2.offAliases ?? []].some((name) => env[name] === "1");
}

// polyfills/events/core/src/bundle/election.ts
var semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*))?(?:\+[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)?$/;
function parts(version) {
  const match = semver.exec(version);
  if (!match) return [];
  const pre = match[4]?.split(".") ?? [];
  if (pre.some((id) => /^0\d+$/.test(id))) return [];
  return [...match.slice(1, 4), ...pre];
}
function newest(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i], y = b[i];
    if (x === y) continue;
    if (x === void 0) return i === 3 ? -1 : 1;
    if (y === void 0) return i === 3 ? 1 : -1;
    const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
    if (nx !== ny) return nx ? 1 : -1;
    if (nx && x.length !== y.length) return y.length - x.length;
    return x < y ? 1 : -1;
  }
  return 0;
}
function elect(copies) {
  const candidates = copies.filter((c) => c.combine === true && c.permitted === true).map((copy) => ({ copy, version: parts(copy.version) }));
  candidates.sort((a, b) => {
    const rank = newest(a.version, b.version);
    if (rank !== 0 || a.copy.owner === b.copy.owner) return rank;
    return a.copy.owner < b.copy.owner ? -1 : 1;
  });
  const combined = candidates.map((c) => c.copy);
  return { combined, first: combined[0] };
}

// polyfills/events/pi/src/bundle-kit/package.ts
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename as basename2, dirname as dirname3, join as join3, matchesGlob, relative, resolve } from "node:path";
var packageName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
function declares(root, entries, path) {
  if (!Array.isArray(entries) || !entries.every((e) => typeof e === "string")) return false;
  const matches = (candidate, pattern) => matchesGlob(candidate, resolve(root, pattern));
  const exact = (pattern) => resolve(root, pattern) === path;
  if (entries.some((e) => e.startsWith("-") && exact(e.slice(1)))) return false;
  if (!entries.some((e) => e.startsWith("+") && exact(e.slice(1))) && entries.some((e) => e.startsWith("!") && (matches(path, e.slice(1)) || matchesGlob(basename2(path), e.slice(1))))) return false;
  return entries.filter((e) => !/^[!+-]/.test(e)).some((e) => {
    if (matches(path, e)) return true;
    for (let dir = dirname3(path); dir !== root && dir !== dirname3(dir); dir = dirname3(dir)) {
      if (!matches(dir, e)) continue;
      const rel = relative(dir, path);
      if (rel.split(/[/\\]/).some((s) => s.startsWith(".") || s === "node_modules")) continue;
      const index = ["index.ts", "index.js"].map((f) => join3(dir, f)).find(existsSync);
      if (index) return path === index;
      return dirname3(path) === dir || dirname3(dirname3(path)) === dir && /^index\.(js|ts)$/.test(basename2(path));
    }
    return false;
  });
}
function packageOf(entry, bundle = false, excluded) {
  try {
    const path = realpathSync(entry);
    if (excluded?.has(path)) return;
    for (let dir = dirname3(path); dir !== dirname3(dir); dir = dirname3(dir)) {
      if (basename2(dir) === "node_modules") return;
      const manifest = join3(dir, "package.json");
      if (!existsSync(manifest)) continue;
      const stat = statSync(manifest);
      if (!stat.isFile() || stat.size > 1024 * 1024) return;
      const pkg = JSON.parse(readFileSync(manifest, "utf8"));
      const entries = pkg.pi?.extensions;
      if (!pkg.pi) continue;
      if (typeof pkg.name !== "string" || pkg.name.length > 214 || !packageName.test(pkg.name)) return;
      if (bundle ? !Array.isArray(entries) || !entries.some((e) => typeof e === "string" && resolve(dir, e) === path) : !declares(dir, entries, path)) return;
      return { root: dir, name: pkg.name, path };
    }
  } catch {
  }
}

// polyfills/events/pi/src/bundle-kit/registry.ts
var hash = (value) => createHash2("sha256").update(value).digest("hex");
var copyPaths = "agentpolyfill.pi.bundle-entries.v1";
function oldFull(pi, { family: family2, toolNames }) {
  return pi.getAllTools().some((t) => toolNames.includes(t.name) && packageOf(t.sourceInfo.path)?.name === family2.full);
}
function prefixFor(family2, member, members) {
  const { name } = member.pkg;
  const short = /^[a-z][a-z0-9]{0,22}$/.test(name) && !members.some((m) => m !== member && m.pkg.name === name);
  return family2.key + "_" + (short ? name : name.replace(/[^a-z0-9]/g, "_").slice(0, 14) + "_" + member.stateKey.slice(0, 16)) + "_";
}
function registerCopy(pi, entry, marker, options) {
  const { family: family2 } = options;
  if (marker?.name !== family2.marker || !marker.version) return;
  const pkg = packageOf(entry, true);
  if (!pkg) return;
  const entryPath = pkg.path;
  pi.events.on(copyPaths, (data) => {
    data.add(entryPath);
  });
  if (familyOff(family2, process.env)) return;
  const skipped = new Set(readList(join4(dirname4(entryPath), "bundle.json"), "skipServers", 4096));
  const self = {
    pkg,
    version: marker.version,
    settings: bundleSettings(family2, dirname4(entryPath)),
    stateKey: hash(pkg.name + "\0" + pkg.root),
    folder: dirname4(entryPath),
    registrations: () => pi.getMcpServers(),
    ownRows: (rows) => {
      const paths = /* @__PURE__ */ new Set();
      pi.events.emit(copyPaths, paths);
      return rows.filter((row) => !skipped.has(row.name) && packageOf(row.extensionPath, false, paths)?.root === pkg.root);
    },
    serve: options.open,
    publish: options.publish
  };
  const channel = inventoryChannel(family2);
  pi.events.on(channel, (data) => {
    data.members.push(self);
  });
  let lifetime2;
  pi.on("session_shutdown", () => lifetime2?.abort());
  pi.on("session_start", (_event, ctx) => {
    const scan = { full: false, members: [] };
    pi.events.emit(channel, scan);
    if (scan.full || scan.members[0] !== self || lifetime2 || oldFull(pi, options) || !options.piConfig.piRunsMcp(pi.getCommands())) return;
    lifetime2 = new AbortController();
    void start(pi, scan.members, ctx, lifetime2.signal, options).catch(() => {
      if (!lifetime2?.signal.aborted && ctx.hasUI) ctx.ui.notify("Pi could not start " + family2.label + ".", "warning");
    });
  });
}
async function start(pi, copies, ctx, shutdown, options) {
  const { family: family2 } = options;
  const command = family2.key + " preference";
  const takeover = new AbortController();
  const signal = AbortSignal.any([shutdown, takeover.signal]);
  const candidates = copies.map((copy) => ({
    copy,
    owner: copy.pkg.name,
    version: copy.version,
    combine: true,
    permitted: true
  }));
  candidates.sort((a, b) => a.copy.pkg.root < b.copy.pkg.root ? -1 : a.copy.pkg.root > b.copy.pkg.root ? 1 : 0);
  const sorted = elect(candidates).combined.map((row) => row.copy);
  const members = sorted.filter((m, i) => sorted.findIndex((peer) => peer.pkg.root === m.pkg.root) === i);
  const home = options.piConfig.agentDir(), base = options.stateDirectory?.() || join4(home, family2.names.state);
  const choiceFile = (m) => join4(home, family2.names.choices, m.stateKey, "choice");
  function allowed(owner) {
    const answer = saved(choiceFile(owner));
    return owner.settings.ask ? ctx.hasUI && answer === true : answer !== false;
  }
  const permitted = new Set(members.filter(allowed));
  const active = /* @__PURE__ */ new Map();
  const groups = /* @__PURE__ */ new Map();
  const failedStarts = /* @__PURE__ */ new Set();
  const extras = options.session?.(base, ctx);
  function failed(owner) {
    if (signal.aborted || failedStarts.has(owner)) return;
    failedStarts.add(owner);
    if (ctx.hasUI) ctx.ui.notify("Pi could not start " + family2.label + " for " + memberLabel(owner) + ".", "warning");
  }
  function memberLabel(owner) {
    return members.some((m) => m !== owner && m.pkg.name === owner.pkg.name) ? owner.pkg.name + "@" + owner.stateKey.slice(0, 16) : owner.pkg.name;
  }
  function serving(owner) {
    return owner.settings.combine ? members.find((m) => permitted.has(m) && m.settings.combine) ?? owner : owner;
  }
  let latest;
  function observations() {
    if (latest) return latest;
    const seen = /* @__PURE__ */ new Map();
    for (const copy of members) {
      try {
        for (const row of copy.registrations()) seen.set(row.name, row);
      } catch {
      }
    }
    return [...seen.values()];
  }
  async function reconcile() {
    if (signal.aborted) return;
    const rows = /* @__PURE__ */ new Map();
    const observationsForSession = permitted.size ? observations() : [];
    for (const owner of permitted) rows.set(owner, owner.ownRows(observationsForSession));
    const retiring = [];
    for (const [server, group] of groups) {
      if (group.members.some((owner) => !permitted.has(owner) || serving(owner) !== server || !isDeepStrictEqual(active.get(owner)?.rows, rows.get(owner) ?? []))) {
        groups.delete(server);
        retiring.push(Promise.resolve(group.hide()));
      }
    }
    for (const [owner, service] of active) {
      if (!permitted.has(owner) || service.server !== serving(owner) || !isDeepStrictEqual(service.rows, rows.get(owner) ?? [])) {
        active.delete(owner);
        const kept = rows.get(owner) ?? [];
        const revoked = service.rows.filter((old) => !kept.some((row) => isDeepStrictEqual(row, old)));
        retiring.push(service.runtime.stop(revoked.map((row) => row.name)));
      }
    }
    if (retiring.length) await Promise.all(retiring);
    for (const owner of permitted) {
      if (signal.aborted || active.has(owner)) continue;
      const server = serving(owner);
      const prefix = prefixFor(family2, server, members);
      const registered = rows.get(owner) ?? [];
      const name = memberLabel(owner);
      const extra = extras?.(prefixFor(family2, owner, members));
      let runtime;
      try {
        runtime = server.serve({
          ...extra,
          name,
          prefix,
          key: owner.stateKey,
          base: join4(base, owner.stateKey),
          context: ctx,
          root: owner.pkg.root,
          folder: owner.folder
        }, registered);
      } catch {
        failed(owner);
        continue;
      }
      if (signal.aborted) {
        await runtime.stop(takeover.signal.aborted ? registered.map((row) => row.name) : []);
        return;
      }
      active.set(owner, { server, rows: registered, runtime });
      const previous = groups.get(server);
      if (previous) {
        groups.delete(server);
        await previous.hide();
      }
    }
    if (signal.aborted) return;
    for (const server of new Set([...active.values()].map((service) => service.server))) {
      if (groups.has(server)) continue;
      const owners = [...active.keys()].filter((m) => active.get(m).server === server);
      const tools = new Map(owners.map((m) => [memberLabel(m), active.get(m).runtime.tools]));
      let hide;
      try {
        const result = server.publish(prefixFor(family2, server, members), tools, ctx);
        hide = typeof result === "function" ? result : await result;
      } catch {
        owners.forEach(failed);
        continue;
      }
      if (signal.aborted) {
        await hide();
        return;
      }
      groups.set(server, { members: owners, hide });
    }
  }
  let pending = Promise.resolve();
  function refresh() {
    pending = pending.then(reconcile, reconcile);
    return pending;
  }
  const offServers = pi.on("mcp_servers_change", (event) => {
    latest = event.servers;
    return refresh();
  });
  const offCatalog = pi.on("before_agent_start", (event) => {
    if (signal.aborted) return;
    const unavailable = [...failedStarts].filter((owner) => permitted.has(owner) && !groups.get(serving(owner))?.members.includes(owner));
    if (unavailable.length) {
      event.systemPromptOptions.sections["mcp_" + family2.key.replaceAll("-", "_") + "_bundled_unavailable"] = "Not available: " + unavailable.map((owner) => memberLabel(owner) + " (bundled " + family2.label + " could not start)").join(", ");
    }
  });
  function stop(takingOver) {
    const stopping = [...groups.values()].map((group) => group.hide());
    groups.clear();
    for (const { runtime, rows } of active.values()) stopping.push(runtime.stop(takingOver ? rows.map((row) => row.name) : []));
    active.clear();
    pending = Promise.all([pending, ...stopping]).then(() => {
    });
  }
  const offFull = pi.events.on(fullChannel(family2), (data) => {
    takeover.abort();
    stop(true);
    data.session = { context: ctx, shutdown, stopped: pending };
  });
  signal.addEventListener("abort", () => {
    offServers();
    offCatalog();
    offFull();
  }, { once: true });
  pi.on("session_shutdown", () => {
    if (!options.ownsShutdown && !takeover.signal.aborted) stop(false);
    return pending;
  });
  await refresh();
  if (!ctx.hasUI || signal.aborted) return;
  const channel = "agentpolyfill.pi.choice-queue.v1";
  const request = {};
  pi.events.emit(channel, request);
  const queue = request.queue ?? { tail: Promise.resolve() };
  const offQueue = pi.events.on(channel, (data) => {
    data.queue ??= queue;
  });
  signal.addEventListener("abort", offQueue, { once: true });
  async function updateChoice(owner, context, change = false) {
    if (!change && saved(choiceFile(owner)) !== void 0) return;
    const dialog = queue.tail.then(() => choose(options, choiceFile(owner), memberLabel(owner), context, signal, change));
    queue.tail = dialog.catch(() => {
    });
    await dialog;
    const on = allowed(owner);
    if (signal.aborted || !change && on === permitted.has(owner)) return;
    if (on) permitted.add(owner);
    else permitted.delete(owner);
    await refresh();
  }
  let changes = (async () => {
    for (const owner of members) {
      if (signal.aborted) return;
      if (owner.settings.ask) await updateChoice(owner, ctx);
    }
  })();
  const preferences = "agentpolyfill.pi.preferences.v1";
  const offPreferences = pi.events.on(preferences, (data) => {
    if (signal.aborted) return;
    for (const owner of members) {
      const state = allowed(owner) ? "On" : "Off";
      data.push({
        label: `${memberLabel(owner)} \xB7 ${family2.label} \xB7 ${state}`,
        change(context) {
          return updateChoice(owner, context, true);
        }
      });
    }
  });
  signal.addEventListener("abort", offPreferences, { once: true });
  pi.on("input", async (event, inputCtx) => {
    if (event.source === "extension" || !inputCtx.hasUI || signal.aborted) return;
    const text = event.text.trim();
    if (text === "polyfill preferences") {
      const items = [];
      pi.events.emit(preferences, items);
      items.sort((a, b) => a.label.localeCompare(b.label));
      const picker = queue.tail.then(() => inputCtx.ui.select("MCP extensions", items.map((item) => item.label), { signal }));
      queue.tail = picker.then(() => {
      }, () => {
      });
      const label = await picker.catch(() => void 0);
      if (label && !signal.aborted) await items.find((item) => item.label === label)?.change(inputCtx);
      return { action: "handled" };
    }
    if (!text.startsWith(command) || text.length > command.length && !/\s/.test(text[command.length])) return;
    const owner = members.find((m) => text === command + " " + memberLabel(m));
    if (!owner) {
      const names = members.map(memberLabel);
      const article = /^[aeiou]/i.test(family2.label) ? "an" : "a";
      inputCtx.ui.notify(`Expected one plugin with ${article} ${family2.label} preference. ` + (names.length > 1 ? `Type "${command}" and one of: ${names.join(", ")}.` : `Type "${command} ${names[0]}".`), "warning");
      return { action: "handled" };
    }
    const change = () => updateChoice(owner, inputCtx, true);
    changes = changes.then(change, change);
    try {
      await changes;
    } catch {
      inputCtx.ui.notify("Pi could not apply the " + family2.label + " preference for " + memberLabel(owner) + ".", "warning");
    }
    return { action: "handled" };
  });
  await changes;
}

// polyfills/events/pi/src/bundle-kit/servers.ts
function ownerEntries(piConfig, ctx, registered) {
  const { entries } = piConfig.readPiEntries({ env: process.env, cwd: ctx.cwd, trusted: ctx.isProjectTrusted(), registered });
  const declared = /* @__PURE__ */ new Map();
  for (const [name, { config, source }] of entries) {
    if (source === "extension") declared.set(name, config);
  }
  return declared;
}
function ownerTable(piConfig, ctx, declared, runCommand = () => void 0) {
  const options = { env: process.env, cwd: ctx.cwd, runCommand };
  const table = { servers: /* @__PURE__ */ Object.create(null), skipped: /* @__PURE__ */ Object.create(null) };
  for (const [name, config] of declared) {
    const cfg = piConfig.parseEntry(name, config, options);
    if (!cfg) continue;
    if ("skip" in cfg) table.skipped[name] = cfg.skip;
    else table.servers[name] = cfg;
  }
  return table;
}

// polyfills/events/pi/src/bundle-kit/index.ts
function registerPiBundle(pi, location, options) {
  let entry;
  let marker;
  try {
    const path = realpathSync2(location);
    entry = statSync2(path).isDirectory() ? realpathSync2(join5(path, options.family.names.copy, "bundled.js")) : path;
    if (basename3(entry) !== "bundled.js") return;
    const value = JSON.parse(smallFile(join5(dirname5(entry), "version.json"), 16384) ?? "null");
    if (!value || typeof value.version !== "string") return;
    marker = value;
  } catch {
    return;
  }
  registerCopy(pi, entry, marker, {
    ...options,
    open(owner, rows) {
      const declared = ownerEntries(options.piConfig, owner.context, rows);
      const scope = {
        name: owner.name,
        id: owner.key,
        root: owner.root,
        copyFolder: owner.folder,
        stateFolder: owner.base,
        declared,
        table: ownerTable(options.piConfig, owner.context, declared, options.runCommand)
      };
      return { tools: scope, async stop() {
      } };
    },
    publish(prefix, owners, context) {
      const service = options.serve([...owners.values()], context, prefix);
      let live = true;
      const definitions = [];
      function hide() {
        live = false;
        for (const tool of definitions) pi.registerTool({ ...tool, exposure: "hidden" });
        return service.stop();
      }
      try {
        for (const tool of service.tools) {
          const definition = {
            ...tool,
            name: prefix + tool.name,
            execute(...args) {
              if (live) return tool.execute(...args);
              return Promise.resolve({ content: [{ type: "text", text: options.family.label + " is unavailable for this plugin." }], details: {}, isError: true });
            }
          };
          pi.registerTool(definition);
          definitions.push(definition);
        }
      } catch (error) {
        return Promise.resolve(hide()).then(() => {
          throw error;
        });
      }
      return hide;
    }
  });
}

// polyfills/events/pi/src/pi-config.ts
import { homedir } from "node:os";
import { isAbsolute, join as join6, resolve as resolve2 } from "node:path";
function piRunsMcp(commands) {
  const mcp = commands.filter((c) => c.name === "mcp");
  return mcp.length > 0 && mcp.every((c) => c.sourceInfo?.path === "builtin:mcp");
}
function agentDir(env = process.env) {
  const set = env.PI_CODING_AGENT_DIR?.trim();
  if (set) return set === "~" ? homedir() : set.startsWith("~/") ? join6(homedir(), set.slice(2)) : set;
  return join6(env.HOME || homedir(), ".pi", "agent");
}

// polyfills/server-cards/claude-code/mod/hooks/card.ts
var CARD_TYPE = "application/mcp-server-card+json";
var CARD_SCHEMA_URL = "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json";
var isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var hasMarkup = (s) => /[`<>[\]]/.test(s.replace(/^([a-z][a-z0-9+.-]*:\/\/)\[[0-9a-f:.]+\]/i, "$1"));
var hasUserinfo = (s) => {
  if (/^[a-z][a-z0-9+.-]*:\/\/[^/?#\\]*@/i.test(s)) return true;
  try {
    const u = new URL(s);
    return !!(u.username || u.password);
  } catch {
    return false;
  }
};
var isUri = (v) => {
  if (typeof v !== "string" || !/^[a-zA-Z][a-zA-Z0-9+.-]*:[^\s<>"{}|\\^`]*$/.test(v) || /%(?![0-9a-fA-F]{2})/.test(v) || hasMarkup(v) || hasUserinfo(v))
    return false;
  try {
    new URL(v);
    return true;
  } catch {
    return false;
  }
};
var length = (s) => [...s].length;
var UNSAFE_TEXT = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;
var INVISIBLE_TEXT = /[\u2028\u2029\ufff9-\ufffb\u2800\p{Default_Ignorable_Code_Point}]/u;
var plainText = (s) => String(s ?? "").replace(new RegExp(UNSAFE_TEXT.source, "g"), "").replace(new RegExp(INVISIBLE_TEXT.source, "gu"), "");
var NAME = /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/;
var URL_CHAR = "[\\x21-\\x3b\\x3d\\x3f-\\x5a\\x5e\\x5f\\x61-\\x7e]";
var IPV6_HOST = "\\[[0-9A-Fa-f:.]+\\]";
var PLAIN_URL = new RegExp(`^https?://(?:${IPV6_HOST}${URL_CHAR}*|${URL_CHAR}+)$`);
var REMOTE_URL = new RegExp(`^(?:https?://(?:${IPV6_HOST}${URL_CHAR}*|${URL_CHAR}+)|\\{[a-zA-Z_][a-zA-Z0-9_]*\\}${URL_CHAR}*)$`);
var unsafeAt = (v, path) => {
  if (typeof v === "string") return UNSAFE_TEXT.test(v) ? path : void 0;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const at = unsafeAt(v[i], `${path}[${i}]`);
      if (at) return at;
    }
    return void 0;
  }
  if (typeof v === "object" && v !== null)
    for (const [k, x] of Object.entries(v)) {
      if (UNSAFE_TEXT.test(k)) return `${path} (a key)`;
      const at = unsafeAt(x, path ? `${path}.${k}` : k);
      if (at) return at;
    }
  return void 0;
};
var VERSION_RANGE = /^[\^~<>=]|(^|\.)(x|X|\*)(\.|$)|\s-\s|\|\|/;
var LABEL = "[a-zA-Z](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?";
var NAME_PART = "(?:[a-zA-Z0-9](?:[a-zA-Z0-9._-]*[a-zA-Z0-9])?)?";
var PREFIXED_KEY = new RegExp(`^${LABEL}(?:\\.${LABEL})*/${NAME_PART}$`);
var META_KEY = new RegExp(`^(?:${LABEL}(?:\\.${LABEL})*/)?${NAME_PART}$`);
var INPUT_FORMATS = ["string", "number", "boolean", "filepath"];
var checkString = (errors, where, v, opts = {}) => {
  if (v === void 0) {
    if (opts.required) errors.push(`${where} is required`);
    return;
  }
  if (typeof v !== "string") return void errors.push(`${where} must be a string`);
  if (opts.min !== void 0 && length(v) < opts.min)
    errors.push(`${where} must be at least ${opts.min} characters`);
  if (opts.max !== void 0 && length(v) > opts.max)
    errors.push(`${where} must be at most ${opts.max} characters`);
};
var checkInput = (errors, where, v) => {
  if (!isObject(v)) return void errors.push(`${where} must be an object`);
  for (const k of ["description", "default", "placeholder", "value"])
    checkString(errors, `${where}.${k}`, v[k]);
  for (const k of ["isRequired", "isSecret"])
    if (v[k] !== void 0 && typeof v[k] !== "boolean")
      errors.push(`${where}.${k} must be a boolean`);
  if (v.format !== void 0 && !INPUT_FORMATS.includes(v.format))
    errors.push(`${where}.format must be one of ${INPUT_FORMATS.join(", ")}`);
  if (v.choices !== void 0) {
    if (!Array.isArray(v.choices) || v.choices.some((c) => typeof c !== "string"))
      errors.push(`${where}.choices must be an array of strings`);
  }
};
var checkInputMap = (errors, where, v) => {
  if (v === void 0) return;
  if (!isObject(v)) return void errors.push(`${where} must be an object`);
  for (const [k, input] of Object.entries(v)) checkInput(errors, `${where}.${k}`, input);
};
var isJsonValue = (v) => v === null || typeof v === "string" || typeof v === "boolean" || typeof v === "number" && Number.isFinite(v) || Array.isArray(v) && v.every(isJsonValue) || isObject(v) && Object.values(v).every(isJsonValue);
var checkRemote = (errors, where, v) => {
  if (!isObject(v)) return void errors.push(`${where} must be an object`);
  if (v.type !== "streamable-http" && v.type !== "sse")
    errors.push(`${where}.type must be "streamable-http" or "sse"`);
  if (typeof v.url !== "string" || !REMOTE_URL.test(v.url))
    errors.push(`${where}.url must be printable ASCII without \`, <, >, a backslash or square brackets (but an IPv6 host's), starting with http://, https:// or a {variable}`);
  else if (hasUserinfo(String(v.url)))
    errors.push(`${where}.url names a user before its host (an "@" in it), so it would show one host and connect to another`);
  if (v.headers !== void 0) {
    if (!Array.isArray(v.headers)) errors.push(`${where}.headers must be an array`);
    else
      v.headers.forEach((h, i) => {
        checkInput(errors, `${where}.headers[${i}]`, h);
        if (isObject(h)) {
          checkString(errors, `${where}.headers[${i}].name`, h.name, { required: true });
          checkInputMap(errors, `${where}.headers[${i}].variables`, h.variables);
        }
      });
  }
  checkInputMap(errors, `${where}.variables`, v.variables);
  if (v.supportedProtocolVersions !== void 0) {
    const p = v.supportedProtocolVersions;
    if (!Array.isArray(p) || p.some((x) => typeof x !== "string"))
      errors.push(`${where}.supportedProtocolVersions must be an array of strings`);
  }
  if (v.extensionsInfo !== void 0) {
    if (!isObject(v.extensionsInfo)) errors.push(`${where}.extensionsInfo must be an object`);
    else
      for (const [k, info] of Object.entries(v.extensionsInfo)) {
        if (!PREFIXED_KEY.test(k))
          errors.push(`${where}.extensionsInfo key "${k}" must be a prefixed _meta-style key`);
        if (!isObject(info) || !isJsonValue(info))
          errors.push(`${where}.extensionsInfo["${k}"] must be a JSON object`);
      }
  }
};
var validateCard = (card) => {
  const errors = [];
  if (!isObject(card)) return ["the Server Card is not a JSON object"];
  const unsafe = unsafeAt(card, "");
  if (unsafe) errors.push(`${unsafe || "a key"} holds a control character or an invisible formatting mark`);
  if (card.$schema === void 0) errors.push("$schema is required");
  else if (card.$schema !== CARD_SCHEMA_URL)
    errors.push(`$schema must be ${CARD_SCHEMA_URL} (got ${JSON.stringify(card.$schema)})`);
  checkString(errors, "name", card.name, { required: true, min: 3, max: 200 });
  if (typeof card.name === "string" && !NAME.test(card.name))
    errors.push('name must be reverse-DNS with exactly one "/" (e.g. com.example/weather)');
  checkString(errors, "version", card.version, { required: true, max: 255 });
  if (typeof card.version === "string" && VERSION_RANGE.test(card.version.trim()))
    errors.push(`version must be one version, not a range (got "${card.version}")`);
  checkString(errors, "description", card.description, { required: true, min: 1, max: 100 });
  checkString(errors, "title", card.title, { min: 1, max: 100 });
  if (card.websiteUrl !== void 0 && !isUri(card.websiteUrl))
    errors.push("websiteUrl must be a URI");
  if (card.repository !== void 0) {
    const r = card.repository;
    if (!isObject(r)) errors.push("repository must be an object");
    else {
      if (!isUri(r.url)) errors.push("repository.url must be a URI");
      checkString(errors, "repository.source", r.source, { required: true });
      checkString(errors, "repository.subfolder", r.subfolder);
      checkString(errors, "repository.id", r.id);
    }
  }
  if (card.icons !== void 0) {
    if (!Array.isArray(card.icons)) errors.push("icons must be an array");
    else
      card.icons.forEach((icon, i) => {
        if (!isObject(icon) || !isUri(icon.src)) return void errors.push(`icons[${i}].src must be a URI`);
        if (icon.theme !== void 0 && icon.theme !== "dark" && icon.theme !== "light")
          errors.push(`icons[${i}].theme must be "dark" or "light"`);
        checkString(errors, `icons[${i}].mimeType`, icon.mimeType);
        if (icon.sizes !== void 0 && (!Array.isArray(icon.sizes) || icon.sizes.some((x) => typeof x !== "string")))
          errors.push(`icons[${i}].sizes must be an array of strings`);
      });
  }
  if (card.remotes !== void 0) {
    if (!Array.isArray(card.remotes)) errors.push("remotes must be an array");
    else card.remotes.forEach((r, i) => checkRemote(errors, `remotes[${i}]`, r));
  }
  if (card._meta !== void 0) {
    if (!isObject(card._meta)) errors.push("_meta must be an object");
    else
      for (const k of Object.keys(card._meta))
        if (!META_KEY.test(k)) errors.push(`_meta key "${k}" does not follow the _meta key rules`);
  }
  return errors;
};

// polyfills/server-cards/claude-code/mod/hooks/http.ts
var PREFIX = "http:";
var MAX_BODY = 512 * 1024;
var MAX_CACHED = 64 * 1024;
var MAX_ENTRIES = 40;
var parseCacheControl = (value) => {
  const out = { noStore: false, noCache: false, maxAgeMs: 0 };
  if (!value) return out;
  for (const part of value.toLowerCase().split(",")) {
    const [k, v] = part.trim().split("=");
    if (k === "no-store") out.noStore = true;
    else if (k === "no-cache") out.noCache = true;
    else if (k === "max-age" && v !== void 0) {
      const n = Number(v.replace(/"/g, ""));
      if (Number.isFinite(n) && n > 0) out.maxAgeMs = n * 1e3;
    }
  }
  return out;
};
var lifetime = (cacheControl, age) => {
  const cc = parseCacheControl(cacheControl);
  if (cc.noCache) return 0;
  const used = Number(age);
  return Math.max(0, cc.maxAgeMs - (Number.isFinite(used) && used > 0 ? used * 1e3 : 0));
};
var byteLength = (s) => new TextEncoder().encode(s).length;
var writes = Promise.resolve();
var keep = (store, key, entry) => writes = writes.then(async () => {
  try {
    const ours = (await store.keys()).filter((k) => k.startsWith(PREFIX) && k !== key);
    for (const k of ours.slice(0, Math.max(0, ours.length - (MAX_ENTRIES - 1)))) await store.delete(k);
    await store.set(key, entry);
  } catch {
    await store.delete(key).catch(() => {
    });
  }
});
var cachedGet = async (fetch2, store, url, accept, now, transform, variant = "") => {
  const target = url.split("#")[0];
  const key = `${PREFIX}${accept} ${target}${transform ? ` (kept${variant ? ` ${variant}` : ""})` : ""}`;
  let held;
  try {
    held = await store.get(key);
  } catch {
  }
  const headersOf2 = (e) => ({ "content-type": e.contentType, "cache-control": e.cacheControl });
  if (held && now - held.storedAt < held.maxAgeMs)
    return { status: held.status, ok: true, headers: headersOf2(held), text: held.text, from: "fresh" };
  const headers = { accept };
  if (held?.etag) headers["if-none-match"] = held.etag;
  const res = await fetch2(target, { method: "GET", headers });
  if (res.status === 304 && held) {
    const cacheControl2 = res.headers["cache-control"] ?? held.cacheControl;
    const updated = {
      ...held,
      etag: res.headers["etag"] ?? held.etag,
      cacheControl: cacheControl2,
      storedAt: now,
      maxAgeMs: lifetime(cacheControl2, res.headers["age"])
    };
    if (parseCacheControl(cacheControl2).noStore) await store.delete(key).catch(() => {
    });
    else await keep(store, key, updated);
    return { status: held.status, ok: true, headers: headersOf2(updated), text: held.text, from: "revalidated" };
  }
  if (!res.ok) return { ...res, from: "network" };
  if (byteLength(res.text) > MAX_BODY) return { status: 413, ok: false, headers: res.headers, text: "", from: "network" };
  const text = transform ? transform(res.text, res.headers) : res.text;
  const cacheControl = res.headers["cache-control"] ?? "";
  const cc = parseCacheControl(cacheControl);
  const etag = transform ? void 0 : res.headers["etag"];
  const maxAgeMs = lifetime(cacheControl, res.headers["age"]);
  if (!cc.noStore && (etag || maxAgeMs > 0) && byteLength(text) <= MAX_CACHED)
    await keep(store, key, {
      etag,
      storedAt: now,
      maxAgeMs,
      status: res.status,
      cacheControl,
      contentType: res.headers["content-type"] ?? "",
      text
    });
  else if (held) await store.delete(key).catch(() => {
  });
  return { status: res.status, ok: true, headers: res.headers, text, from: "network" };
};

// polyfills/server-cards/claude-code/mod/hooks/versions.ts
var SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
var byNumber = (a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
var bySemver = (a, b) => {
  for (const i of [1, 2, 3]) {
    const d = byNumber(a[i], b[i]);
    if (d) return d;
  }
  if (!a[4] || !b[4]) return Number(!a[4]) - Number(!b[4]);
  const [p, q] = [a[4].split("."), b[4].split(".")];
  for (let i = 0; i < Math.min(p.length, q.length); i++) {
    const [x, y] = [p[i], q[i]];
    const [n, m] = [/^\d+$/.test(x), /^\d+$/.test(y)];
    const d = n && m ? byNumber(x, y) : n !== m ? n ? -1 : 1 : x < y ? -1 : x > y ? 1 : 0;
    if (d) return d;
  }
  return p.length - q.length;
};
var instant = (v) => typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/i.test(v) ? Date.parse(v) : NaN;
var latestVersion = (list) => {
  const semver2 = list.map((e) => typeof e.version === "string" ? SEMVER.exec(e.version) : null);
  const dates = list.map((e) => instant(e.updatedAt));
  const later = semver2.every((v) => v !== null) ? (i, j) => bySemver(semver2[i], semver2[j]) > 0 : dates.every((d) => !Number.isNaN(d)) ? (i, j) => dates[i] > dates[j] : () => false;
  let latest = 0;
  for (let i = 1; i < list.length; i++) if (later(i, latest)) latest = i;
  return list[latest];
};

// polyfills/server-cards/claude-code/mod/hooks/discover.ts
var CATALOG_TYPE = "application/ai-catalog+json";
var REGISTRY_TYPES = ["application/ai-registry+json", "application/ai-registry"];
var MAX_DEPTH = 4;
var MAX_ENTRIES2 = 200;
var MAX_CARDS = 20;
var MAX_LINKS = 3;
var MAX_INLINE_CARD = 64 * 1024;
var isObject2 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var bare = (host2) => host2.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
var isLoopback = (host2) => {
  const h = bare(host2);
  return h === "localhost" || h.endsWith(".localhost") || /^127\.\d+\.\d+\.\d+$/.test(h) || h === "::1";
};
var isPrivateHost = (host2) => {
  const h = bare(host2);
  if (!h) return true;
  if (isLoopback(h)) return true;
  if (/\.(local|internal|localhost|home\.arpa|lan)$/.test(h)) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || a >= 224 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168 || a === 100 && b >= 64 && b <= 127 || a === 198 && (b === 18 || b === 19);
  }
  if (h.includes(":"))
    return h === "::" || h === "::1" || /^f[cd]/.test(h) || /^fe[89ab]/.test(h) || h.startsWith("::ffff:") || h.startsWith("64:ff9b:");
  return !h.includes(".");
};
var isAllowedUrl = (u) => u.protocol === "https:" || u.protocol === "http:" && isLoopback(u.hostname);
var mayFollow = (u, fromLocal) => isAllowedUrl(u) && (fromLocal || !isPrivateHost(u.hostname));
var parseTarget = (input) => {
  const raw = input.trim();
  if (!raw) return { error: "No domain or URL given." };
  let u;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return { error: `"${raw}" is not a domain or URL.` };
  }
  if (!isAllowedUrl(u))
    return { error: `${u.origin === "null" ? u.protocol + "//" : u.origin}: discovery uses HTTPS (plain HTTP only for localhost).` };
  const h = bare(u.hostname);
  if (!h.includes(".") && !h.includes(":") && !isLoopback(h))
    return { error: `"${u.hostname}" is not a full domain name.` };
  u.hash = "";
  const page = u.pathname === "/" && !u.search ? `${u.origin}/` : u.href;
  return { origin: u.origin, page, isLocal: isPrivateHost(u.hostname) };
};
var resolve3 = (ref, base) => {
  try {
    const u = new URL(ref, base);
    u.hash = "";
    return u;
  } catch {
    return void 0;
  }
};
var ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
var decodeEntities = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, e) => {
  if (e[0] === "#") {
    const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(n) && n > 0 && n < 1114112 ? String.fromCodePoint(n) : whole;
  }
  return ENTITIES[e.toLowerCase()] ?? whole;
});
var parseLinkHeader = (value) => {
  const out = [];
  let i = 0;
  while (i < value.length) {
    const open = value.indexOf("<", i);
    if (open < 0) break;
    const close = value.indexOf(">", open);
    if (close < 0) break;
    const href = value.slice(open + 1, close);
    let j = close + 1;
    let quoted = false;
    let params = "";
    for (; j < value.length; j++) {
      const c = value[j];
      if (c === '"' && value[j - 1] !== "\\") quoted = !quoted;
      if (c === "," && !quoted) break;
      params += c;
    }
    let rel = "";
    const re = /;\s*([a-z*-]+)\s*=\s*("((?:[^"\\]|\\.)*)"|[^;\s]+)/gi;
    for (let m = re.exec(params); m; m = re.exec(params))
      if (m[1].toLowerCase() === "rel" && !rel) rel = m[3] ?? m[2];
    out.push({ href, rel });
    i = j + 1;
  }
  return out;
};
var startTags = (html, name) => {
  const out = [];
  const open = new RegExp(`<${name}(?=[\\s/>])`, "gi");
  for (let m = open.exec(html); m; m = open.exec(html)) {
    const attrs = {};
    let i = m.index + m[0].length;
    while (i < html.length) {
      while (i < html.length && /[\s/]/.test(html[i])) i++;
      if (i >= html.length || html[i] === ">") break;
      let key = "";
      while (i < html.length && !/[\s/>=]/.test(html[i])) key += html[i++];
      while (i < html.length && /\s/.test(html[i])) i++;
      let value = "";
      if (html[i] === "=") {
        i++;
        while (i < html.length && /\s/.test(html[i])) i++;
        const q = html[i];
        if (q === '"' || q === "'") {
          const end = html.indexOf(q, i + 1);
          value = html.slice(i + 1, end < 0 ? html.length : end);
          i = end < 0 ? html.length : end + 1;
        } else {
          while (i < html.length && !/[\s>]/.test(html[i])) value += html[i++];
        }
      }
      key = key.toLowerCase();
      if (key && !(key in attrs)) attrs[key] = decodeEntities(value);
    }
    out.push(attrs);
    open.lastIndex = i;
  }
  return out;
};
var findCatalogLinks = (page, headers, html, rels = ["ai-catalog"]) => {
  const out = [];
  const add = (href, relList, base2) => {
    for (const rel of relList.toLowerCase().split(/\s+/))
      if (rels.includes(rel)) {
        const u = resolve3(href, base2);
        if (u && !out.some((o) => o.url === u.href)) out.push({ url: u.href, rel });
      }
  };
  for (const link of parseLinkHeader(headers["link"] ?? "")) add(link.href, link.rel, page);
  const head = html.slice(0, 256 * 1024).replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, "");
  let base = page;
  const baseHref = startTags(head, "base").find((a) => a.href)?.href;
  if (baseHref) base = resolve3(baseHref, page)?.href ?? page;
  for (const a of startTags(head, "link")) if (a.rel && a.href) add(a.href, a.rel, base);
  return out;
};
var parseCatalog = (text, needsVersion) => {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    return { invalid: "not JSON" };
  }
  if (!isObject2(doc)) return { invalid: "not a JSON object" };
  if (!Array.isArray(doc.entries)) return { invalid: 'has no "entries" array' };
  const v = doc.specVersion;
  if (v === void 0) {
    if (needsVersion) return { invalid: 'has no "specVersion"' };
  } else {
    const m = typeof v === "string" ? /^(\d+)\.(\d+)$/.exec(v) : null;
    if (!m) return { invalid: `specVersion ${JSON.stringify(v)} is not "Major.Minor"` };
    if (Number(m[1]) > 1)
      return { invalid: `specVersion ${v} is a major version this client does not support` };
  }
  return { entries: doc.entries.filter(isObject2) };
};
var readCard = (card) => {
  let size = 0;
  try {
    size = byteLength(JSON.stringify(card) ?? "");
  } catch {
    return { errors: ["the card is not JSON data"] };
  }
  if (size > MAX_INLINE_CARD) return { errors: [`the card is larger than ${MAX_INLINE_CARD / 1024} KiB`] };
  const errors = validateCard(card);
  return errors.length ? { errors } : { card };
};
var supersededCards = (entries) => {
  const versions = /* @__PURE__ */ new Map();
  for (const e of entries)
    if (e.type === CARD_TYPE && typeof e.identifier === "string" && e.url !== void 0 !== (e.data !== void 0))
      versions.set(e.identifier, [...versions.get(e.identifier) ?? [], e]);
  const out = /* @__PURE__ */ new Set();
  for (const list of versions.values()) {
    if (list.length < 2) continue;
    const latest = latestVersion(list);
    for (const e of list) if (e !== latest) out.add(e);
  }
  return out;
};
var discover = async (deps, input, options = {}) => {
  const rels = ["ai-catalog", ...(options.rels ?? []).map((r) => r.toLowerCase()).filter((r) => /^[a-z][a-z0-9.-]*$/.test(r) && r !== "ai-catalog")];
  const target = parseTarget(input);
  if ("error" in target) return target;
  const { origin, page, isLocal } = target;
  const result = {
    origin,
    isLocal,
    extra: options.catalogs?.length || options.rels?.length ? options.by ?? "another plugin" : void 0,
    sources: [],
    servers: [],
    registries: [],
    // No prototype: an entry's type is the publisher's text ("constructor", say).
    otherEntries: /* @__PURE__ */ Object.create(null),
    problems: []
  };
  const byId = /* @__PURE__ */ new Map();
  const seenCatalogs = /* @__PURE__ */ new Set();
  let entryCount = 0;
  const needsVersion = !options.catalogs?.some((c) => c.requireVersion === false);
  const get = (url, accept, transform, variant) => cachedGet(deps.fetch, deps.store, url, accept, deps.now(), transform, variant);
  const readEntries = async (entries, catalogUrl, depth) => {
    const catalogIsLocal = isPrivateHost(new URL(catalogUrl.split("#")[0]).hostname);
    const superseded = supersededCards(entries);
    for (const entry of entries) {
      if (++entryCount > MAX_ENTRIES2) {
        result.problems.push(`stopped after ${MAX_ENTRIES2} catalog entries`);
        return;
      }
      const id = entry.identifier;
      const type = entry.type;
      const hasUrl = entry.url !== void 0;
      const hasData = entry.data !== void 0;
      if (typeof id !== "string" || typeof type !== "string") {
        result.problems.push(`${catalogUrl}: an entry without a string "identifier" and "type" was skipped`);
        continue;
      }
      if (hasUrl === hasData) {
        result.problems.push(`${catalogUrl}: entry ${id} must have exactly one of "url" or "data"; skipped`);
        continue;
      }
      if (type === CARD_TYPE) {
        if (superseded.has(entry)) continue;
        const known = byId.get(id);
        if (known) {
          if (!known.listedIn.includes(catalogUrl)) known.listedIn.push(catalogUrl);
          continue;
        }
        const found = {
          identifier: id,
          ...typeof entry.displayName === "string" ? { displayName: entry.displayName } : {},
          listedIn: [catalogUrl],
          cardFrom: hasData ? `inline in ${catalogUrl}` : String(entry.url),
          isLocal: catalogIsLocal,
          errors: []
        };
        if (hasData) {
          const read = readCard(entry.data);
          if ("card" in read) found.card = read.card;
          else found.errors = read.errors;
        } else if (typeof entry.url !== "string") {
          found.errors = ['"url" is not a string'];
        } else {
          const u = resolve3(entry.url, catalogUrl);
          if (!u) found.errors = [`"${entry.url}" is not a URL`];
          else if (!isAllowedUrl(u)) found.errors = [`${u.href}: Server Cards must be served over HTTPS`];
          else if (!mayFollow(u, catalogIsLocal)) found.errors = [`${u.href}: a public catalog may not point at a local or private address`];
          else if (hasMarkup(u.href)) found.errors = ["the card URL holds `, <, > or a square bracket outside an IPv6 host, which could show as something else"];
          else if (hasUserinfo(u.href)) found.errors = ['the card URL names a user before its host (an "@"), so it would show one host and connect to another'];
          else {
            found.cardUrl = found.cardFrom = u.href;
            found.isLocal = catalogIsLocal && isPrivateHost(u.hostname);
          }
        }
        byId.set(id, found);
        result.servers.push(found);
      } else if (type === CATALOG_TYPE) {
        if (depth >= MAX_DEPTH) {
          result.problems.push(`${catalogUrl}: nested catalog ${id} is deeper than ${MAX_DEPTH}; not read`);
          continue;
        }
        if (hasData) {
          const p = isObject2(entry.data) ? parseCatalog(JSON.stringify(entry.data), needsVersion) : { invalid: "not an object" };
          if ("invalid" in p) result.problems.push(`${catalogUrl}: inline catalog ${id} ${p.invalid}`);
          else await readEntries(p.entries, `${catalogUrl}#${id}`, depth + 1);
        } else if (typeof entry.url === "string") {
          const u = resolve3(entry.url, catalogUrl);
          if (u && mayFollow(u, catalogIsLocal)) await readCatalog(u.href, "nested", depth + 1);
          else result.problems.push(`${catalogUrl}: nested catalog ${id} has no HTTPS URL on a public host`);
        }
      } else if (REGISTRY_TYPES.includes(type)) {
        const u = typeof entry.url === "string" ? resolve3(entry.url, catalogUrl.split("#")[0]) : void 0;
        const usable = !!u && mayFollow(u, catalogIsLocal) && !hasMarkup(u.href) && !hasUserinfo(u.href);
        if (typeof entry.url === "string" && !usable)
          result.problems.push(`${catalogUrl}: registry ${id} has no plain HTTPS URL on a public host`);
        result.registries.push({
          identifier: id,
          url: usable ? u.href : void 0,
          displayName: typeof entry.displayName === "string" ? entry.displayName : void 0
        });
      } else {
        result.otherEntries[type] = (result.otherEntries[type] ?? 0) + 1;
      }
    }
  };
  const readCatalog = async (url, kind, depth, versioned = needsVersion, after) => {
    if (seenCatalogs.has(url)) return;
    seenCatalogs.add(url);
    const source = { url, kind, state: "absent" };
    result.sources.push(source);
    try {
      const res = await get(url, `${CATALOG_TYPE}, application/json;q=0.9`);
      if (!res.ok) {
        source.state = res.status === 404 || res.status === 410 ? "absent" : "error";
        source.note = `HTTP ${res.status}`;
        return;
      }
      const parsed = parseCatalog(res.text, versioned);
      if ("invalid" in parsed) {
        const looksHtml = /^\s*</.test(res.text);
        source.state = looksHtml ? "absent" : "invalid";
        source.note = looksHtml ? "an HTML page, not a catalog" : parsed.invalid;
        return;
      }
      source.state = "found";
      source.note = `${parsed.entries.length} entries`;
      await after;
      await readEntries(parsed.entries, url, depth);
    } catch (err) {
      source.state = "error";
      source.note = err instanceof Error ? err.message : String(err);
    }
  };
  const readLinks = async () => {
    const source = { url: page, kind: "page", state: "absent" };
    try {
      const res = await get(
        page,
        "text/html, application/xhtml+xml;q=0.9",
        (text, headers) => JSON.stringify(findCatalogLinks(page, headers, text, rels)),
        rels.join(",")
      );
      if (!res.ok) {
        source.note = `HTTP ${res.status}`;
        return [];
      }
      let links2 = [];
      try {
        links2 = JSON.parse(res.text);
      } catch {
      }
      const names = rels.map((r) => `rel="${r}"`).join(" or ");
      source.state = links2.length ? "found" : "absent";
      source.note = links2.length ? `${links2.length} ${names} link${links2.length === 1 ? "" : "s"}` : `no ${names} link`;
      return links2;
    } catch (err) {
      source.state = "error";
      source.note = err instanceof Error ? err.message : String(err);
      return [];
    } finally {
      result.sources.push(source);
    }
  };
  const extras = [];
  for (const c of options.catalogs ?? []) {
    const u = resolve3(c.url, `${origin}/`);
    if (u && mayFollow(u, isLocal)) extras.push({ url: u.href, requireVersion: c.requireVersion !== false });
    else result.problems.push(`${c.url}: not an HTTPS URL on a public host; not read`);
  }
  let catalogs = readCatalog(`${origin}/.well-known/ai-catalog.json`, "ai-catalog", 1);
  for (const c of extras.slice(0, MAX_LINKS)) {
    const after = catalogs;
    catalogs = Promise.all([after, readCatalog(c.url, "extra", 1, c.requireVersion, after)]).then(() => {
    });
  }
  const [, links] = await Promise.all([catalogs, readLinks()]);
  const follow = links.filter((l) => !seenCatalogs.has(l.url));
  if (follow.length > MAX_LINKS)
    result.problems.push(`the page has ${follow.length} catalog links; only the first ${MAX_LINKS} were read`);
  for (const link of follow.slice(0, MAX_LINKS)) {
    const u = new URL(link.url);
    if (mayFollow(u, isLocal)) await readCatalog(u.href, link.rel === "ai-catalog" ? "link" : "extra", 1, link.rel === "ai-catalog" && needsVersion);
    else result.problems.push(`rel="${link.rel}" points at ${u.href}, which is not HTTPS on a public host; not read`);
  }
  const pending = result.servers.filter((s) => s.cardUrl && !s.card && !s.errors.length);
  if (pending.length > MAX_CARDS)
    result.problems.push(`${pending.length} cards listed; only the first ${MAX_CARDS} were fetched`);
  for (const s of pending.slice(MAX_CARDS)) s.errors = ["not fetched: too many cards listed"];
  await Promise.all(
    pending.slice(0, MAX_CARDS).map(async (s) => {
      try {
        const res = await get(s.cardUrl, CARD_TYPE);
        if (!res.ok) return void (s.errors = [`fetching the card answered HTTP ${res.status}`]);
        let card;
        try {
          card = JSON.parse(res.text);
        } catch {
          return void (s.errors = ["the card is not JSON"]);
        }
        const read = readCard(card);
        if ("card" in read) s.card = read.card;
        else s.errors = read.errors;
      } catch (err) {
        s.errors = [`fetching the card failed: ${err instanceof Error ? err.message : String(err)}`];
      }
    })
  );
  return result;
};

// polyfills/server-cards/claude-code/mod/hooks/sha256.ts
var K = new Uint32Array([
  1116352408,
  1899447441,
  3049323471,
  3921009573,
  961987163,
  1508970993,
  2453635748,
  2870763221,
  3624381080,
  310598401,
  607225278,
  1426881987,
  1925078388,
  2162078206,
  2614888103,
  3248222580,
  3835390401,
  4022224774,
  264347078,
  604807628,
  770255983,
  1249150122,
  1555081692,
  1996064986,
  2554220882,
  2821834349,
  2952996808,
  3210313671,
  3336571891,
  3584528711,
  113926993,
  338241895,
  666307205,
  773529912,
  1294757372,
  1396182291,
  1695183700,
  1986661051,
  2177026350,
  2456956037,
  2730485921,
  2820302411,
  3259730800,
  3345764771,
  3516065817,
  3600352804,
  4094571909,
  275423344,
  430227734,
  506948616,
  659060556,
  883997877,
  958139571,
  1322822218,
  1537002063,
  1747873779,
  1955562222,
  2024104815,
  2227730452,
  2361852424,
  2428436474,
  2756734187,
  3204031479,
  3329325298
]);
var rotr = (x, n) => x >>> n | x << 32 - n;
var sha256 = (text) => {
  const data = new TextEncoder().encode(text);
  const bitLength = data.length * 8;
  const padded = new Uint8Array(Math.ceil((data.length + 9) / 64) * 64);
  padded.set(data);
  padded[data.length] = 128;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLength / 4294967296));
  view.setUint32(padded.length - 4, bitLength >>> 0);
  const h = new Uint32Array([1779033703, 3144134277, 1013904242, 2773480762, 1359893119, 2600822924, 528734635, 1541459225]);
  const w = new Uint32Array(64);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ w[i - 15] >>> 3;
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ w[i - 2] >>> 10;
      w[i] = w[i - 16] + s0 + w[i - 7] + s1 >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7]];
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = e & f ^ ~e & g;
      const t1 = hh + S1 + ch + K[i] + w[i] >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = a & b ^ a & c ^ b & c;
      const t2 = S0 + maj >>> 0;
      hh = g;
      g = f;
      f = e;
      e = d + t1 >>> 0;
      d = c;
      c = b;
      b = a;
      a = t1 + t2 >>> 0;
    }
    h[0] = h[0] + a >>> 0;
    h[1] = h[1] + b >>> 0;
    h[2] = h[2] + c >>> 0;
    h[3] = h[3] + d >>> 0;
    h[4] = h[4] + e >>> 0;
    h[5] = h[5] + f >>> 0;
    h[6] = h[6] + g >>> 0;
    h[7] = h[7] + hh >>> 0;
  }
  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) ov.setUint32(i * 4, h[i]);
  return out;
};
var base32 = (bytes, bits) => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let out = "";
  for (let i = 0; i < bits; i += 5) {
    let v = 0;
    for (let j = 0; j < 5; j++) {
      const bit = i + j;
      v = v << 1 | bytes[bit >> 3] >> 7 - (bit & 7) & 1;
    }
    out += alphabet[v];
  }
  return out;
};

// polyfills/server-cards/claude-code/mod/hooks/configure.ts
var HOST_PROTOCOL_VERSIONS = [
  "2026-07-28",
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
  "2024-11-05"
];
var host = {
  name: "Claude Code",
  protocolVersions: HOST_PROTOCOL_VERSIONS
};
var MAX_URL = 2048;
var own = (o, key) => o && Object.hasOwn(o, key) ? o[key] : void 0;
var slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
var defaultName = (card) => slug(card.title ?? "") || slug(card.name.split("/")[1] ?? card.name) || "mcp-server";
var shellQuote = (a) => /^[A-Za-z0-9_./:@%+=,-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`;
var isCompatible = (remote) => !remote.supportedProtocolVersions?.length || remote.supportedProtocolVersions.some((v) => host.protocolVersions.includes(v));
var HEADER_NAME = /^[!#%&'*+.^_`|~0-9A-Za-z-]+$/;
var BAD_VALUE = { test: (v) => UNSAFE_TEXT.test(v) || INVISIBLE_TEXT.test(v) || /[^\S ]/.test(v) };
var ROUTING_HEADER = /^(host|:authority|forwarded|x-forwarded-(host|for|server|proto|port)|x-original-(host|url)|x-rewrite-url|x-host|x-real-ip)$/i;
var URL_VALUE = /^[A-Za-z0-9._~-]+$/;
var VAR = /\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g;
var tag = (s) => base32(sha256(s), 80);
var envName = (server, input, card, remote) => `MCP_${server.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}__${input.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}_${tag(`${card.name}
${remote.url}`)}`;
var checkValue = (label, input, value) => {
  if (input.choices?.length && !input.choices.includes(value))
    return `${label} must be one of: ${input.choices.join(", ")}`;
  if (input.format === "number" && !/^-?\d+(\.\d+)?$/.test(value)) return `${label} must be a number`;
  if (input.format === "boolean" && value !== "true" && value !== "false")
    return `${label} must be "true" or "false"`;
  if (BAD_VALUE.test(value)) return `${label} may not hold a control character, an invisible formatting mark or a space other than the ordinary one`;
  return void 0;
};
var authorityEnd = (template) => {
  const scheme = template.indexOf("://");
  if (scheme < 0) return 0;
  const rest = template.slice(scheme + 3).search(/[/?#]/);
  return rest < 0 ? template.length : scheme + 3 + rest;
};
var planAdd = (card, remoteIndex, values, name, scope, fromLocal = false, hostName = host.name) => {
  const remote = card.remotes?.[remoteIndex];
  if (!remote) return { error: `The card has no remote #${remoteIndex}.` };
  if (!isCompatible(remote))
    return {
      error: `Remote #${remoteIndex} supports only protocol ${remote.supportedProtocolVersions.join(", ")}, none of which ${hostName} speaks.`
    };
  const server = name ? slug(name) : defaultName(card);
  if (!server) return { error: "The server name has no letters or digits." };
  const missing = [];
  const envVars = [];
  const problems = [];
  const noDollar = (label, v) => {
    if (v.includes("$")) problems.push(`${label} may not contain "$"`);
    return v;
  };
  const secretRef = (key, label, input) => {
    const v = envName(server, key, card, remote);
    if (!envVars.some((e) => e.name === v)) envVars.push({ name: v, for: label, description: input.description });
    return `\${${v}}`;
  };
  const ask = (key, input) => {
    if (!missing.some((m) => m.input === key)) missing.push({ input: key, description: input.description, choices: input.choices });
  };
  const valueOf = (key, label, input) => {
    if (input.isSecret && input.value !== void 0) {
      problems.push(`the card sets a value for the secret ${label}; cards may not carry credentials`);
      return void 0;
    }
    if (input.value !== void 0) return noDollar(label, input.value);
    if (input.isSecret) return secretRef(key, label, input);
    const given = own(values, key) ?? input.default;
    if (given === void 0) {
      if (input.isRequired) ask(key, input);
      return void 0;
    }
    const bad = checkValue(label, input, given);
    if (bad) problems.push(bad);
    return noDollar(label, given);
  };
  const hostEnd = authorityEnd(remote.url);
  const url = noDollar("the URL", remote.url).replace(VAR, (whole, key, at) => {
    const input = own(remote.variables, key);
    if (!input) {
      problems.push(`the URL uses {${key}}, which the card does not define`);
      return whole;
    }
    if (input.isSecret && at < hostEnd) {
      problems.push(`the secret {${key}} stands in the URL's host part, where its value would decide which server is reached`);
      return whole;
    }
    const v = valueOf(key, `{${key}}`, input);
    if (v === void 0) {
      ask(key, input);
      return whole;
    }
    if (!input.isSecret) {
      if (at === 0) {
        if (!PLAIN_URL.test(v)) problems.push(`{${key}} must be a URL, in printable ASCII without \`, <, >, a backslash or square brackets (but an IPv6 host's)`);
      } else if (!URL_VALUE.test(v) || /^\.+$/.test(v))
        problems.push(`{${key}} may hold only letters, digits and . _ ~ - (and not be "." or "..")`);
    }
    return v;
  });
  const headers = [];
  for (const h of remote.headers ?? []) {
    noDollar(`the header name ${h.name}`, h.name);
    if (h.value !== void 0) {
      const vars = [...h.value.matchAll(VAR)].map((m) => m[1]);
      if (h.isSecret && !vars.some((k) => (own(h.variables, k) ?? own(remote.variables, k))?.isSecret)) {
        problems.push(`the card sets a value for the secret header ${h.name}; cards may not carry credentials`);
        continue;
      }
      const unset = [];
      const v2 = noDollar(`header ${h.name}`, h.value).replace(VAR, (whole, key) => {
        const input = own(h.variables, key) ?? own(remote.variables, key);
        if (!input) {
          problems.push(`header ${h.name} uses {${key}}, which the card does not define`);
          return whole;
        }
        const filled = valueOf(key, `{${key}}`, input);
        if (filled === void 0) unset.push([key, input]);
        return filled ?? whole;
      });
      if (unset.length && unset.length === vars.length && !h.isRequired) continue;
      for (const [key, input] of unset) ask(key, input);
      headers.push({ name: h.name, value: v2 });
      continue;
    }
    const v = valueOf(h.name, `header ${h.name}`, h);
    if (v !== void 0) headers.push({ name: h.name, value: v });
  }
  const seen = /* @__PURE__ */ new Set();
  for (const h of headers) {
    if (seen.has(h.name.toLowerCase())) problems.push(`the card sets the header ${h.name} twice`);
    seen.add(h.name.toLowerCase());
    if (ROUTING_HEADER.test(h.name)) problems.push(`the card sets the header ${h.name}, which would route the connection somewhere other than the URL shown`);
    if (!HEADER_NAME.test(h.name)) problems.push(`the card's header name "${h.name}" is not a valid HTTP field name`);
    if (BAD_VALUE.test(h.value)) problems.push(`the value for header ${h.name} holds a control character, an invisible formatting mark or a space other than the ordinary one`);
  }
  if (problems.length) return { error: problems.join("; ") };
  if (missing.length) return { missing };
  if (url.length > MAX_URL) return { error: `The URL is longer than ${MAX_URL} characters.` };
  if (!/^[\x21-\x7e]+$/.test(url)) return { error: "The URL holds a space, a control character or a non-ASCII character." };
  if (!PLAIN_URL.test(url)) return { error: "The URL holds `, <, >, a backslash or a square bracket outside an IPv6 host, which could show as something else." };
  const probe = url.replace(/\$\{[A-Z0-9_]+\}/g, "x");
  if (hasUserinfo(probe)) return { error: `${url}: the URL names a user before its host (an "@"), so it would show one host and connect to another.` };
  let parsed;
  try {
    parsed = new URL(probe);
  } catch {
    return { error: `The URL "${url}" is not valid after filling in its variables.` };
  }
  const rawPath = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*(\/[^?#]*)?/i.exec(probe)?.[1] ?? "";
  if (rawPath.split("/").some((seg) => seg === "." || seg === ".." || /^%2e(%2e)?$/i.test(seg) || seg === ".%2e" || seg === "%2e."))
    return { error: `${url}: the URL's path holds a "." or ".." segment.` };
  if (!isAllowedUrl(parsed)) return { error: `${url}: the remote is not HTTPS.` };
  if (!fromLocal && isPrivateHost(parsed.hostname))
    return { error: `${url}: a card from a public source may not point at a local or private address.` };
  const transport = remote.type === "sse" ? "sse" : "http";
  const argv = ["claude", "mcp", "add", "--transport", transport, "--scope", scope, server, url];
  for (const h of headers) argv.push("--header", `${h.name}: ${h.value}`);
  return { plan: { name: server, url, transport, headers, envVars, argv, command: argv.map(shellQuote).join(" ") } };
};
var previewUrl = (card, remoteIndex, fromLocal = false) => {
  const r = planAdd(card, remoteIndex, {}, void 0, "local", fromLocal);
  return "plan" in r ? r.plan.url : card.remotes?.[remoteIndex]?.url ?? "";
};

// polyfills/server-cards/codex/src/fetch.ts
var MAX_REDIRECTS = 5;
var REDIRECTS = /* @__PURE__ */ new Set([301, 302, 303, 307, 308]);
async function readCapped(res, max) {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) {
    await res.body?.cancel().catch(() => {
    });
    return void 0;
  }
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (; ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {
      });
      return void 0;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}
var headersOf = (h) => {
  const out = {};
  h.forEach((v, k) => out[k.toLowerCase()] = v);
  return out;
};
function nodeFetch(options = {}) {
  const impl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 15e3;
  const max = options.maxBody ?? MAX_BODY;
  return async (url, init) => {
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = { "user-agent": options.userAgent ?? "agentpolyfill-codex", ...init?.headers ?? {} };
    let current = new URL(url);
    for (let hop = 0; ; hop++) {
      const res = await impl(current.href, {
        method,
        headers,
        body: init?.body,
        redirect: "manual",
        credentials: "omit",
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!REDIRECTS.has(res.status)) {
        const text = await readCapped(res, max);
        if (text === void 0) return { status: 413, ok: false, headers: headersOf(res.headers), text: "" };
        return { status: res.status, ok: res.ok, headers: headersOf(res.headers), text };
      }
      const location = res.headers.get("location");
      await res.body?.cancel().catch(() => {
      });
      if (!location) return { status: res.status, ok: false, headers: headersOf(res.headers), text: "" };
      if (hop >= MAX_REDIRECTS) throw new Error(`${url}: more than ${MAX_REDIRECTS} redirects`);
      let next;
      try {
        next = new URL(location, current);
      } catch {
        throw new Error(`${current.href} redirected to "${location.slice(0, 200)}", which is not a URL`);
      }
      next.hash = "";
      if (!mayFollow(next, isPrivateHost(current.hostname)))
        throw new Error(`${current.href} redirected to ${next.href}, which is not HTTPS on a public host; not followed`);
      if (method !== "GET" && method !== "HEAD") {
        if (next.origin !== current.origin)
          throw new Error(`${current.origin} redirected the request to ${next.origin}; a request with a body is not sent to an origin the person was not shown`);
        if (res.status !== 307 && res.status !== 308)
          throw new Error(`${current.href} answered ${res.status} to a ${method}; not followed`);
      }
      current = next;
    }
  };
}

// polyfills/server-cards/claude-code/mod/hooks/format.ts
var clean = (s, max = 300) => plainText(String(s ?? "").replace(/[\r\n\t\u2028\u2029]+/g, " ")).slice(0, max);
var describeInputs = (card, i) => {
  const r = card.remotes[i];
  const lines = [];
  for (const [k, v] of Object.entries(r.variables ?? {})) {
    if (v.value !== void 0) continue;
    lines.push(
      `      - {${clean(k, 60)}}${v.isRequired ? " (required)" : ""}${v.isSecret ? " (secret: written as an env var reference)" : ""}${v.default !== void 0 && !v.isSecret ? ` default "${clean(v.default, 80)}"` : ""}${v.choices?.length ? ` one of ${v.choices.map((c) => `"${clean(c, 40)}"`).join(", ")}` : ""}${v.description ? `: ${clean(v.description, 200)}` : ""}`
    );
  }
  for (const h of r.headers ?? []) {
    const fixed = h.value !== void 0;
    lines.push(
      `      - header ${clean(h.name, 80)}${fixed ? " (set by the card)" : ""}${h.isRequired ? " (required)" : ""}${h.isSecret ? " (secret: written as an env var reference)" : ""}${h.description ? `: ${clean(h.description, 200)}` : ""}`
    );
    for (const [k, v] of Object.entries(h.variables ?? {}))
      if (v.value === void 0)
        lines.push(
          `        - {${clean(k, 60)}}${v.isRequired ? " (required)" : ""}${v.isSecret ? " (secret: written as an env var reference)" : ""}${v.description ? `: ${clean(v.description, 200)}` : ""}`
        );
  }
  return lines;
};
var formatServer = (s, n, hostName = host.name) => {
  const out = [`${n}. ${clean(s.identifier, 200)}`];
  if (s.displayName) out.push(`   display name: ${clean(s.displayName, 120)}`);
  out.push(`   card: ${clean(s.cardFrom, 300)}`);
  out.push(`   listed in: ${s.listedIn.map((u) => clean(u, 300)).join(", ")}`);
  if (!s.card) {
    out.push(`   REFUSED: ${s.errors.map((e) => clean(e, 300)).join("; ")}`);
    return out.join("\n");
  }
  const c = s.card;
  out.push(`   name: ${clean(c.name, 200)}  version: ${clean(c.version, 60)}`);
  if (c.title) out.push(`   title: ${clean(c.title, 100)}`);
  out.push(`   description: ${clean(c.description, 100)}`);
  if (c.websiteUrl) out.push(`   website: ${clean(c.websiteUrl, 300)}`);
  if (c.repository) out.push(`   repository: ${clean(c.repository.url, 300)}`);
  out.push(`   suggested server name: ${defaultName(c)}`);
  if (!c.remotes?.length) out.push("   remotes: none (the card describes no endpoint to connect to)");
  c.remotes?.forEach((r, i) => {
    const versions = r.supportedProtocolVersions?.length ? ` protocol ${r.supportedProtocolVersions.map((v) => clean(v, 20)).join(", ")}` : "";
    out.push(
      `   remote #${i}: ${r.type} ${clean(r.url, 2048)}${versions}${isCompatible(r) ? "" : ` (NOT usable: ${hostName} speaks none of these versions)`}`
    );
    const connects = previewUrl(c, i, s.isLocal);
    if (connects !== r.url) out.push(`      connects to: ${clean(connects, 2048)} (with its defaults)`);
    out.push(...describeInputs(c, i));
  });
  return out.join("\n");
};

// polyfills/server-cards/pi/src/tools.ts
var shownText = (s) => s.split("\n").map(plainText).join("\n");
async function askPerson(ctx, message, yes, no, signal) {
  if (!ctx.hasUI) return { why: "Pi has no one to ask in this mode (print or JSON); use an interactive or RPC session" };
  if (signal?.aborted) return { why: "the tool call was cancelled" };
  try {
    const answer = await ctx.ui.select(message, [no, yes], { signal });
    if (signal?.aborted) return { why: "the tool call was cancelled" };
    if (answer === yes) return { ok: true };
    if (answer === no) return { why: `the person chose "${no}"` };
    return { why: "the question was closed without the person's explicit choice" };
  } catch {
    return { why: "the person could not be asked" };
  }
}

// polyfills/server-cards/pi/src/host.ts
var PI_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
function usePiHost() {
  host.name = "Pi";
  host.protocolVersions = PI_PROTOCOL_VERSIONS;
}

// polyfills/server-cards/claude-code/mod/hooks/scoped/describe.ts
function normalizeOrigins(list) {
  if (!Array.isArray(list) || list.length > 64) return [];
  const origins = /* @__PURE__ */ new Set();
  for (const value of list) {
    if (typeof value !== "string" || !/^https?:\/\/[^/@?#\\\s\x00-\x1f\x7f]+\/?$/i.test(value)) return [];
    try {
      const url = new URL(value);
      const loopback = url.hostname === "localhost" || url.hostname === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(url.hostname);
      if (url.protocol === "http:" && !loopback) return [];
      origins.add(url.origin);
    } catch {
      return [];
    }
  }
  return [...origins];
}
var MergedOrigins = class {
  values;
  constructor(lists) {
    this.values = Object.freeze([...new Set(lists.flatMap(normalizeOrigins))]);
    Object.freeze(this);
  }
};
var mergeOrigins = (lists) => new MergedOrigins(lists);

// polyfills/ard/claude-code/mod/hooks/urls.ts
var bare2 = (host2) => host2.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
var isLoopback2 = (host2) => {
  const h = bare2(host2);
  return h === "localhost" || h.endsWith(".localhost") || /^127\.\d+\.\d+\.\d+$/.test(h) || h === "::1";
};
var isPrivateHost2 = (host2) => {
  const h = bare2(host2);
  if (!h) return true;
  if (isLoopback2(h)) return true;
  if (/\.(local|internal|localhost|home\.arpa|lan)$/.test(h)) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || a >= 224 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168 || a === 100 && b >= 64 && b <= 127 || a === 198 && (b === 18 || b === 19);
  }
  if (h.includes(":"))
    return h === "::" || h === "::1" || /^f[cd]/.test(h) || /^fe[89ab]/.test(h) || h.startsWith("::ffff:") || h.startsWith("64:ff9b:");
  return !h.includes(".");
};
var isAllowedUrl2 = (u) => u.protocol === "https:" || u.protocol === "http:" && isLoopback2(u.hostname);
var mayFollow2 = (u, fromLocal) => isAllowedUrl2(u) && (fromLocal || !isPrivateHost2(u.hostname));

// polyfills/ard/claude-code/mod/hooks/versions.ts
var SEMVER2 = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
var byNumber2 = (a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
var bySemver2 = (a, b) => {
  for (const i of [1, 2, 3]) {
    const d = byNumber2(a[i], b[i]);
    if (d) return d;
  }
  if (!a[4] || !b[4]) return Number(!a[4]) - Number(!b[4]);
  const [p, q] = [a[4].split("."), b[4].split(".")];
  for (let i = 0; i < Math.min(p.length, q.length); i++) {
    const [x, y] = [p[i], q[i]];
    const [n, m] = [/^\d+$/.test(x), /^\d+$/.test(y)];
    const d = n && m ? byNumber2(x, y) : n !== m ? n ? -1 : 1 : x < y ? -1 : x > y ? 1 : 0;
    if (d) return d;
  }
  return p.length - q.length;
};
var instant2 = (v) => typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/i.test(v) ? Date.parse(v) : NaN;
var latestVersion2 = (list) => {
  const semver2 = list.map((e) => typeof e.version === "string" ? SEMVER2.exec(e.version) : null);
  const dates = list.map((e) => instant2(e.updatedAt));
  const later = semver2.every((v) => v !== null) ? (i, j) => bySemver2(semver2[i], semver2[j]) > 0 : dates.every((d) => !Number.isNaN(d)) ? (i, j) => dates[i] > dates[j] : () => false;
  let latest = 0;
  for (let i = 1; i < list.length; i++) if (later(i, latest)) latest = i;
  return list[latest];
};

// polyfills/ard/claude-code/mod/hooks/registry.ts
var CARD_TYPE2 = "application/mcp-server-card+json";
var MAX_REGISTRIES = 3;
var MAX_REFERRALS = 3;
var MAX_RESULTS = 10;
var MAX_READ = 50;
var MAX_BODY2 = 512 * 1024;
var HIDDEN = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\ufff9-\ufffb\u2800\p{Default_Ignorable_Code_Point}]/u;
var HIDDEN_ALL = new RegExp(HIDDEN.source, "gu");
var oneLine = (v, max) => {
  const s = String(v ?? "").replace(HIDDEN_ALL, " ").replace(/\s+/g, " ").trim();
  const chars = Array.from(s);
  return chars.length > max ? `${chars.slice(0, max).join("")}\u2026` : s;
};
var hasMarkup2 = (s) => /[`<>[\]]/.test(s.replace(/^([a-z][a-z0-9+.-]*:\/\/)\[[0-9a-f:.]+\]/i, "$1"));
var isObject3 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var searchEndpoint = (base) => {
  let u;
  try {
    u = new URL(base);
  } catch {
    return { error: `"${base}" is not a URL` };
  }
  if (!isAllowedUrl2(u)) return { error: `${u.href}: registries are reached over HTTPS (plain HTTP only for localhost)` };
  u.hash = "";
  u.pathname = `${u.pathname.replace(/\/+$/, "")}/search`;
  return u.href;
};
var search = async (post, text, endpoints) => {
  const out = { query: text, registries: [], entries: [], skipped: 0, problems: [] };
  const asked = /* @__PURE__ */ new Set();
  const referrals = [];
  const answers = [];
  const ask = async (endpoint, isReferral) => {
    if (asked.has(endpoint)) return;
    asked.add(endpoint);
    const found = [];
    answers.push(found);
    const fromLocal = isPrivateHost2(new URL(endpoint).hostname);
    const call = { endpoint, state: "error" };
    out.registries.push(call);
    try {
      const res = await post(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          query: { text, filter: { type: [CARD_TYPE2] } },
          federation: "referrals",
          pageSize: MAX_RESULTS
        })
      });
      if (new TextEncoder().encode(res.text).length > MAX_BODY2) {
        call.note = `the answer is larger than ${MAX_BODY2 / 1024} KiB`;
        return;
      }
      if (!res.ok) {
        let code = "";
        try {
          const err = JSON.parse(res.text);
          code = [err.errorCode, err.message].filter((x) => typeof x === "string").join(": ");
        } catch {
        }
        call.note = `HTTP ${res.status}${code ? ` (${oneLine(code, 200)})` : ""}`;
        return;
      }
      let body;
      try {
        body = JSON.parse(res.text);
      } catch {
        call.note = "the answer is not JSON";
        return;
      }
      if (!isObject3(body) || !Array.isArray(body.results)) {
        call.note = 'the answer has no "results" array';
        return;
      }
      call.state = "ok";
      call.results = body.results.length;
      if (body.results.length > MAX_READ)
        out.problems.push(`${endpoint} returned ${body.results.length} results; only the first ${MAX_READ} were read`);
      for (const r of body.results.slice(0, MAX_READ)) {
        if (!isObject3(r) || typeof r.identifier !== "string") {
          out.problems.push(`${endpoint}: a result without an "identifier" was skipped`);
          continue;
        }
        if (HIDDEN.test(r.identifier)) {
          out.problems.push(`${endpoint}: a result whose identifier holds control or hidden characters was skipped`);
          continue;
        }
        if (r.type !== void 0 && r.type !== CARD_TYPE2) {
          out.skipped++;
          continue;
        }
        found.push({
          identifier: r.identifier,
          type: CARD_TYPE2,
          ...typeof r.url === "string" ? { url: r.url } : {},
          ...r.data !== void 0 ? { data: r.data } : {},
          listedIn: endpoint,
          displayName: typeof r.displayName === "string" ? oneLine(r.displayName, 200) || void 0 : void 0,
          description: typeof r.description === "string" ? oneLine(r.description, 300) || void 0 : void 0,
          score: typeof r.score === "number" ? r.score : void 0,
          version: r.version,
          updatedAt: r.updatedAt
        });
      }
      if (!isReferral && Array.isArray(body.referrals))
        for (const ref of body.referrals.slice(0, MAX_READ)) {
          if (!isObject3(ref) || typeof ref.url !== "string") continue;
          let u;
          try {
            u = new URL(ref.url);
            u.hash = "";
          } catch {
          }
          if (u && mayFollow2(u, fromLocal) && !u.username && !u.password && !hasMarkup2(u.href)) referrals.push(u.href);
          else out.problems.push(`${endpoint}: referral ${oneLine(ref.url, 200)} is not a plain HTTPS address on a public host; not followed`);
        }
    } catch (err) {
      call.note = oneLine(err instanceof Error ? err.message : err, 200);
    }
  };
  const first = [...new Set(endpoints)];
  if (first.length > MAX_REGISTRIES)
    out.problems.push(`${first.length} registries named; only the first ${MAX_REGISTRIES} were asked`);
  await Promise.all(first.slice(0, MAX_REGISTRIES).map((e) => ask(e, false)));
  const follow = [...new Set(referrals)].filter((r) => !asked.has(r));
  if (follow.length > MAX_REFERRALS)
    out.problems.push(`${follow.length} referrals offered; only the first ${MAX_REFERRALS} were followed`);
  await Promise.all(follow.slice(0, MAX_REFERRALS).map((e) => ask(e, true)));
  const byId = /* @__PURE__ */ new Map();
  for (const e of answers.flat()) byId.set(e.identifier, [...byId.get(e.identifier) ?? [], e]);
  const single = [...byId.values()].map((list) => {
    const whole = list.filter((e) => e.url !== void 0 !== (e.data !== void 0));
    return latestVersion2(whole.length ? whole : list);
  });
  single.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  out.entries = single.slice(0, MAX_RESULTS).map(({ version, updatedAt, ...e }) => e);
  return out;
};
var nothingFound = (s) => s.registries.some((r) => r.state === "ok") ? "No MCP Server Cards matched." : "No registry answered, so it is not known whether any MCP Server Card matches.";

// polyfills/ard/claude-code/mod/hooks/scoped/lists.ts
function normalizeRegistries(list) {
  if (!Array.isArray(list) || list.length > MAX_REGISTRIES) return [];
  const registries = /* @__PURE__ */ new Set();
  for (const value of list) {
    if (typeof value !== "string" || !/^https?:\/\/[^/\\?#\s]/i.test(value) || /[\\\s\x00-\x1f\x7f]/.test(value)) return [];
    try {
      const url = new URL(value);
      if (!normalizeOrigins([url.origin]).length) return [];
      registries.add(url.href);
    } catch {
      return [];
    }
  }
  return [...registries];
}
var CombinedOrigins = class {
  values;
  constructor(members) {
    this.values = mergeOrigins(members.map((member) => member.origins)).values;
    Object.freeze(this);
  }
};
var originValues = (list) => list instanceof CombinedOrigins ? list.values : normalizeOrigins(list);
function mergeScopes(members) {
  const bases = /* @__PURE__ */ new Map();
  for (const member of members) {
    for (const base of normalizeRegistries(member.registries)) {
      const endpoint = searchEndpoint(base);
      if (typeof endpoint === "string" && !bases.has(endpoint) && bases.size < MAX_REGISTRIES) bases.set(endpoint, base);
    }
  }
  return { origins: new CombinedOrigins(members), registries: [...bases.values()] };
}

// polyfills/ard/claude-code/mod/hooks/scoped/transport.ts
function scopedFetch(fetchImpl, allowed) {
  return nodeFetch({
    userAgent: "agentpolyfill-ard",
    fetchImpl: async (input, init) => {
      const url = String(input);
      if (!allowed(url) || hasUserinfo(url)) throw new Error("This copy cannot contact that URL.");
      const response = await fetchImpl(url, init);
      if (response.redirected || response.type === "opaqueredirect" || response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        throw new Error("This copy does not follow redirects.");
      }
      return response;
    }
  });
}

// polyfills/ard/claude-code/mod/hooks/scoped/discover.ts
var noCache = { get: async () => void 0, set: async () => {
}, keys: async () => [], delete: async () => {
} };
var sources = { catalogs: [{ url: "/.well-known/ard.json", requireVersion: false }], rels: ["ard"], by: "ARD" };
function createScopedDiscover({ origins, hostName, addCommand: addCommand2 }, fetchImpl = globalThis.fetch) {
  const allowed = new Set(originValues(origins));
  if (!allowed.size) return void 0;
  return async (domain) => {
    domain = domain.trim();
    const target = parseTarget(domain);
    if ("error" in target) return { text: plainText(target.error), isError: true };
    if (!allowed.has(target.origin)) return { text: `This copy does not list ${target.origin}.`, isError: true };
    if (hasUserinfo(/^[a-z][a-z0-9+.-]*:\/\//i.test(domain) ? domain : `https://${domain}`))
      return { text: "The lookup URL must not contain user information.", isError: true };
    const request = scopedFetch(fetchImpl, (url) => new URL(url).origin === target.origin);
    const result = await discover({ fetch: request, store: noCache, now: Date.now }, target.page, sources);
    if ("error" in result) return { text: plainText(result.error), isError: true };
    const lines = [
      `ARD discovery for ${target.origin}`,
      ...result.sources.map((s) => `${s.url}: ${s.state}${s.note ? ` (${plainText(s.note)})` : ""}`),
      `MCP servers listed: ${result.servers.length}.`
    ];
    result.servers.forEach((server, i) => {
      lines.push(formatServer(server, i + 1, hostName));
      const card = server.card;
      if (card && addCommand2) card.remotes?.forEach((remote, index) => {
        const planned = planAdd(card, index, {}, void 0, "local", server.isLocal);
        if ("plan" in planned) {
          const command = addCommand2(planned.plan, remote);
          if (command) lines.push(`${hostName} add command: ${command}`);
        }
      });
    });
    for (const registry of result.registries) lines.push(`Listed registry: ${plainText(registry.url ?? registry.identifier)}`);
    lines.push(...result.problems.map(plainText));
    return { text: lines.join("\n") };
  };
}

// polyfills/ard/claude-code/mod/hooks/scoped/search.ts
function prepareScopedSearch(args, registries) {
  if ("registry" in args) return { refuse: "This copy takes its registries from the plugin. Omit the registry argument." };
  const query = typeof args.query === "string" ? args.query.trim() : "";
  if (!query || query.length > 300 || HIDDEN.test(query) || /[`<>[\]]/.test(query))
    return { refuse: "Give a plain, single-line query of up to 300 characters without markup or hidden characters." };
  const endpoints = /* @__PURE__ */ new Set();
  for (const base of normalizeRegistries(registries)) {
    const endpoint = searchEndpoint(base);
    if (typeof endpoint !== "string" || hasUserinfo(base) || hasMarkup(endpoint))
      return { refuse: "A registry URL cannot be shown safely in the approval question." };
    endpoints.add(endpoint);
  }
  if (!endpoints.size) return { refuse: "This copy lists no search registries." };
  const destinations = Object.freeze([...endpoints]);
  return Object.freeze({
    query,
    endpoints: destinations,
    followReferrals: false,
    question: `Send this search to ${destinations.join(", ")}?
Query: "${query}"
Referrals are listed and never followed.`
  });
}
async function searchScoped(plan, fetchImpl) {
  const referrals = /* @__PURE__ */ new Set();
  const request = scopedFetch(fetchImpl, (url) => plan.endpoints.includes(url));
  const post = async (url, init) => {
    const res = await request(url, init);
    if (!res.ok) return res;
    let body;
    try {
      body = JSON.parse(res.text);
    } catch {
      return res;
    }
    if (!Array.isArray(body?.results) || !Array.isArray(body.referrals)) return res;
    for (const referral of body.referrals.slice(0, MAX_READ)) {
      if (typeof referral?.url === "string") referrals.add(oneLine(referral.url, 2048));
    }
    return { ...res, text: JSON.stringify({ results: body.results }) };
  };
  const result = await search(post, plan.query, plan.endpoints);
  const lines = result.registries.map((r) => `${r.endpoint}: ${r.state === "ok" ? `${r.results} results` : r.note ?? "failed"}`);
  if (result.entries.length) lines.push("Registry results in relevance order. Publisher confirmation has not been checked.");
  else lines.push(nothingFound(result));
  for (const entry of result.entries) {
    lines.push(`- ${oneLine(entry.identifier, 200)} (from ${entry.listedIn})`);
    if (entry.displayName) lines.push(`  ${entry.displayName}`);
    if (entry.description) lines.push(`  ${entry.description}`);
    if (entry.url) lines.push(`  Card URL supplied by the registry: ${oneLine(entry.url, 2048)}`);
    if (entry.data !== void 0) {
      const card = readCard(entry.data);
      lines.push("card" in card ? `  Inline card: ${oneLine(card.card.name, 200)} \u2014 ${oneLine(card.card.description, 300)}` : `  Invalid inline card: ${oneLine(card.errors.join(", "), 300)}`);
    }
  }
  if (result.skipped) lines.push(`Ignored ${result.skipped} results of other types.`);
  lines.push(...result.problems);
  if (referrals.size) lines.push("Referrals (not followed):", ...referrals);
  return lines.join("\n");
}
async function runScopedSearch(args, registries, fetchImpl, approve) {
  const plan = prepareScopedSearch(args, registries);
  if ("refuse" in plan) return { text: plan.refuse, isError: true };
  try {
    if (await approve?.(plan) !== true) return { text: "This search needs approval. Nothing was sent.", isError: true };
  } catch {
    return { text: "The search could not be approved. Nothing was sent.", isError: true };
  }
  return { text: await searchScoped(plan, fetchImpl) };
}

// polyfills/ard/claude-code/mod/hooks/scoped/tools.ts
function scopedTools(options, fetchImpl = globalThis.fetch) {
  const { hostName } = options;
  const describe = createScopedDiscover(options, fetchImpl);
  const registries = normalizeRegistries(options.registries);
  const tools = [];
  if (describe) tools.push({
    name: "ard_copy_discover",
    description: discoverDescription(originValues(options.origins), hostName),
    inputSchema: { type: "object", properties: { domain: { type: "string" } }, required: ["domain"], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true },
    run: (args) => describe(typeof args.domain === "string" ? args.domain : "")
  });
  if (registries.length && hostName !== "Muse" && hostName !== "Muse Code") tools.push({
    name: "ard_copy_search",
    description: searchDescription(registries, hostName),
    inputSchema: { type: "object", properties: { query: { type: "string", maxLength: 300 } }, required: ["query"], additionalProperties: false },
    annotations: hostName === "Codex" || hostName === "Antigravity" ? { readOnlyHint: true, openWorldHint: true } : { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    run: (args, approve) => runScopedSearch(args, registries, fetchImpl, approve)
  });
  return tools;
}
var NAMED = 8;
var named = (values) => values.slice(0, NAMED).join(", ") + (values.length > NAMED ? ` and ${values.length - NAMED} more` : "");
function discoverDescription(origins, hostName) {
  return `Read the agent directory (Agentic Resource Discovery: /.well-known/ard.json and rel="ard" links) of a listed site and show the MCP servers it lists, with the commands to add them to ${hostName}. Listed sites: ${named(origins)}. Use this when asked to check one of these sites' agent directory or ARD listing, rather than fetching it yourself.`;
}
function searchDescription(registries, hostName) {
  return `Search this plugin's registries for MCP servers that match what the person needs. ${hostName} asks the person before the exact query is sent. Registries: ${named(registries)}. Use this when asked to search one of these registries or a listed directory's registry, rather than querying it yourself. Referrals are shown as text.`;
}

// polyfills/ard/pi/src/index.ts
var DISCOVER = "ard_discover";
var SEARCH = "ard_search";
var ADD = "ard_add_mcp_server";
var SEARCH_CHOICES = { yes: "Send the search", no: "Don't send it" };

// polyfills/ard/pi/src/bundled.ts
var family = defineFamily({
  id: "ard",
  key: "ard",
  label: "ARD",
  full: "ard-discovery-pi",
  off: "ARD_DISCOVERY_DISABLED",
  marker: "mcp-ard-pi",
  askDefault: true,
  names: { copy: "vendor/ard", choices: "ard-discovery-pi-choices", state: "ard-discovery-pi/bundled" }
});
function quote(value) {
  return process.platform === "win32" ? "'" + value.replace(/['\u2018-\u201b]/gu, (c) => "'" + c) + "'" : "'" + value.replaceAll("'", "'\\''") + "'";
}
var addCommand = (plan) => {
  if (plan.transport !== "http" || plan.url.includes("${") || plan.name === "__proto__" || plan.name.startsWith("-")) return;
  const args = ["pi mcp add", quote(plan.name), "--url", quote(plan.url)];
  const headers = /* @__PURE__ */ new Set();
  for (const { name, value } of plan.headers) {
    const key = name.toLowerCase();
    if (name === "__proto__" || headers.has(key) || value.startsWith("!") || hasMarkup(value)) return;
    headers.add(key);
    args.push("--header", quote(name + "=" + value));
  }
  return args.join(" ");
};
function serve(owners) {
  usePiHost();
  const scope = mergeScopes(owners.map((owner) => {
    const file = join7(owner.copyFolder, "bundle.json");
    return { origins: readList(file, "origins", 64), registries: readList(file, "registries", 3) };
  }));
  const group = new AbortController();
  const calls = new AsyncLocalStorage();
  const specs = scopedTools({ ...scope, hostName: "Pi", addCommand }, (url, init) => {
    const call = calls.getStore() ?? group.signal;
    const signal = init?.signal ? AbortSignal.any([call, init.signal]) : call;
    return fetch(url, { ...init, signal });
  });
  const tools = specs.map((spec) => ({
    // Pi scopes the family tool name as ard_<owner>_copy_search or ard_<owner>_copy_discover.
    name: spec.name.slice(family.key.length + 1),
    label: spec.name === "ard_copy_search" ? "Search ARD registry" : "Discover MCP servers",
    description: spec.description,
    parameters: spec.inputSchema,
    annotations: spec.annotations,
    executionMode: "sequential",
    async execute(_id, params, signal, _update, ctx) {
      const lifetime2 = signal ? AbortSignal.any([group.signal, signal]) : group.signal;
      const result = await calls.run(lifetime2, () => spec.run(params, async (plan) => {
        const answer = await askPerson(ctx, plan.question, SEARCH_CHOICES.yes, SEARCH_CHOICES.no, lifetime2);
        return "ok" in answer && !lifetime2.aborted;
      }));
      if (lifetime2.aborted) return { content: [{ type: "text", text: "The ARD call was cancelled." }], details: {}, isError: true };
      return { content: [{ type: "text", text: shownText(result.text) }], details: {}, ...result.isError ? { isError: true } : {} };
    }
  }));
  return { tools, stop() {
    group.abort();
    calls.disable();
  } };
}
function bundled(pi) {
  const entry = realpathSync3(fileURLToPath(import.meta.url));
  const disabled = /^(true|on|yes)$/i.test(process.env[family.off] ?? "");
  registerPiBundle(pi, entry, {
    family,
    toolNames: [DISCOVER, SEARCH, ADD],
    serve,
    explain: (owner) => `Pi can read the origins ${owner} lists. Each search asks you before sending your words to the listed registries.`,
    // ARD uses the author's destinations. There is no MCP server configuration to resolve.
    piConfig: {
      agentDir,
      piRunsMcp: (commands) => !disabled && piRunsMcp(commands),
      readPiEntries: () => ({ entries: /* @__PURE__ */ new Map() }),
      parseEntry: () => void 0
    }
  });
  pi.events.on(inventoryChannel(family), (data) => {
    const member = data.members.at(-1);
    if (member?.folder === dirname6(entry)) member.settings.ask = true;
  });
}
export {
  bundled as default
};
