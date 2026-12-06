// src/hooks/kit/policy.js
function plainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype === null || prototype === Object.prototype) return true;
  const constructor = Object.getOwnPropertyDescriptor(prototype, "constructor")?.value;
  return Object.getPrototypeOf(prototype) === null && typeof constructor === "function" && constructor.prototype === prototype && Function.prototype.toString.call(constructor) === Function.prototype.toString.call(Object);
}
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
    if (typeof folder !== "string" || !folder || /\\|\.\.|\p{Cc}|^\/|\/$|\/\//u.test(folder)) throw Error("Invalid family names.");
    return [key2, folder];
  });
  return Object.freeze({ id, key, label, full, off, offAliases, marker, askDefault, names: Object.freeze(Object.fromEntries(folders)) });
}
function familyOff(family, env) {
  return [family.off, ...family.offAliases ?? []].some((name) => env[name] === "1");
}
function parseSettings(value, defaults) {
  if (plainObject(value)) {
    const ask = Object.hasOwn(value, "ask") ? value.ask : defaults?.ask ?? false;
    const combine = Object.hasOwn(value, "combine") ? value.combine : defaults?.combine ?? true;
    if (typeof ask === "boolean" && typeof combine === "boolean") return { ask, combine };
  }
  return { ask: true, combine: false };
}
function bundleInventory(full, stdout) {
  if (stdout) try {
    const rows = JSON.parse(stdout);
    if (Array.isArray(rows)) {
      if (rows.some((r) => typeof r?.id === "string" && r.id.split("@")[0] === full && r.enabled !== false)) {
        return { full: true, rows: [] };
      }
      if (rows.length <= 128 && rows.every((r) => typeof r?.id === "string" && typeof r.enabled === "boolean")) {
        return { full: false, rows: rows.map((r) => ({ id: r.id, enabled: r.enabled, root: r.readFromFolder ?? r.installPath })) };
      }
    }
  } catch {
  }
  return { full: false, rows: [] };
}
function parseSettings2(value, askDefault = false) {
  return parseSettings(value, { ask: askDefault });
}

// src/policy.ts
function parseSettings3(value) {
  return { ...parseSettings2(value, true), ask: true };
}
export {
  bundleInventory,
  defineFamily,
  familyOff,
  parseSettings3 as parseSettings
};
