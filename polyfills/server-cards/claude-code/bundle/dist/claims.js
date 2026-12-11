// src/hooks/kit/claims.mjs
import { existsSync as existsSync2, lstatSync as lstatSync2, readdirSync as readdirSync2, realpathSync } from "node:fs";
import { basename, isAbsolute, join as join2, relative, sep } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { closeSync, constants, existsSync, fstatSync, linkSync, lstatSync, mkdirSync, openSync, readSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { setTimeout as sleep2 } from "node:timers/promises";
async function claimsCli(family, run) {
  if (process.argv.length !== 2 || process.stdin.isTTY || !process.env.CLAUDE_CODE_SESSION_ID || !process.env.CLAUDE_PLUGIN_DATA) {
    console.error(`This helper needs a request from Claude Code. At the Claude Code prompt, type /<plugin>-${family.key} using your plugin\u2019s name.`);
    process.exitCode = 1;
  } else {
    try {
      await run();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(message.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " "));
      process.exitCode = 1;
    }
  }
}
var hash = (s) => createHash("sha256").update(s).digest("hex");
function json(path, limit) {
  if (!lstatSync(path).isFile()) throw Error("Expected a regular file.");
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const { size } = fstatSync(fd);
    if (size > limit) throw Error("File is too large.");
    const buf = Buffer.alloc(size + 1);
    let n = 0;
    while (n < buf.length) {
      const count = readSync(fd, buf, n, buf.length - n, null);
      if (!count) break;
      n += count;
    }
    if (n !== size) throw Error("File changed while reading.");
    return JSON.parse(buf.toString("utf8", 0, n));
  } finally {
    closeSync(fd);
  }
}
var births = /* @__PURE__ */ new Map();
function birth(id) {
  if (births.has(id)) return births.get(id);
  let value;
  try {
    if (process.platform === "linux") {
      const proc = readFileSync("/proc/" + id + "/stat", "utf8");
      value = proc.slice(proc.lastIndexOf(")") + 2).split(" ")[19];
    } else if (process.platform === "win32") {
      const shell = join(process.env.SystemRoot || "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe");
      value = execFileSync(
        shell,
        ["-NoProfile", "-NonInteractive", "-Command", "(Get-Process -Id " + id + ").StartTime.ToUniversalTime().Ticks"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 1500 }
      ).trim();
    } else {
      value = execFileSync("/bin/ps", ["-p", String(id), "-o", "lstart="], {
        encoding: "utf8",
        env: { LC_ALL: "C", TZ: "UTC" },
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 500
      }).trim();
    }
  } catch {
  }
  const fingerprint = value ? hash(value).slice(0, 20) : void 0;
  births.set(id, fingerprint);
  return fingerprint;
}
function live(id, expected) {
  if (!Number.isSafeInteger(id) || id < 1) return false;
  try {
    process.kill(id, 0);
  } catch (e) {
    return e.code !== "ESRCH";
  }
  const current = expected && birth(id);
  return !current || current === expected;
}
function remove(path) {
  try {
    unlinkSync(path);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
}
function createClaimStore(family) {
  const pid = Number(process.env.CLAUDE_PID || process.ppid);
  const session = process.env.CLAUDE_CODE_SESSION_ID;
  if (!session || !Number.isSafeInteger(pid) || pid < 1) throw Error("Missing Claude session identity.");
  const config = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
  const dir = join(config, family.names.claims);
  mkdirSync(dir, { recursive: true, mode: 448 });
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || process.getuid && (stat.uid !== process.getuid() || stat.mode & 63)) throw Error(family.label + " needs a private claims directory.");
  const key = hash(session);
  const pathFor = (owner, kind = "claim") => join(dir, key + "." + hash(owner) + "." + kind + ".json");
  async function locked(fn) {
    const ticket = "ticket-" + process.pid + "-" + (birth(process.pid) ?? "") + "-" + randomUUID();
    const file = join(dir, ticket);
    const deadline = Date.now() + 3e3;
    function tickets() {
      return readdirSync(dir).filter((n) => n.startsWith("ticket-")).flatMap((n) => {
        const path = join(dir, n);
        const [, pid2, start] = n.split("-");
        if (!live(Number(pid2), start)) {
          remove(path);
          return [];
        }
        try {
          return [{ n, order: Number(readFileSync(path, "utf8")) || 0 }];
        } catch (e) {
          if (e.code === "ENOENT") return [];
          throw e;
        }
      });
    }
    writeFileSync(file, "", { flag: "wx", mode: 384 });
    try {
      const order = 1 + Math.max(0, ...tickets().map((t) => t.order));
      writeFileSync(file, String(order));
      while (tickets().some((t) => t.n !== ticket && (t.order < order || t.order === order && t.n < ticket))) {
        if (Date.now() > deadline) throw Error(family.label + " claim operation timed out.");
        await sleep(8);
      }
      for (const stage of readdirSync(dir).filter((n) => n.startsWith("stage-"))) remove(join(dir, stage));
      for (const entry of readdirSync(dir).filter((n) => n.endsWith(".json"))) {
        const path = join(dir, entry);
        let record;
        try {
          record = json(path, 2048);
        } catch {
          continue;
        }
        if (!live(record?.pid, record?.birth) && !live(record?.worker, record?.workerBirth)) remove(path);
      }
      return fn();
    } finally {
      remove(file);
    }
  }
  function publish(path, record, replace = false) {
    const stage = join(dir, "stage-" + randomUUID());
    writeFileSync(stage, JSON.stringify(record), { flag: "wx", mode: 384 });
    try {
      if (replace) renameSync(stage, path);
      else linkSync(stage, path);
      return true;
    } catch (e) {
      if (!replace && e.code === "EEXIST") return false;
      throw e;
    } finally {
      remove(stage);
    }
  }
  function hasClaim(owner) {
    const path = pathFor(owner);
    if (!existsSync(path)) return false;
    const claim = json(path, 2048);
    return claim.hosted === true || claim.worker !== void 0 || claim.pending !== true && claim.pid !== pid || Date.now() - lstatSync(path).mtimeMs < 1e4;
  }
  function acquire(owner, record) {
    const path = pathFor(owner);
    return !hasClaim(owner) && publish(path, record, existsSync(path));
  }
  function attach(owner, holder, instance) {
    return locked(() => {
      const path = pathFor(owner);
      const claim = json(path, 2048);
      if (claim.pid !== pid || !live(pid, claim.birth) || claim.holder !== holder || claim.instance !== instance || live(claim.worker, claim.workerBirth)) {
        throw Error("This copy does not hold the publisher claim.");
      }
      publish(path, { ...claim, worker: process.pid, workerBirth: birth(process.pid) }, true);
    });
  }
  async function claimDirect(owner) {
    const path = pathFor(owner);
    const instance = randomUUID();
    const record = { pid: process.pid, birth: birth(process.pid), holder: owner, publisher: owner, instance, session };
    if (!await locked(() => acquire(owner, { ...record, worker: process.pid, workerBirth: record.birth }))) return;
    return () => locked(() => {
      if (json(path, 2048).instance === instance) remove(path);
    });
  }
  return { pid, config, dir, key, pathFor, locked, publish, hasClaim, acquire, attach, claimDirect };
}
function plainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype === null || prototype === Object.prototype) return true;
  const constructor = Object.getOwnPropertyDescriptor(prototype, "constructor")?.value;
  return Object.getPrototypeOf(prototype) === null && typeof constructor === "function" && constructor.prototype === prototype && Function.prototype.toString.call(constructor) === Function.prototype.toString.call(Object);
}
function parseSettings(value, defaults) {
  if (plainObject(value)) {
    const ask = Object.hasOwn(value, "ask") ? value.ask : defaults?.ask ?? false;
    const combine = Object.hasOwn(value, "combine") ? value.combine : defaults?.combine ?? true;
    if (typeof ask === "boolean" && typeof combine === "boolean") return { ask, combine };
  }
  return { ask: true, combine: false };
}
function parseSettings2(value, askDefault = false) {
  return parseSettings(value, { ask: askDefault });
}
async function allocate(family, layout2) {
  const { acquire, config, dir, hasClaim, key, locked, pathFor, pid, publish } = createClaimStore(family);
  let input = "";
  for await (const chunk of process.stdin.setEncoding("utf8")) input += chunk;
  const req = JSON.parse(input);
  const namePattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
  if (!["start", "resume", "solo", "reserve", "release", "end"].includes(req.action) || !Array.isArray(req.rows) || typeof req.bundle !== "string" || !isAbsolute(req.bundle)) throw Error("Invalid request.");
  const { name, root } = req;
  const data = process.env.CLAUDE_PLUGIN_DATA;
  if (!data || !isAbsolute(data) || typeof root !== "string" || !isAbsolute(root) || typeof name !== "string" || !namePattern.test(name)) throw Error("Missing plugin identity.");
  const instance = req.instance ?? name;
  function settings(folder) {
    try {
      return parseSettings2(json(join2(folder, "bundle.json"), 65536), family.askDefault);
    } catch (err) {
      return parseSettings2(err.code === "ENOENT" ? {} : null, family.askDefault);
    }
  }
  const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*))?(?:\+[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)?$/;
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
  function metadata(folder) {
    try {
      const meta = json(join2(folder, "dist/package.json"), 4096);
      const match = typeof meta.version === "string" && versionPattern.exec(meta.version);
      if (meta.name !== family.marker || !match) return;
      const pre = match[4]?.split(".") ?? [];
      if (pre.some((part) => /^0\d+$/.test(part))) return;
      for (const path of ["dist/claims.js", "hooks/" + layout2.entry, ...layout2.requiredFiles ?? []]) if (!lstatSync2(join2(folder, path)).isFile()) return;
      return [...match.slice(1, 4), ...pre];
    } catch {
      return;
    }
  }
  function candidates() {
    const self = { name, root, data, folder: req.bundle, version: metadata(req.bundle) ?? [] };
    if (!self.version.length || !["start", "resume"].includes(req.action) || !settings(req.bundle).combine || req.rows.length > 128) return [self];
    const rows = req.rows.filter((r) => r.enabled);
    const own = rows.filter((r) => r.id.split("@")[0] === name);
    try {
      if (own.length !== 1 || !own[0]?.root || realpathSync(own[0].root) !== realpathSync(root) || join2(config, "plugins/data", own[0].id.replace("@", "-")) !== data) return [self];
    } catch {
      return [self];
    }
    const members = [self];
    for (const row of rows) {
      const [peer] = row.id.split("@");
      if (!peer || peer === name || !namePattern.test(peer) || !/^[\w-]+@[\w.-]+$/.test(row.id) || !row.root || !isAbsolute(row.root)) continue;
      if (rows.filter((r) => r.id.split("@")[0] === peer).length !== 1) continue;
      try {
        const base = realpathSync(row.root);
        if (json(join2(base, ".claude-plugin/plugin.json"), 1024 * 1024).name !== peer) continue;
        const store = row.id.replace("@", "_") + "-" + hash(row.id).slice(0, 12) + ".json";
        const pref = json(join2(config, "plugins/store", store), 4 * 1024 * 1024);
        const key2 = family.names.store + "/" + peer;
        const loaded = pref[key2 + "/loaded/" + pid + "/" + process.env.CLAUDE_CODE_SESSION_ID];
        if (!Number.isFinite(req.loadedAt) || !Number.isFinite(loaded?.at) || loaded.at < req.loadedAt || loaded.at > Date.now()) continue;
        const folder = loaded.folder;
        if (typeof folder !== "string" || !isAbsolute(folder)) continue;
        const path = relative(base, realpathSync(folder));
        if (path === ".." || path.startsWith(".." + sep) || isAbsolute(path)) continue;
        const version = metadata(folder);
        const flags = settings(folder);
        if (!version || !flags.combine || pref[key2] === false) continue;
        if (flags.ask && (!req.interactive || pref[key2] !== true)) continue;
        if (pref[key2 + "/solo-session"] === process.env.CLAUDE_CODE_SESSION_ID) continue;
        members.push({ name: peer, root: base, folder, data: join2(config, "plugins/data", row.id.replace("@", "-")), version });
      } catch {
      }
    }
    return members.sort((a, b) => newest(a.version, b.version) || (a.name < b.name ? -1 : 1));
  }
  function readClaim(owner) {
    const path = pathFor(owner);
    return existsSync2(path) ? json(path, 2048) : void 0;
  }
  const record = { pid, birth: birth(pid), holder: name, instance, session: process.env.CLAUDE_CODE_SESSION_ID };
  function pendingRetry(owner) {
    if (!req.retry || !req.instance) return false;
    const claim = readClaim(owner);
    return claim?.pid === pid && claim.birth === record.birth && claim.holder === name && claim.instance === instance && claim.pending === true && claim.worker === void 0;
  }
  async function run() {
    if (req.action === "end" || req.action === "release" || req.action === "reserve") {
      return locked(() => {
        if (req.action === "reserve") {
          publish(pathFor(name, "solo"), record);
          return { holder: readClaim(name)?.holder, members: [] };
        }
        const target = req.target ?? name;
        if (!namePattern.test(target)) throw Error("Invalid plugin.");
        const files = req.action === "end" ? readdirSync2(dir).filter((n) => n.startsWith(key + ".") && n.endsWith(".json")) : [basename(pathFor(target))];
        for (const f of files) {
          const path = join2(dir, f);
          if (!existsSync2(path)) continue;
          const old = json(path, 2048);
          if (old.pid === pid && old.holder === name && old.instance === instance) {
            if (live(old.worker, old.workerBirth)) throw Error("Publisher worker has not exited.");
            remove(path);
          }
        }
        return { members: [] };
      });
    }
    let members = candidates();
    if (req.action === "resume" && members.length < req.rows.filter((r) => r.enabled && r.root).length) {
      await sleep2(1e3);
      members = candidates();
    }
    const closing = () => members.some((m) => {
      const claim = readClaim(m.name);
      return claim && !live(claim.pid, claim.birth) && live(claim.worker, claim.workerBirth);
    });
    const deadline = Date.now() + 12e3;
    while (await locked(closing)) {
      if (Date.now() > deadline) throw Error("The previous " + family.label + " worker is still closing.");
      await sleep2(100);
    }
    const self = members.find((m) => m.name === name);
    if (members[0] !== self) {
      const until = Date.now() + 1e3;
      do {
        if (await locked(() => hasClaim(name) && !pendingRetry(name))) return { members: [] };
        await sleep2(80);
      } while (Date.now() < until);
    }
    return locked(() => ({ members: (members[0] === self ? members : [self]).filter((m) => (m.name === name || !existsSync2(pathFor(m.name, "solo"))) && (pendingRetry(m.name) || acquire(m.name, { ...record, publisher: m.name, pending: true, ...layout2.workerClaims ? {} : { hosted: true } }))) }));
  }
  return run();
}
async function runClaims(family, layout2) {
  await claimsCli(family, async () => console.log(JSON.stringify(await allocate(family, layout2))));
}

// src/hooks/kit/policy.js
function plainObject2(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype === null || prototype === Object.prototype) return true;
  const constructor = Object.getOwnPropertyDescriptor(prototype, "constructor")?.value;
  return Object.getPrototypeOf(prototype) === null && typeof constructor === "function" && constructor.prototype === prototype && Function.prototype.toString.call(constructor) === Function.prototype.toString.call(Object);
}
function defineFamily(value) {
  if (!plainObject2(value)) throw Error("Expected a family object with an id.");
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
  if (!plainObject2(names)) throw Error("Invalid family names.");
  const folders = Object.entries(names).map(([key2, folder]) => {
    if (typeof folder !== "string" || !folder || new RegExp("\\\\|\\.\\.|\\p{Cc}|^\\/|\\/$|\\/\\/", "u").test(folder)) throw Error("Invalid family names.");
    return [key2, folder];
  });
  return Object.freeze({ id, key, label, full, off, offAliases, marker, askDefault, names: Object.freeze(Object.fromEntries(folders)) });
}

// src/hooks/family.ts
var cards = defineFamily({
  id: "server-cards",
  key: "cards",
  label: "Server Cards",
  full: "mcp-server-cards",
  off: "MCP_SERVER_CARDS_DISABLED",
  marker: "mcp-cards-claude-code",
  askDefault: false,
  names: { store: "mcp-server-cards/bundle", claims: "plugins/cards-claims", data: "mcp-server-cards" }
});
var layout = { entry: "cards-bundled.ts", requiredFiles: ["dist/describe.js"] };

// src/claims.ts
await runClaims(cards, layout);
