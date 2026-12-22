var __require = function (m) { throw new Error('require is not available: ' + m); };
(() => {
  var __defProp = Object.defineProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, {
        get: all[name],
        enumerable: true,
        configurable: true,
        set: (newValue) => all[name] = () => newValue
      });
  };
  var __esm = (fn, res) => () => (fn && (res = fn(fn = 0)), res);

  // node_modules/zod/v4/core/util.js
  var exports_util = {};
  __export(exports_util, {
    unwrapMessage: () => unwrapMessage,
    uint8ArrayToHex: () => uint8ArrayToHex,
    uint8ArrayToBase64url: () => uint8ArrayToBase64url,
    uint8ArrayToBase64: () => uint8ArrayToBase64,
    toZod: () => toZod,
    stringifyPrimitive: () => stringifyPrimitive,
    slugify: () => slugify,
    sizeCaps: () => sizeCaps,
    shallowClone: () => shallowClone,
    safeExtend: () => safeExtend,
    required: () => required,
    rawShape: () => rawShape,
    randomString: () => randomString,
    propertyKeyTypes: () => propertyKeyTypes,
    promiseAllObject: () => promiseAllObject,
    primitiveTypes: () => primitiveTypes,
    prefixIssues: () => prefixIssues,
    pick: () => pick,
    partial: () => partial,
    parsedType: () => parsedType,
    own: () => own,
    optionalKeys: () => optionalKeys,
    omit: () => omit,
    objectClone: () => objectClone,
    numKeys: () => numKeys,
    nullish: () => nullish,
    normalizeParams: () => normalizeParams,
    mergeDefs: () => mergeDefs,
    merge: () => merge,
    members: () => members,
    jsonStringifyReplacer: () => jsonStringifyReplacer,
    joinValues: () => joinValues,
    issue: () => issue,
    isPlainObject: () => isPlainObject,
    isObject: () => isObject,
    installLazyProp: () => installLazyProp,
    hide: () => hide,
    hexToUint8Array: () => hexToUint8Array,
    getSizableOrigin: () => getSizableOrigin,
    getParsedType: () => getParsedType,
    getLengthableOrigin: () => getLengthableOrigin,
    getEnumValues: () => getEnumValues,
    getElementAtPath: () => getElementAtPath,
    floatSafeRemainder: () => floatSafeRemainder,
    finalizeIssue: () => finalizeIssue,
    extend: () => extend,
    explicitlyAborted: () => explicitlyAborted,
    escapeRegex: () => escapeRegex,
    esc: () => esc,
    derived: () => derived,
    defineLazyInternal: () => defineLazyInternal,
    defineLazy: () => defineLazy,
    createTransparentProxy: () => createTransparentProxy,
    constantCatch: () => constantCatch,
    codePointLength: () => codePointLength,
    cloneDef: () => cloneDef,
    clone: () => clone,
    cleanRegex: () => cleanRegex,
    cleanEnum: () => cleanEnum,
    captureStackTrace: () => captureStackTrace,
    cached: () => cached,
    base64urlToUint8Array: () => base64urlToUint8Array,
    base64ToUint8Array: () => base64ToUint8Array,
    attachSchema: () => attachSchema,
    assignProp: () => assignProp,
    assertNotEqual: () => assertNotEqual,
    assertNever: () => assertNever,
    assertIs: () => assertIs,
    assertEqual: () => assertEqual,
    assert: () => assert,
    allowsEval: () => allowsEval,
    aborted: () => aborted,
    NUMBER_FORMAT_RANGES: () => NUMBER_FORMAT_RANGES,
    Class: () => Class,
    CONSTANT_CATCH: () => CONSTANT_CATCH,
    BIGINT_FORMAT_RANGES: () => BIGINT_FORMAT_RANGES
  });
  function assertEqual(val) {
    return val;
  }
  function assertNotEqual(val) {
    return val;
  }
  function toZod() {
    return (schema) => schema;
  }
  function assertIs(_arg) {}
  function assertNever(_x) {
    throw new Error("Unexpected value in exhaustive check");
  }
  function assert(_) {}
  function getEnumValues(entries) {
    const numericValues = Object.values(entries).filter((v) => typeof v === "number");
    const values = Object.entries(entries).filter(([k, _]) => numericValues.indexOf(+k) === -1).map(([_, v]) => v);
    return values;
  }
  function joinValues(array, separator = "|") {
    return array.map((val) => stringifyPrimitive(val)).join(separator);
  }
  function jsonStringifyReplacer(_, value) {
    if (typeof value === "bigint")
      return value.toString();
    return value;
  }

  class Cached {
    constructor(getter) {
      this._getter = getter;
      this._value = undefined;
    }
    get value() {
      const getter = this._getter;
      if (getter !== undefined) {
        this._value = getter();
        this._getter = undefined;
      }
      return this._value;
    }
  }
  function cached(getter) {
    return new Cached(getter);
  }
  function nullish(input) {
    return input === null || input === undefined;
  }
  function cleanRegex(source) {
    const start = source.startsWith("^") ? 1 : 0;
    const end = source.endsWith("$") ? source.length - 1 : source.length;
    return source.slice(start, end);
  }
  function floatSafeRemainder(val, step) {
    const ratio = val / step;
    const roundedRatio = Math.round(ratio);
    const tolerance = 4 * Number.EPSILON * Math.max(Math.abs(ratio), 1);
    if (Math.abs(ratio - roundedRatio) < tolerance)
      return 0;
    return ratio - roundedRatio;
  }
  function defineLazy(object, key, getter) {
    let value = undefined;
    Object.defineProperty(object, key, {
      get() {
        if (value === EVALUATING) {
          return;
        }
        if (value === undefined) {
          value = EVALUATING;
          value = getter();
        }
        return value;
      },
      set(v) {
        Object.defineProperty(object, key, {
          value: v
        });
      },
      configurable: true
    });
  }
  function objectClone(obj) {
    return Object.create(Object.getPrototypeOf(obj), Object.getOwnPropertyDescriptors(obj));
  }
  function assignProp(target, prop, value) {
    Object.defineProperty(target, prop, {
      value,
      writable: true,
      enumerable: true,
      configurable: true
    });
  }
  function rawShape(def) {
    const desc = Object.getOwnPropertyDescriptor(def, "shape");
    return desc?.get ? desc.get.raw : desc?.value;
  }
  function sourceShape(schema) {
    return rawShape(schema._zod.def) ?? schema._zod.def.shape;
  }
  function deferProp(target, key, getter) {
    Object.defineProperty(target, key, {
      get() {
        const value = getter();
        assignProp(this, key, value);
        return value;
      },
      enumerable: true,
      configurable: true
    });
  }
  function putProp(target, key, value) {
    if (key in target)
      assignProp(target, key, value);
    else
      target[key] = value;
  }
  function mirrorShape(target, source, keys, wrap) {
    const raw = sourceShape(source);
    for (const key of keys) {
      const desc = Object.getOwnPropertyDescriptor(raw, key);
      if (!desc.enumerable)
        continue;
      if (desc.get) {
        deferProp(target, key, () => {
          const value = source._zod.def.shape[key];
          return wrap ? wrap(value, key) : value;
        });
      } else
        putProp(target, key, wrap ? wrap(desc.value, key) : desc.value);
    }
  }
  function mirrorProps(target, source) {
    for (const key of Reflect.ownKeys(source)) {
      const desc = Object.getOwnPropertyDescriptor(source, key);
      if (!desc.enumerable)
        continue;
      if (desc.get)
        deferProp(target, key, () => source[key]);
      else
        putProp(target, key, desc.value);
    }
  }
  function mergeDefs(...defs) {
    const mergedDescriptors = {};
    for (const def of defs) {
      const descriptors = Object.getOwnPropertyDescriptors(def);
      Object.assign(mergedDescriptors, descriptors);
    }
    return Object.defineProperties({}, mergedDescriptors);
  }
  function cloneDef(schema) {
    return mergeDefs(schema._zod.def);
  }
  function getElementAtPath(obj, path) {
    if (!path)
      return obj;
    return path.reduce((acc, key) => acc?.[key], obj);
  }
  function promiseAllObject(promisesObj) {
    const keys = Object.keys(promisesObj);
    const promises = keys.map((key) => promisesObj[key]);
    return Promise.all(promises).then((results) => {
      const resolvedObj = {};
      for (let i = 0;i < keys.length; i++) {
        resolvedObj[keys[i]] = results[i];
      }
      return resolvedObj;
    });
  }
  function randomString(length = 10) {
    const chars = "abcdefghijklmnopqrstuvwxyz";
    let str = "";
    for (let i = 0;i < length; i++) {
      str += chars[Math.floor(Math.random() * chars.length)];
    }
    return str;
  }
  function esc(str) {
    return JSON.stringify(str);
  }
  function slugify(input) {
    return input.toLowerCase().trim().replace(/[^\w\s-]/g, "").replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, "");
  }
  function isObject(data) {
    return typeof data === "object" && data !== null && !Array.isArray(data);
  }
  function isPlainObject(o) {
    if (isObject(o) === false)
      return false;
    const ctor = o.constructor;
    if (ctor === undefined)
      return true;
    if (typeof ctor !== "function")
      return true;
    const prot = ctor.prototype;
    if (isObject(prot) === false)
      return false;
    if (Object.prototype.hasOwnProperty.call(prot, "isPrototypeOf") === false) {
      return false;
    }
    return true;
  }
  function shallowClone(o) {
    if (isPlainObject(o))
      return { ...o };
    if (Array.isArray(o))
      return [...o];
    if (o instanceof Map)
      return new Map(o);
    if (o instanceof Set)
      return new Set(o);
    return o;
  }
  function numKeys(data) {
    let keyCount = 0;
    for (const key in data) {
      if (Object.prototype.hasOwnProperty.call(data, key)) {
        keyCount++;
      }
    }
    return keyCount;
  }
  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  function clone(inst, def, params) {
    const cl = new inst._zod.constr(def ?? inst._zod.def);
    if (!def || params?.parent)
      cl._zod.parent = inst;
    return cl;
  }
  function normalizeParams(_params) {
    const params = _params;
    if (!params)
      return {};
    if (typeof params === "string")
      return { error: () => params };
    if (params?.message !== undefined) {
      if (params?.error !== undefined)
        throw new Error("Cannot specify both `message` and `error` params");
      params.error = params.message;
    }
    delete params.message;
    if (typeof params.error === "string")
      return { ...params, error: () => params.error };
    return params;
  }
  function createTransparentProxy(getter) {
    let target;
    return new Proxy({}, {
      get(_, prop, receiver) {
        target ?? (target = getter());
        return Reflect.get(target, prop, receiver);
      },
      set(_, prop, value, receiver) {
        target ?? (target = getter());
        return Reflect.set(target, prop, value, receiver);
      },
      has(_, prop) {
        target ?? (target = getter());
        return Reflect.has(target, prop);
      },
      deleteProperty(_, prop) {
        target ?? (target = getter());
        return Reflect.deleteProperty(target, prop);
      },
      ownKeys(_) {
        target ?? (target = getter());
        return Reflect.ownKeys(target);
      },
      getOwnPropertyDescriptor(_, prop) {
        target ?? (target = getter());
        return Reflect.getOwnPropertyDescriptor(target, prop);
      },
      defineProperty(_, prop, descriptor) {
        target ?? (target = getter());
        return Reflect.defineProperty(target, prop, descriptor);
      }
    });
  }
  function stringifyPrimitive(value) {
    if (typeof value === "bigint")
      return value.toString() + "n";
    if (typeof value === "string")
      return `"${value}"`;
    return `${value}`;
  }
  function optionalKeys(shape) {
    return Object.keys(shape).filter((k) => {
      return shape[k]._zod.optin !== undefined && shape[k]._zod.optout === "optional";
    });
  }
  function pick(schema, mask) {
    const currDef = schema._zod.def;
    const checks = currDef.checks;
    const hasChecks = checks && checks.length > 0;
    if (hasChecks) {
      throw new Error(".pick() cannot be used on object schemas containing refinements");
    }
    const newShape = {};
    mirrorShape(newShape, schema, maskedKeys(schema, mask));
    return clone(schema, mergeDefs(currDef, { shape: newShape, checks: [] }));
  }
  function maskedKeys(schema, mask) {
    const raw = sourceShape(schema);
    const keys = [];
    for (const key of Reflect.ownKeys(mask)) {
      if (!Object.getOwnPropertyDescriptor(raw, key)?.enumerable) {
        throw new Error(`Unrecognized key: "${String(key)}"`);
      }
      if (mask[key])
        keys.push(key);
    }
    return keys;
  }
  function omit(schema, mask) {
    const currDef = schema._zod.def;
    const checks = currDef.checks;
    const hasChecks = checks && checks.length > 0;
    if (hasChecks) {
      throw new Error(".omit() cannot be used on object schemas containing refinements");
    }
    const omitted = new Set(maskedKeys(schema, mask));
    const newShape = {};
    mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)).filter((key) => !omitted.has(key)));
    return clone(schema, mergeDefs(currDef, { shape: newShape, checks: [] }));
  }
  function extend(schema, shape) {
    if (!isPlainObject(shape)) {
      throw new Error("Invalid input to extend: expected a plain object");
    }
    const checks = schema._zod.def.checks;
    const hasChecks = checks && checks.length > 0;
    if (hasChecks) {
      const existingShape = sourceShape(schema);
      for (const key of Reflect.ownKeys(shape)) {
        if (Object.getOwnPropertyDescriptor(existingShape, key) !== undefined) {
          throw new Error("Cannot overwrite keys on object schemas containing refinements. Use `.safeExtend()` instead.");
        }
      }
    }
    return clone(schema, mergeDefs(schema._zod.def, { shape: extended(schema, shape) }));
  }
  function extended(schema, shape) {
    const newShape = {};
    mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)));
    mirrorProps(newShape, shape);
    return newShape;
  }
  function safeExtend(schema, shape) {
    if (!isPlainObject(shape)) {
      throw new Error("Invalid input to safeExtend: expected a plain object");
    }
    return clone(schema, mergeDefs(schema._zod.def, { shape: extended(schema, shape) }));
  }
  function merge(a, b) {
    if (!b?._zod?.def) {
      throw new Error("Invalid input to merge: expected an object schema. To merge a plain shape, use `.extend()`.");
    }
    if (a._zod.def.checks?.length) {
      throw new Error(".merge() cannot be used on object schemas containing refinements. Use .safeExtend() instead.");
    }
    const newShape = {};
    mirrorShape(newShape, a, Reflect.ownKeys(sourceShape(a)));
    mirrorShape(newShape, b, Reflect.ownKeys(sourceShape(b)));
    const def = mergeDefs(a._zod.def, {
      shape: newShape,
      get catchall() {
        return b._zod.def.catchall;
      },
      checks: b._zod.def.checks ?? []
    });
    return clone(a, def);
  }
  function partial(Class, schema, mask, name = "partial") {
    const currDef = schema._zod.def;
    const checks = currDef.checks;
    const hasChecks = checks && checks.length > 0;
    if (hasChecks) {
      throw new Error(`.${name}() cannot be used on object schemas containing refinements`);
    }
    const selected = mask ? new Set(maskedKeys(schema, mask)) : undefined;
    const newShape = {};
    mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)), Class && ((value, key) => selected && !selected.has(key) ? value : new Class({ type: "optional", innerType: value })));
    return clone(schema, mergeDefs(schema._zod.def, { shape: newShape, checks: [] }));
  }
  function required(Class, schema, mask) {
    const selected = mask ? new Set(maskedKeys(schema, mask)) : undefined;
    const newShape = {};
    mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)), (value, key) => selected && !selected.has(key) ? value : new Class({ type: "nonoptional", innerType: value }));
    return clone(schema, mergeDefs(schema._zod.def, { shape: newShape }));
  }
  function aborted(x, startIndex = 0) {
    if (x.aborted === true)
      return true;
    for (let i = startIndex;i < x.issues.length; i++) {
      if (x.issues[i]?.continue !== true) {
        return true;
      }
    }
    return false;
  }
  function explicitlyAborted(x, startIndex = 0) {
    if (x.aborted === true)
      return true;
    for (let i = startIndex;i < x.issues.length; i++) {
      if (x.issues[i]?.continue === false) {
        return true;
      }
    }
    return false;
  }
  function prefixIssues(path, issues) {
    return issues.map((iss) => {
      var _a;
      (_a = iss).path ?? (_a.path = []);
      iss.path.unshift(path);
      return iss;
    });
  }
  function unwrapMessage(message) {
    return typeof message === "string" ? message : message?.message;
  }
  function sizeCaps(defChecks) {
    const caps = [];
    for (const ch of defChecks ?? []) {
      const d = ch._zod.def;
      if (!/_(length|size)$|_equals$/.test(d.check))
        break;
      const max = d.maximum ?? d.length ?? d.size;
      if (max >= 0)
        caps.push([max, ch]);
    }
    return caps;
  }
  function attachSchema(issues, start, inst) {
    var _a;
    for (let i = start;i < issues.length; i++) {
      (_a = issues[i]).schema ?? (_a.schema = inst);
    }
  }
  function finalizeIssue(iss, ctx, config) {
    var _a;
    const traits = iss.inst?._zod?.traits;
    if (traits?.has("$ZodType")) {
      if (traits.has("$ZodCheck"))
        (_a = iss).schema ?? (_a.schema = iss.inst);
      else
        iss.schema = iss.inst;
    }
    const schemaError = iss.schema !== iss.inst ? iss.schema?._zod.def?.error : undefined;
    const message = iss.message ? iss.message : unwrapMessage(iss.inst?._zod.def?.error?.(iss)) ?? unwrapMessage(schemaError?.(iss)) ?? unwrapMessage(ctx?.error?.(iss)) ?? unwrapMessage(config.customError?.(iss)) ?? unwrapMessage(config.localeError?.(iss)) ?? "Invalid input";
    const full = {};
    for (const k of Object.keys(iss)) {
      if (k === "inst" || k === "schema" || k === "continue" || k === "input" || k === "__proto__")
        continue;
      full[k] = iss[k];
    }
    full.path ?? (full.path = []);
    full.message = message;
    if (ctx?.reportInput) {
      full.input = iss.input;
    }
    return full;
  }
  function getSizableOrigin(input) {
    if (input instanceof Set)
      return "set";
    if (input instanceof Map)
      return "map";
    if (input instanceof File)
      return "file";
    return "unknown";
  }
  function codePointLength(str) {
    const units = str.length;
    if (!highSurrogate.test(str))
      return units;
    let count = units;
    for (let i = 0;i < units - 1; i++) {
      if ((str.charCodeAt(i) & 64512) === 55296 && (str.charCodeAt(i + 1) & 64512) === 56320) {
        count--;
        i++;
      }
    }
    return count;
  }
  function getLengthableOrigin(input) {
    if (Array.isArray(input))
      return "array";
    if (typeof input === "string")
      return "string";
    return "unknown";
  }
  function parsedType(data) {
    const t = typeof data;
    switch (t) {
      case "number": {
        return Number.isNaN(data) ? "nan" : "number";
      }
      case "object": {
        if (data === null) {
          return "null";
        }
        if (Array.isArray(data)) {
          return "array";
        }
        const obj = data;
        if (obj && Object.getPrototypeOf(obj) !== Object.prototype && "constructor" in obj && obj.constructor) {
          return obj.constructor.name;
        }
      }
    }
    return t;
  }
  function issue(...args) {
    const [iss, input, inst] = args;
    if (typeof iss === "string") {
      return {
        message: iss,
        code: "custom",
        input,
        inst
      };
    }
    return { ...iss };
  }
  function cleanEnum(obj) {
    return Object.entries(obj).filter(([k, _]) => {
      return Number.isNaN(Number.parseInt(k, 10));
    }).map((el) => el[1]);
  }
  function base64ToUint8Array(base64) {
    const binaryString = atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0;i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes;
  }
  function uint8ArrayToBase64(bytes) {
    let binaryString = "";
    for (let i = 0;i < bytes.length; i++) {
      binaryString += String.fromCharCode(bytes[i]);
    }
    return btoa(binaryString);
  }
  function base64urlToUint8Array(base64url) {
    const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
    const padding = "=".repeat((4 - base64.length % 4) % 4);
    return base64ToUint8Array(base64 + padding);
  }
  function uint8ArrayToBase64url(bytes) {
    return uint8ArrayToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
  }
  function hexToUint8Array(hex) {
    const cleanHex = hex.replace(/^0x/, "");
    if (cleanHex.length % 2 !== 0) {
      throw new Error("Invalid hex string length");
    }
    const bytes = new Uint8Array(cleanHex.length / 2);
    for (let i = 0;i < cleanHex.length; i += 2) {
      bytes[i / 2] = Number.parseInt(cleanHex.slice(i, i + 2), 16);
    }
    return bytes;
  }
  function uint8ArrayToHex(bytes) {
    return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  class Class {
    constructor(..._args) {}
  }
  function members(proto, table) {
    for (const key in table) {
      const desc = Object.getOwnPropertyDescriptor(table, key);
      if (desc.get)
        Object.defineProperty(proto, key, { ...desc, enumerable: false });
      else
        defineBound(proto, key, desc.value);
    }
  }
  function own(inst, key, value, enumerable = true) {
    Object.defineProperty(inst, key, { configurable: true, writable: true, enumerable, value });
    return value;
  }
  function hide(inst, key, value) {
    return own(inst, key, value, false);
  }
  function derived(computes, table) {
    for (const key in computes) {
      const compute = computes[key];
      Object.defineProperty(table, key, {
        configurable: true,
        enumerable: true,
        get() {
          return own(this, key, compute(this));
        },
        set(value) {
          own(this, key, value);
        }
      });
    }
    return table;
  }
  function defineBound(proto, key, fn) {
    Object.defineProperty(proto, key, {
      configurable: true,
      get() {
        return this == null ? fn : own(this, key, fn.bind(this));
      },
      set(value) {
        own(this, key, value);
      }
    });
  }
  function claim(inst, sentinel) {
    const proto = Object.getPrototypeOf(inst);
    return sentinel in proto ? undefined : proto;
  }
  function defineLazyInternal(inst, key, compute) {
    const proto = Object.getPrototypeOf(inst._zod);
    if (key in proto && installing !== inst._zod) {
      installing = undefined;
      return;
    }
    installing = inst._zod;
    Object.defineProperty(proto, key, {
      configurable: true,
      get() {
        Object.defineProperty(this, key, breaker);
        const outer = broke;
        broke = false;
        try {
          const value = compute(this);
          if (broke)
            delete this[key];
          else
            Object.defineProperty(this, key, { configurable: true, writable: true, value });
          broke = broke || outer;
          return value;
        } catch (err) {
          delete this[key];
          broke = broke || outer;
          throw err;
        }
      },
      set(value) {
        Object.defineProperty(this, key, { configurable: true, writable: true, value });
      }
    });
  }
  function installLazyProp(inst, key, make, enumerable) {
    const proto = claim(inst, key);
    if (!proto)
      return;
    Object.defineProperty(proto, key, {
      configurable: true,
      get() {
        const desc = { configurable: true, writable: true, enumerable, value: undefined };
        Object.defineProperty(this, key, desc);
        desc.value = make(this);
        Object.defineProperty(this, key, desc);
        return desc.value;
      },
      set(value) {
        Object.defineProperty(this, key, { configurable: true, writable: true, enumerable, value });
      }
    });
  }
  function constantCatch(value) {
    const fn = () => value;
    fn[CONSTANT_CATCH] = true;
    return fn;
  }
  var EVALUATING, captureStackTrace, allowsEval, getParsedType = (data) => {
    const t = typeof data;
    switch (t) {
      case "undefined":
        return "undefined";
      case "string":
        return "string";
      case "number":
        return Number.isNaN(data) ? "nan" : "number";
      case "boolean":
        return "boolean";
      case "function":
        return "function";
      case "bigint":
        return "bigint";
      case "symbol":
        return "symbol";
      case "object":
        if (Array.isArray(data)) {
          return "array";
        }
        if (data === null) {
          return "null";
        }
        if (data.then && typeof data.then === "function" && data.catch && typeof data.catch === "function") {
          return "promise";
        }
        if (typeof Map !== "undefined" && data instanceof Map) {
          return "map";
        }
        if (typeof Set !== "undefined" && data instanceof Set) {
          return "set";
        }
        if (typeof Date !== "undefined" && data instanceof Date) {
          return "date";
        }
        if (typeof File !== "undefined" && data instanceof File) {
          return "file";
        }
        return "object";
      default:
        throw new Error(`Unknown data type: ${t}`);
    }
  }, propertyKeyTypes, primitiveTypes, NUMBER_FORMAT_RANGES, BIGINT_FORMAT_RANGES, highSurrogate, installing, broke = false, breaker, CONSTANT_CATCH = "~constantCatch";
  var init_util = __esm(() => {
    init_core();
    EVALUATING = /* @__PURE__ */ Symbol("evaluating");
    captureStackTrace = "captureStackTrace" in Error ? Error.captureStackTrace : (..._args) => {};
    allowsEval = /* @__PURE__ */ cached(() => {
      if (globalConfig.jitless) {
        return false;
      }
      if (typeof navigator !== "undefined" && navigator?.userAgent?.includes("Cloudflare")) {
        return false;
      }
      try {
        const F = Function;
        new F("");
        return true;
      } catch (_) {
        return false;
      }
    });
    propertyKeyTypes = /* @__PURE__ */ new Set(["string", "number", "symbol"]);
    primitiveTypes = /* @__PURE__ */ new Set([
      "string",
      "number",
      "bigint",
      "boolean",
      "symbol",
      "undefined"
    ]);
    NUMBER_FORMAT_RANGES = /* @__PURE__ */ (() => ({
      safeint: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
      int32: [-2147483648, 2147483647],
      uint32: [0, 4294967295],
      float32: [-340282346638528860000000000000000000000, 340282346638528860000000000000000000000],
      float64: [-Number.MAX_VALUE, Number.MAX_VALUE]
    }))();
    BIGINT_FORMAT_RANGES = {
      int64: [/* @__PURE__ */ BigInt("-9223372036854775808"), /* @__PURE__ */ BigInt("9223372036854775807")],
      uint64: [/* @__PURE__ */ BigInt(0), /* @__PURE__ */ BigInt("18446744073709551615")]
    };
    highSurrogate = /[\uD800-\uDBFF]/;
    breaker = {
      configurable: true,
      get() {
        broke = true;
        return;
      }
    };
  });

  // node_modules/zod/v4/core/core.js
  function newError(Definition) {
    const E = _E;
    if (E) {
      const saved = E.stackTraceLimit;
      if (typeof saved === "number") {
        try {
          E.stackTraceLimit = 0;
        } catch {
          _E = null;
          return new Definition;
        }
        try {
          return new Definition;
        } finally {
          E.stackTraceLimit = saved;
        }
      }
    }
    return new Definition;
  }
  function $constructor(name, initializer, proto, params) {
    const zodProto = {};
    function Internals(def) {
      this.def = def;
      this.constr = _;
      this.traits = new Set;
    }
    Internals.prototype = zodProto;
    const protoMembers = proto;
    const initialized = protoMembers && new WeakSet;
    function init(inst, def) {
      if (!inst._zod) {
        _zodDesc.value = new Internals(def);
        try {
          Object.defineProperty(inst, "_zod", _zodDesc);
        } finally {
          _zodDesc.value = undefined;
        }
      } else if (inst._zod.traits.has(name)) {
        return;
      }
      inst._zod.traits.add(name);
      initializer(inst, def);
      if (initialized) {
        const own2 = Object.getPrototypeOf(inst);
        const ctorProto = inst._zod.constr.prototype;
        let up = own2;
        while (up && up !== ctorProto)
          up = Object.getPrototypeOf(up);
        const target = up ?? own2;
        if (!initialized.has(target)) {
          initialized.add(target);
          members(target, protoMembers);
        }
      }
      const proto2 = _.prototype;
      for (const k in proto2) {
        if (!Object.prototype.hasOwnProperty.call(proto2, k))
          continue;
        if (!(k in inst)) {
          inst[k] = proto2[k].bind(inst);
        }
      }
    }
    const Parent = params?.Parent ?? Object;

    class Definition extends Parent {
    }
    Object.defineProperty(Definition, "name", { value: name });
    function _(def) {
      const inst = params?.Parent ? newError(Definition) : this;
      init(inst, def);
      const deferred = inst._zod.deferred;
      if (deferred) {
        for (const fn of deferred) {
          fn();
        }
        inst._zod.deferred = undefined;
      }
      const pp = globalThis.__zod_globalConfig?.postProcessor;
      if (pp)
        pp(inst);
      return inst;
    }
    Object.defineProperty(_, "init", { value: init });
    Object.defineProperty(_, Symbol.hasInstance, {
      value: (inst) => {
        if (params?.Parent && inst instanceof params.Parent)
          return true;
        return inst?._zod?.traits?.has(name);
      }
    });
    Object.defineProperty(_, "name", { value: name });
    return _;
  }
  function config(newConfig) {
    if (newConfig)
      Object.assign(globalConfig, newConfig);
    return globalConfig;
  }
  var _a, NEVER, _zodDesc, _E, $brand, $ZodAsyncError, $ZodEncodeError, globalConfig;
  var init_core = __esm(() => {
    init_util();
    NEVER = /* @__PURE__ */ Object.freeze({
      status: "aborted"
    });
    _zodDesc = { value: undefined, enumerable: false };
    _E = "captureStackTrace" in Error ? Error : null;
    $brand = /* @__PURE__ */ Symbol("zod_brand");
    $ZodAsyncError = class $ZodAsyncError extends Error {
      constructor() {
        super(`Encountered Promise during synchronous parse. Use .parseAsync() instead.`);
      }
    };
    $ZodEncodeError = class $ZodEncodeError extends Error {
      constructor(name) {
        super(`Encountered unidirectional transform during encode: ${name}`);
        this.name = "ZodEncodeError";
      }
    };
    (_a = globalThis).__zod_globalConfig ?? (_a.__zod_globalConfig = {});
    globalConfig = globalThis.__zod_globalConfig;
  });

  // node_modules/zod/v4/core/errors.js
  function _getMessage() {
    const internals = this._zod;
    internals.message ?? (internals.message = JSON.stringify(internals.def, jsonStringifyReplacer, 2));
    return internals.message;
  }
  function _setMessage(value) {
    this._zod.message = value;
  }
  function node(obj, key, make) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) {
      if (key === "__proto__") {
        Object.defineProperty(obj, key, { value: make(), writable: true, enumerable: true, configurable: true });
      } else {
        obj[key] = make();
      }
    }
    return obj[key];
  }
  function flattenError(error, mapper = (issue2) => issue2.message) {
    const fieldErrors = {};
    const formErrors = [];
    for (const sub of error.issues) {
      if (sub.path.length > 0) {
        node(fieldErrors, sub.path[0], () => []).push(mapper(sub));
      } else {
        formErrors.push(mapper(sub));
      }
    }
    return { formErrors, fieldErrors };
  }
  function formatError(error, mapper = (issue2) => issue2.message) {
    const fieldErrors = { _errors: [] };
    const processError = (error2, path = []) => {
      for (const issue2 of error2.issues) {
        if (issue2.code === "invalid_union" && issue2.errors.length) {
          issue2.errors.map((issues) => processError({ issues }, [...path, ...issue2.path]));
        } else if (issue2.code === "invalid_key") {
          processError({ issues: issue2.issues }, [...path, ...issue2.path]);
        } else if (issue2.code === "invalid_element") {
          processError({ issues: issue2.issues }, [...path, ...issue2.path]);
        } else {
          const fullpath = [...path, ...issue2.path];
          if (fullpath.length === 0) {
            fieldErrors._errors.push(mapper(issue2));
          } else {
            let curr = fieldErrors;
            let i = 0;
            while (i < fullpath.length) {
              const el = fullpath[i];
              const terminal = i === fullpath.length - 1;
              if (el === "_errors") {
                if (terminal)
                  curr._errors.push(mapper(issue2));
                i++;
                continue;
              }
              if (!Object.prototype.hasOwnProperty.call(curr, el)) {
                Object.defineProperty(curr, el, {
                  value: { _errors: [] },
                  enumerable: true,
                  writable: true,
                  configurable: true
                });
              }
              const node2 = curr[el];
              if (terminal) {
                node2._errors.push(mapper(issue2));
              }
              curr = node2;
              i++;
            }
          }
        }
      }
    };
    processError(error);
    return fieldErrors;
  }
  function treeifyError(error, mapper = (issue2) => issue2.message) {
    const result = { errors: [] };
    const processError = (error2, path = []) => {
      var _a2;
      for (const issue2 of error2.issues) {
        if (issue2.code === "invalid_union" && issue2.errors.length) {
          issue2.errors.map((issues) => processError({ issues }, [...path, ...issue2.path]));
        } else if (issue2.code === "invalid_key") {
          processError({ issues: issue2.issues }, [...path, ...issue2.path]);
        } else if (issue2.code === "invalid_element") {
          processError({ issues: issue2.issues }, [...path, ...issue2.path]);
        } else {
          const fullpath = [...path, ...issue2.path];
          if (fullpath.length === 0) {
            result.errors.push(mapper(issue2));
            continue;
          }
          let curr = result;
          let i = 0;
          while (i < fullpath.length) {
            const el = fullpath[i];
            const terminal = i === fullpath.length - 1;
            if (typeof el === "string") {
              curr.properties ?? (curr.properties = {});
              if (!Object.prototype.hasOwnProperty.call(curr.properties, el)) {
                Object.defineProperty(curr.properties, el, {
                  value: { errors: [] },
                  enumerable: true,
                  writable: true,
                  configurable: true
                });
              }
              curr = curr.properties[el];
            } else {
              curr.items ?? (curr.items = []);
              (_a2 = curr.items)[el] ?? (_a2[el] = { errors: [] });
              curr = curr.items[el];
            }
            if (terminal) {
              curr.errors.push(mapper(issue2));
            }
            i++;
          }
        }
      }
    };
    processError(error);
    return result;
  }
  function toDotPath(_path) {
    const segs = [];
    const path = _path.map((seg) => typeof seg === "object" ? seg.key : seg);
    for (const seg of path) {
      if (typeof seg === "number")
        segs.push(`[${seg}]`);
      else if (typeof seg === "symbol")
        segs.push(`[${JSON.stringify(String(seg))}]`);
      else if (/[^\w$]/.test(seg))
        segs.push(`[${JSON.stringify(seg)}]`);
      else {
        if (segs.length)
          segs.push(".");
        segs.push(seg);
      }
    }
    return segs.join("");
  }
  function prettifyError(error) {
    const lines = [];
    const issues = [...error.issues].sort((a, b) => (a.path ?? []).length - (b.path ?? []).length);
    for (const issue2 of issues) {
      lines.push(`✖ ${issue2.message}`);
      if (issue2.path?.length)
        lines.push(`  → at ${toDotPath(issue2.path)}`);
    }
    return lines.join(`
`);
  }
  var _messageDesc, _issuesDesc, _installedToString, initializer = (inst, def) => {
    inst.name = "$ZodError";
    _issuesDesc.value = def;
    Object.defineProperty(inst, "issues", _issuesDesc);
    _issuesDesc.value = undefined;
    Object.defineProperty(inst, "message", _messageDesc);
    const proto = Object.getPrototypeOf(inst);
    if (!_installedToString.has(proto)) {
      _installedToString.add(proto);
      Object.defineProperty(proto, "toString", {
        configurable: true,
        enumerable: false,
        get() {
          const value = () => this.message;
          Object.defineProperty(this, "toString", { value, configurable: true, writable: true });
          return value;
        },
        set(value) {
          Object.defineProperty(this, "toString", { value, configurable: true, writable: true });
        }
      });
    }
  }, $ZodError, $ZodRealError;
  var init_errors = __esm(() => {
    init_core();
    init_util();
    _messageDesc = {
      get: _getMessage,
      set: _setMessage,
      enumerable: true,
      configurable: true
    };
    _issuesDesc = { value: undefined, enumerable: false };
    _installedToString = /* @__PURE__ */ new WeakSet([Object.prototype, Error.prototype]);
    $ZodError = $constructor("$ZodError", initializer);
    $ZodRealError = $constructor("$ZodError", initializer, undefined, {
      Parent: Error
    });
  });

  // node_modules/zod/v4/core/parse.js
  function finalizeParams(callee, params) {
    return { callee: params?.callee ?? callee, Err: params?.Err };
  }
  function failure(Err, issues, ctx) {
    let error;
    return {
      success: false,
      get error() {
        if (!error) {
          error = new Err(issues.map((iss) => finalizeIssue(iss, ctx, config())));
          issues = undefined;
          ctx = undefined;
        }
        return error;
      },
      set error(e) {
        error = e;
        issues = undefined;
        ctx = undefined;
      }
    };
  }
  function validateFallback(schema, value, _ctx) {
    const ctx = _ctx ? { ..._ctx, async: false, abortEarly: true } : { async: false, abortEarly: true };
    const fallbackRun = schema._zod.bag.fallbackRun;
    let result;
    if (fallbackRun) {
      ctx[COMPILE_FALLBACK] = true;
      result = fallbackRun({ value, issues: [] }, ctx);
    } else {
      result = schema._zod.run({ value, issues: [] }, ctx);
    }
    if (result instanceof Promise) {
      throw new $ZodAsyncError;
    }
    return result.issues.length === 0;
  }
  var _parse = (_Err) => {
    const fn = (schema, value, _ctx, _params) => {
      const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
      const result = schema._zod.run({ value, issues: [] }, ctx);
      if (result instanceof Promise) {
        throw new $ZodAsyncError;
      }
      if (result.issues.length) {
        const e = new (_params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
        captureStackTrace(e, _params?.callee ?? fn);
        throw e;
      }
      return result.value;
    };
    return fn;
  }, parse, _parseAsync = (_Err) => {
    const fn = async (schema, value, _ctx, params) => {
      const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
      let result = schema._zod.run({ value, issues: [] }, ctx);
      if (result instanceof Promise)
        result = await result;
      if (result.issues.length) {
        const e = new (params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
        captureStackTrace(e, params?.callee ?? fn);
        throw e;
      }
      return result.value;
    };
    return fn;
  }, parseAsync, _safeParse = (_Err) => (schema, value, _ctx) => {
    const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
    const result = schema._zod.run({ value, issues: [] }, ctx);
    if (result instanceof Promise) {
      throw new $ZodAsyncError;
    }
    return result.issues.length ? failure(_Err, result.issues, ctx) : { success: true, data: result.value };
  }, safeParse, _safeParseAsync = (_Err) => async (schema, value, _ctx) => {
    const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
    let result = schema._zod.run({ value, issues: [] }, ctx);
    if (result instanceof Promise)
      result = await result;
    return result.issues.length ? failure(_Err, result.issues, ctx) : { success: true, data: result.value };
  }, safeParseAsync, COMPILE_INVALID, COMPILE_FALLBACK, validate = (schema, value, _ctx) => {
    const validator = schema._zod.bag.validator;
    if (validator !== undefined) {
      if (validator(value) !== COMPILE_INVALID)
        return true;
      if (validator.definite === true && _ctx === undefined)
        return false;
    }
    return validateFallback(schema, value, _ctx);
  }, validateAsync = async (schema, value, _ctx) => {
    const ctx = _ctx ? { ..._ctx, async: true, abortEarly: true } : { async: true, abortEarly: true };
    let result = schema._zod.run({ value, issues: [] }, ctx);
    if (result instanceof Promise)
      result = await result;
    return result.issues.length === 0;
  }, _encode = (_Err) => {
    const parse2 = _parse(_Err);
    const fn = (schema, value, _ctx, _params) => {
      const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
      return parse2(schema, value, ctx, finalizeParams(fn, _params));
    };
    return fn;
  }, encode, _decode = (_Err) => {
    const parse2 = _parse(_Err);
    const fn = (schema, value, _ctx, _params) => {
      return parse2(schema, value, _ctx, finalizeParams(fn, _params));
    };
    return fn;
  }, decode, _encodeAsync = (_Err) => {
    const parseAsync2 = _parseAsync(_Err);
    const fn = async (schema, value, _ctx, _params) => {
      const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
      return await parseAsync2(schema, value, ctx, finalizeParams(fn, _params));
    };
    return fn;
  }, encodeAsync, _decodeAsync = (_Err) => {
    const parseAsync2 = _parseAsync(_Err);
    const fn = async (schema, value, _ctx, _params) => {
      return await parseAsync2(schema, value, _ctx, finalizeParams(fn, _params));
    };
    return fn;
  }, decodeAsync, _safeEncode = (_Err) => (schema, value, _ctx) => {
    const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
    return _safeParse(_Err)(schema, value, ctx);
  }, safeEncode, _safeDecode = (_Err) => (schema, value, _ctx) => {
    return _safeParse(_Err)(schema, value, _ctx);
  }, safeDecode, _safeEncodeAsync = (_Err) => async (schema, value, _ctx) => {
    const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
    return _safeParseAsync(_Err)(schema, value, ctx);
  }, safeEncodeAsync, _safeDecodeAsync = (_Err) => async (schema, value, _ctx) => {
    return _safeParseAsync(_Err)(schema, value, _ctx);
  }, safeDecodeAsync;
  var init_parse = __esm(() => {
    init_core();
    init_errors();
    init_util();
    parse = /* @__PURE__ */ _parse($ZodRealError);
    parseAsync = /* @__PURE__ */ _parseAsync($ZodRealError);
    safeParse = /* @__PURE__ */ _safeParse($ZodRealError);
    safeParseAsync = /* @__PURE__ */ _safeParseAsync($ZodRealError);
    COMPILE_INVALID = /* @__PURE__ */ Symbol.for("zod.compile.invalid");
    COMPILE_FALLBACK = /* @__PURE__ */ Symbol.for("zod.compile.fallback");
    encode = /* @__PURE__ */ _encode($ZodRealError);
    decode = /* @__PURE__ */ _decode($ZodRealError);
    encodeAsync = /* @__PURE__ */ _encodeAsync($ZodRealError);
    decodeAsync = /* @__PURE__ */ _decodeAsync($ZodRealError);
    safeEncode = /* @__PURE__ */ _safeEncode($ZodRealError);
    safeDecode = /* @__PURE__ */ _safeDecode($ZodRealError);
    safeEncodeAsync = /* @__PURE__ */ _safeEncodeAsync($ZodRealError);
    safeDecodeAsync = /* @__PURE__ */ _safeDecodeAsync($ZodRealError);
  });

  // node_modules/zod/v4/core/regexes.js
  var exports_regexes = {};
  __export(exports_regexes, {
    xid: () => xid,
    uuid7: () => uuid7,
    uuid6: () => uuid6,
    uuid4: () => uuid4,
    uuid: () => uuid,
    uppercase: () => uppercase,
    unicodeEmail: () => unicodeEmail,
    undefined: () => _undefined,
    ulid: () => ulid,
    time: () => time,
    string: () => string,
    sha512_hex: () => sha512_hex,
    sha512_base64url: () => sha512_base64url,
    sha512_base64: () => sha512_base64,
    sha384_hex: () => sha384_hex,
    sha384_base64url: () => sha384_base64url,
    sha384_base64: () => sha384_base64,
    sha256_hex: () => sha256_hex,
    sha256_base64url: () => sha256_base64url,
    sha256_base64: () => sha256_base64,
    sha1_hex: () => sha1_hex,
    sha1_base64url: () => sha1_base64url,
    sha1_base64: () => sha1_base64,
    rfc5322Email: () => rfc5322Email,
    number: () => number,
    null: () => _null,
    nanoidOfLength: () => nanoidOfLength,
    nanoid: () => nanoid,
    md5_hex: () => md5_hex,
    md5_base64url: () => md5_base64url,
    md5_base64: () => md5_base64,
    mac: () => mac,
    lowercase: () => lowercase,
    ksuid: () => ksuid,
    ipv6: () => ipv6,
    ipv4: () => ipv4,
    integer: () => integer,
    idnEmail: () => idnEmail,
    iban: () => iban,
    httpProtocol: () => httpProtocol,
    html5Email: () => html5Email,
    hostname: () => hostname,
    hex: () => hex,
    guid: () => guid,
    extendedDuration: () => extendedDuration,
    emoji: () => emoji,
    email: () => email,
    e164: () => e164,
    duration: () => duration,
    domain: () => domain,
    datetime: () => datetime,
    date: () => date,
    currencyCode: () => currencyCode,
    cuid2: () => cuid2,
    cuid: () => cuid,
    creditCard: () => creditCard,
    cidrv6: () => cidrv6,
    cidrv4: () => cidrv4,
    browserEmail: () => browserEmail,
    boolean: () => boolean,
    bigint: () => bigint,
    base64url: () => base64url,
    base64: () => base64,
    anyString: () => anyString
  });
  function nanoidOfLength(length) {
    return new RegExp(`^[a-zA-Z0-9_-]{${length}}$`);
  }
  function emoji() {
    return new RegExp(_emoji, "u");
  }
  function anchor(source) {
    return new RegExp(`^${source}$`);
  }
  function timeSource(args) {
    const hhmm = `(?:[01]\\d|2[0-3]):[0-5]\\d`;
    const regex = typeof args.precision === "number" ? args.precision === -1 ? `${hhmm}` : args.precision === 0 ? `${hhmm}:[0-5]\\d` : `${hhmm}:[0-5]\\d\\.\\d{${args.precision}}` : args.seconds ? `${hhmm}:[0-5]\\d(?:\\.\\d+)?` : `${hhmm}(?::[0-5]\\d(?:\\.\\d+)?)?`;
    return regex;
  }
  function time(args) {
    return new RegExp(`^${timeSource(args)}$`);
  }
  function datetime(args) {
    const opts = ["Z"];
    if (args.offset)
      opts.push(`([+-](?:[01]\\d|2[0-3]):[0-5]\\d)`);
    const qualified = `${timeSource({ precision: args.precision, seconds: true })}(?:${opts.join("|")})`;
    const timeRegex = args.local ? `${qualified}|${timeSource({ precision: args.precision })}` : qualified;
    return new RegExp(`^${dateSource}T(?:${timeRegex})$`);
  }
  function fixedBase64(bodyLength, padding) {
    return new RegExp(`^[A-Za-z0-9+/]{${bodyLength}}${padding}$`);
  }
  function fixedBase64url(length) {
    return new RegExp(`^[A-Za-z0-9_-]{${length}}$`);
  }
  var cuid, cuid2, ulid, xid, ksuid, nanoid, duration, extendedDuration, guid, uuid = (version) => {
    if (!version)
      return /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/;
    return new RegExp(`^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-${version}[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12})$`);
  }, uuid4, uuid6, uuid7, email, html5Email, rfc5322Email, unicodeEmail, idnEmail, browserEmail, _emoji = `^(?=[\\s\\S]*[\\p{Extended_Pictographic}\\p{Regional_Indicator}\\u20E3])[\\p{Extended_Pictographic}\\p{Emoji_Component}]+$`, ipv4, ipv6, mac = (delimiter) => {
    const escapedDelim = escapeRegex(delimiter ?? ":");
    return new RegExp(`^(?:[0-9A-F]{2}${escapedDelim}){5}[0-9A-F]{2}$|^(?:[0-9a-f]{2}${escapedDelim}){5}[0-9a-f]{2}$`);
  }, cidrv4, cidrv6, base64, base64url, hostname, domain, httpProtocol, e164, creditCard, currencyCode, iban, dateSource = `(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))`, date, anyString, string = (params) => {
    const regex = params ? `[\\s\\S]{${params?.minimum ?? 0},${params?.maximum ?? ""}}` : `[\\s\\S]*`;
    return new RegExp(`^${regex}$`);
  }, bigint, integer, number, boolean, _null, _undefined, lowercase, uppercase, hex, md5_hex, md5_base64, md5_base64url, sha1_hex, sha1_base64, sha1_base64url, sha256_hex, sha256_base64, sha256_base64url, sha384_hex, sha384_base64, sha384_base64url, sha512_hex, sha512_base64, sha512_base64url;
  var init_regexes = __esm(() => {
    init_util();
    cuid = /^[cC][0-9a-z]{6,}$/;
    cuid2 = /^[0-9a-z]+$/;
    ulid = /^[0-7][0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{25}$/;
    xid = /^[0-9a-vA-V]{20}$/;
    ksuid = /^[A-Za-z0-9]{27}$/;
    nanoid = /^[a-zA-Z0-9_-]{21}$/;
    duration = /^P(?:(\d+W)|(?!.*W)(?=\d|T\d)(\d+Y)?(\d+M)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+([.,]\d+)?S)?)?)$/;
    extendedDuration = /^[-+]?P(?!$)(?:(?:[-+]?\d+Y)|(?:[-+]?\d+[.,]\d+Y$))?(?:(?:[-+]?\d+M)|(?:[-+]?\d+[.,]\d+M$))?(?:(?:[-+]?\d+W)|(?:[-+]?\d+[.,]\d+W$))?(?:(?:[-+]?\d+D)|(?:[-+]?\d+[.,]\d+D$))?(?:T(?=[\d+-])(?:(?:[-+]?\d+H)|(?:[-+]?\d+[.,]\d+H$))?(?:(?:[-+]?\d+M)|(?:[-+]?\d+[.,]\d+M$))?(?:[-+]?\d+(?:[.,]\d+)?S)?)??$/;
    guid = /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;
    uuid4 = /* @__PURE__ */ uuid(4);
    uuid6 = /* @__PURE__ */ uuid(6);
    uuid7 = /* @__PURE__ */ uuid(7);
    email = /^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;
    html5Email = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
    rfc5322Email = /^(([^<>()\[\]\\.,;:\s@"]+(\.[^<>()\[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/;
    unicodeEmail = /^[^\s@"]{1,64}@[^\s@]{1,255}$/u;
    idnEmail = unicodeEmail;
    browserEmail = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
    ipv4 = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])$/;
    ipv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))$/;
    cidrv4 = /^((25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\/([0-9]|[1-2][0-9]|3[0-2])$/;
    cidrv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))\/(12[0-8]|1[01][0-9]|[1-9]?[0-9])$/;
    base64 = /^$|^(?:[0-9a-zA-Z+/]{4})*(?:(?:[0-9a-zA-Z+/]{2}==)|(?:[0-9a-zA-Z+/]{3}=))?$/;
    base64url = /^(?:[A-Za-z0-9_-]{4})*(?:[A-Za-z0-9_-]{2,3})?$/;
    hostname = /^(?=.{1,253}\.?$)[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[-0-9a-zA-Z]{0,61}[0-9a-zA-Z])?)*\.?$/;
    domain = /^(?=.{1,253}$)([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/;
    httpProtocol = /^https?$/;
    e164 = /^\+[1-9]\d{6,14}$/;
    creditCard = /^\d(?:[ -]?\d){11,18}$/;
    currencyCode = /^(?:AED|AFN|ALL|AMD|AOA|ARS|AUD|AWG|AZN|BAM|BBD|BDT|BHD|BIF|BMD|BND|BOB|BOV|BRL|BSD|BTN|BWP|BYN|BZD|CAD|CDF|CHE|CHF|CHW|CLF|CLP|CNY|COP|COU|CRC|CUP|CVE|CZK|DJF|DKK|DOP|DZD|EGP|ERN|ETB|EUR|FJD|FKP|GBP|GEL|GHS|GIP|GMD|GNF|GTQ|GYD|HKD|HNL|HTG|HUF|IDR|ILS|INR|IQD|IRR|ISK|JMD|JOD|JPY|KES|KGS|KHR|KMF|KPW|KRW|KWD|KYD|KZT|LAK|LBP|LKR|LRD|LSL|LYD|MAD|MDL|MGA|MKD|MMK|MNT|MOP|MRU|MUR|MVR|MWK|MXN|MXV|MYR|MZN|NAD|NGN|NIO|NOK|NPR|NZD|OMR|PAB|PEN|PGK|PHP|PKR|PLN|PYG|QAR|RON|RSD|RUB|RWF|SAR|SBD|SCR|SDG|SEK|SGD|SHP|SLE|SOS|SRD|SSP|STN|SVC|SYP|SZL|THB|TJS|TMT|TND|TOP|TRY|TTD|TWD|TZS|UAH|UGX|USD|USN|UYI|UYU|UYW|UZS|VED|VES|VND|VUV|WST|XAD|XAF|XAG|XAU|XBA|XBB|XBC|XBD|XCD|XCG|XDR|XOF|XPD|XPF|XPT|XSU|XTS|XUA|XXX|YER|ZAR|ZMW|ZWG)$/;
    iban = /^[A-Z]{2}(?!00|01|99)\d{2}[A-Z0-9]{11,30}$/;
    date = /* @__PURE__ */ anchor(dateSource);
    anyString = /^[\s\S]{0,}$/;
    bigint = /^-?\d+n?$/;
    integer = /^-?\d+$/;
    number = /^-?\d+(?:\.\d+)?$/;
    boolean = /^(?:true|false)$/i;
    _null = /^null$/i;
    _undefined = /^undefined$/i;
    lowercase = /^[^A-Z]*$/;
    uppercase = /^[^a-z]*$/;
    hex = /^[0-9a-fA-F]*$/;
    md5_hex = /^[0-9a-fA-F]{32}$/;
    md5_base64 = /* @__PURE__ */ fixedBase64(22, "==");
    md5_base64url = /* @__PURE__ */ fixedBase64url(22);
    sha1_hex = /^[0-9a-fA-F]{40}$/;
    sha1_base64 = /* @__PURE__ */ fixedBase64(27, "=");
    sha1_base64url = /* @__PURE__ */ fixedBase64url(27);
    sha256_hex = /^[0-9a-fA-F]{64}$/;
    sha256_base64 = /* @__PURE__ */ fixedBase64(43, "=");
    sha256_base64url = /* @__PURE__ */ fixedBase64url(43);
    sha384_hex = /^[0-9a-fA-F]{96}$/;
    sha384_base64 = /* @__PURE__ */ fixedBase64(64, "");
    sha384_base64url = /* @__PURE__ */ fixedBase64url(64);
    sha512_hex = /^[0-9a-fA-F]{128}$/;
    sha512_base64 = /* @__PURE__ */ fixedBase64(86, "==");
    sha512_base64url = /* @__PURE__ */ fixedBase64url(86);
  });

  // node_modules/zod/v4/core/checks.js
  function handleCheckPropertyResult(result, payload, property) {
    if (result.issues.length) {
      payload.issues.push(...prefixIssues(property, result.issues));
    }
  }
  var $ZodCheck, _whenHasSize = (payload) => {
    const val = payload.value;
    return !nullish(val) && val.size !== undefined;
  }, _whenHasLength = (payload) => {
    const val = payload.value;
    return !nullish(val) && val.length !== undefined;
  }, numericOriginMap, $ZodCheckLessThan, $ZodCheckGreaterThan, $ZodCheckMultipleOf, $ZodCheckNumberFormat, $ZodCheckBigIntFormat, $ZodCheckMaxSize, $ZodCheckMinSize, $ZodCheckSizeEquals, $ZodCheckMaxLength, $ZodCheckMinLength, $ZodCheckLengthEquals, $ZodCheckStringFormat, $ZodCheckRegex, $ZodCheckLowerCase, $ZodCheckUpperCase, $ZodCheckIncludes, $ZodCheckStartsWith, $ZodCheckEndsWith, $ZodCheckProperty, $ZodCheckProperties, $ZodCheckMimeType, $ZodCheckOverwrite;
  var init_checks = __esm(() => {
    init_core();
    init_regexes();
    init_util();
    $ZodCheck = /* @__PURE__ */ $constructor("$ZodCheck", (inst, def) => {
      var _a2;
      inst._zod ?? (inst._zod = {});
      inst._zod.def = def;
      (_a2 = inst._zod).onattach ?? (_a2.onattach = []);
    });
    numericOriginMap = {
      number: "number",
      bigint: "bigint",
      object: "date"
    };
    $ZodCheckLessThan = /* @__PURE__ */ $constructor("$ZodCheckLessThan", (inst, def) => {
      $ZodCheck.init(inst, def);
      const origin = numericOriginMap[typeof def.value];
      inst._zod.check = (payload) => {
        if (def.inclusive ? payload.value <= def.value : payload.value < def.value) {
          return;
        }
        payload.issues.push({
          origin: numericOriginMap[typeof payload.value] ?? origin,
          code: "too_big",
          maximum: typeof def.value === "object" ? def.value.getTime() : def.value,
          input: payload.value,
          inclusive: def.inclusive,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckGreaterThan = /* @__PURE__ */ $constructor("$ZodCheckGreaterThan", (inst, def) => {
      $ZodCheck.init(inst, def);
      const origin = numericOriginMap[typeof def.value];
      inst._zod.check = (payload) => {
        if (def.inclusive ? payload.value >= def.value : payload.value > def.value) {
          return;
        }
        payload.issues.push({
          origin: numericOriginMap[typeof payload.value] ?? origin,
          code: "too_small",
          minimum: typeof def.value === "object" ? def.value.getTime() : def.value,
          input: payload.value,
          inclusive: def.inclusive,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckMultipleOf = /* @__PURE__ */ $constructor("$ZodCheckMultipleOf", (inst, def) => {
      $ZodCheck.init(inst, def);
      inst._zod.check = (payload) => {
        if (typeof payload.value !== typeof def.value)
          throw new Error("Cannot mix number and bigint in multiple_of check.");
        const isMultiple = typeof payload.value === "bigint" ? def.value !== BigInt(0) && payload.value % def.value === BigInt(0) : floatSafeRemainder(payload.value, def.value) === 0;
        if (isMultiple)
          return;
        payload.issues.push({
          origin: typeof payload.value,
          code: "not_multiple_of",
          divisor: def.value,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckNumberFormat = /* @__PURE__ */ $constructor("$ZodCheckNumberFormat", (inst, def) => {
      $ZodCheck.init(inst, def);
      def.format = def.format || "float64";
      const isInt = def.format?.includes("int");
      const origin = isInt ? "int" : "number";
      const [minimum, maximum] = NUMBER_FORMAT_RANGES[def.format];
      inst._zod.check = (payload) => {
        const input = payload.value;
        if (isInt) {
          if (!Number.isInteger(input)) {
            payload.issues.push({
              expected: origin,
              format: def.format,
              code: "invalid_type",
              continue: false,
              input,
              inst
            });
            return;
          }
          if (!Number.isSafeInteger(input)) {
            if (input > 0) {
              payload.issues.push({
                input,
                code: "too_big",
                maximum: Number.MAX_SAFE_INTEGER,
                note: "Integers must be within the safe integer range.",
                inst,
                origin,
                inclusive: true,
                continue: !def.abort
              });
            } else {
              payload.issues.push({
                input,
                code: "too_small",
                minimum: Number.MIN_SAFE_INTEGER,
                note: "Integers must be within the safe integer range.",
                inst,
                origin,
                inclusive: true,
                continue: !def.abort
              });
            }
            return;
          }
        }
        if (input < minimum) {
          payload.issues.push({
            origin: "number",
            input,
            code: "too_small",
            minimum,
            inclusive: true,
            inst,
            continue: !def.abort
          });
        }
        if (input > maximum) {
          payload.issues.push({
            origin: "number",
            input,
            code: "too_big",
            maximum,
            inclusive: true,
            inst,
            continue: !def.abort
          });
        }
      };
    });
    $ZodCheckBigIntFormat = /* @__PURE__ */ $constructor("$ZodCheckBigIntFormat", (inst, def) => {
      $ZodCheck.init(inst, def);
      const [minimum, maximum] = BIGINT_FORMAT_RANGES[def.format];
      inst._zod.check = (payload) => {
        const input = payload.value;
        if (input < minimum) {
          payload.issues.push({
            origin: "bigint",
            input,
            code: "too_small",
            minimum,
            inclusive: true,
            inst,
            continue: !def.abort
          });
        }
        if (input > maximum) {
          payload.issues.push({
            origin: "bigint",
            input,
            code: "too_big",
            maximum,
            inclusive: true,
            inst,
            continue: !def.abort
          });
        }
      };
    });
    $ZodCheckMaxSize = /* @__PURE__ */ $constructor("$ZodCheckMaxSize", (inst, def) => {
      var _a2;
      $ZodCheck.init(inst, def);
      (_a2 = inst._zod.def).when ?? (_a2.when = _whenHasSize);
      inst._zod.check = (payload) => {
        const input = payload.value;
        const size = input.size;
        if (size <= def.maximum)
          return;
        payload.issues.push({
          origin: getSizableOrigin(input),
          code: "too_big",
          maximum: def.maximum,
          inclusive: true,
          input,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckMinSize = /* @__PURE__ */ $constructor("$ZodCheckMinSize", (inst, def) => {
      var _a2;
      $ZodCheck.init(inst, def);
      (_a2 = inst._zod.def).when ?? (_a2.when = _whenHasSize);
      inst._zod.check = (payload) => {
        const input = payload.value;
        const size = input.size;
        if (size >= def.minimum)
          return;
        payload.issues.push({
          origin: getSizableOrigin(input),
          code: "too_small",
          minimum: def.minimum,
          inclusive: true,
          input,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckSizeEquals = /* @__PURE__ */ $constructor("$ZodCheckSizeEquals", (inst, def) => {
      var _a2;
      $ZodCheck.init(inst, def);
      (_a2 = inst._zod.def).when ?? (_a2.when = _whenHasSize);
      inst._zod.check = (payload) => {
        const input = payload.value;
        const size = input.size;
        if (size === def.size)
          return;
        const tooBig = size > def.size;
        payload.issues.push({
          origin: getSizableOrigin(input),
          ...tooBig ? { code: "too_big", maximum: def.size } : { code: "too_small", minimum: def.size },
          inclusive: true,
          exact: true,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckMaxLength = /* @__PURE__ */ $constructor("$ZodCheckMaxLength", (inst, def) => {
      var _a2;
      $ZodCheck.init(inst, def);
      (_a2 = inst._zod.def).when ?? (_a2.when = _whenHasLength);
      inst._zod.check = (payload) => {
        const input = payload.value;
        const units = input.length;
        const length = typeof input === "string" && units > def.maximum ? codePointLength(input) : units;
        if (length <= def.maximum)
          return;
        const origin = getLengthableOrigin(input);
        payload.issues.push({
          origin,
          code: "too_big",
          maximum: def.maximum,
          inclusive: true,
          input,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckMinLength = /* @__PURE__ */ $constructor("$ZodCheckMinLength", (inst, def) => {
      var _a2;
      $ZodCheck.init(inst, def);
      (_a2 = inst._zod.def).when ?? (_a2.when = _whenHasLength);
      inst._zod.check = (payload) => {
        const input = payload.value;
        const units = input.length;
        const length = typeof input === "string" && units >= def.minimum && units < def.minimum * 2 ? codePointLength(input) : units;
        if (length >= def.minimum)
          return;
        const origin = getLengthableOrigin(input);
        payload.issues.push({
          origin,
          code: "too_small",
          minimum: def.minimum,
          inclusive: true,
          input,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckLengthEquals = /* @__PURE__ */ $constructor("$ZodCheckLengthEquals", (inst, def) => {
      var _a2;
      $ZodCheck.init(inst, def);
      (_a2 = inst._zod.def).when ?? (_a2.when = _whenHasLength);
      inst._zod.check = (payload) => {
        const input = payload.value;
        const units = input.length;
        const length = typeof input === "string" && units >= def.length && units <= def.length * 2 ? codePointLength(input) : units;
        if (length === def.length)
          return;
        const origin = getLengthableOrigin(input);
        const tooBig = length > def.length;
        payload.issues.push({
          origin,
          ...tooBig ? { code: "too_big", maximum: def.length } : { code: "too_small", minimum: def.length },
          inclusive: true,
          exact: true,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckStringFormat = /* @__PURE__ */ $constructor("$ZodCheckStringFormat", (inst, def) => {
      var _a2, _b;
      $ZodCheck.init(inst, def);
      if (def.pattern)
        (_a2 = inst._zod).check ?? (_a2.check = (payload) => {
          def.pattern.lastIndex = 0;
          if (def.pattern.test(payload.value))
            return;
          payload.issues.push({
            origin: "string",
            code: "invalid_format",
            format: def.format,
            input: payload.value,
            ...def.pattern ? { pattern: def.pattern.toString() } : {},
            inst,
            continue: !def.abort
          });
        });
      else
        (_b = inst._zod).check ?? (_b.check = () => {});
    });
    $ZodCheckRegex = /* @__PURE__ */ $constructor("$ZodCheckRegex", (inst, def) => {
      $ZodCheckStringFormat.init(inst, def);
      inst._zod.check = (payload) => {
        def.pattern.lastIndex = 0;
        if (def.pattern.test(payload.value))
          return;
        payload.issues.push({
          origin: "string",
          code: "invalid_format",
          format: "regex",
          input: payload.value,
          pattern: def.pattern.toString(),
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckLowerCase = /* @__PURE__ */ $constructor("$ZodCheckLowerCase", (inst, def) => {
      def.pattern ?? (def.pattern = lowercase);
      $ZodCheckStringFormat.init(inst, def);
    });
    $ZodCheckUpperCase = /* @__PURE__ */ $constructor("$ZodCheckUpperCase", (inst, def) => {
      def.pattern ?? (def.pattern = uppercase);
      $ZodCheckStringFormat.init(inst, def);
    });
    $ZodCheckIncludes = /* @__PURE__ */ $constructor("$ZodCheckIncludes", (inst, def) => {
      $ZodCheck.init(inst, def);
      const escapedRegex = escapeRegex(def.includes);
      const pattern = new RegExp(typeof def.position === "number" ? `^.{${def.position},}${escapedRegex}` : escapedRegex);
      def.pattern = pattern;
      inst._zod.check = (payload) => {
        if (payload.value.includes(def.includes, def.position))
          return;
        payload.issues.push({
          origin: "string",
          code: "invalid_format",
          format: "includes",
          includes: def.includes,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckStartsWith = /* @__PURE__ */ $constructor("$ZodCheckStartsWith", (inst, def) => {
      $ZodCheck.init(inst, def);
      const pattern = new RegExp(`^${escapeRegex(def.prefix)}.*`);
      def.pattern ?? (def.pattern = pattern);
      inst._zod.check = (payload) => {
        if (payload.value.startsWith(def.prefix))
          return;
        payload.issues.push({
          origin: "string",
          code: "invalid_format",
          format: "starts_with",
          prefix: def.prefix,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckEndsWith = /* @__PURE__ */ $constructor("$ZodCheckEndsWith", (inst, def) => {
      $ZodCheck.init(inst, def);
      const pattern = new RegExp(`.*${escapeRegex(def.suffix)}$`);
      def.pattern ?? (def.pattern = pattern);
      inst._zod.check = (payload) => {
        if (payload.value.endsWith(def.suffix))
          return;
        payload.issues.push({
          origin: "string",
          code: "invalid_format",
          format: "ends_with",
          suffix: def.suffix,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckProperty = /* @__PURE__ */ $constructor("$ZodCheckProperty", (inst, def) => {
      $ZodCheck.init(inst, def);
      inst._zod.check = (payload) => {
        const result = def.schema._zod.run({
          value: payload.value[def.property],
          issues: []
        }, {});
        if (result instanceof Promise) {
          return result.then((result2) => handleCheckPropertyResult(result2, payload, def.property));
        }
        handleCheckPropertyResult(result, payload, def.property);
        return;
      };
    });
    $ZodCheckProperties = /* @__PURE__ */ $constructor("$ZodCheckProperties", (inst, def) => {
      $ZodCheck.init(inst, def);
      hide(inst, Symbol.iterator, function* () {
        yield inst;
      });
      let entries;
      inst._zod.check = (payload) => {
        if (payload.value == null) {
          payload.issues.push({ expected: "object", code: "invalid_type", input: payload.value, inst });
          return;
        }
        entries ?? (entries = Reflect.ownKeys(def.shape).map((key) => [key, def.shape[key]]));
        const input = payload.value;
        let proms;
        for (const [key, schema] of entries) {
          const result = schema._zod.run({ value: input[key], issues: [] }, {});
          if (result instanceof Promise) {
            proms ?? (proms = []);
            proms.push(result.then((result2) => handleCheckPropertyResult(result2, payload, key)));
          } else {
            handleCheckPropertyResult(result, payload, key);
          }
        }
        if (proms)
          return Promise.all(proms).then(() => {
            return;
          });
        return;
      };
    });
    $ZodCheckMimeType = /* @__PURE__ */ $constructor("$ZodCheckMimeType", (inst, def) => {
      $ZodCheck.init(inst, def);
      const mimeSet = new Set(def.mime);
      inst._zod.check = (payload) => {
        if (mimeSet.has(payload.value.type))
          return;
        payload.issues.push({
          code: "invalid_value",
          values: def.mime,
          input: payload.value.type,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckOverwrite = /* @__PURE__ */ $constructor("$ZodCheckOverwrite", (inst, def) => {
      $ZodCheck.init(inst, def);
      inst._zod.check = (payload) => {
        payload.value = def.tx(payload.value);
      };
    });
  });

  // node_modules/zod/v4/core/doc.js
  class Doc {
    constructor(args = [], closed = {}) {
      this.content = [];
      this.indent = 0;
      this.args = args;
      this.closed = closed;
    }
    indented(fn) {
      this.indent += 1;
      try {
        fn(this);
      } finally {
        this.indent -= 1;
      }
    }
    write(arg) {
      if (typeof arg === "function") {
        arg(this, { execution: "sync" });
        arg(this, { execution: "async" });
        return;
      }
      const content = arg;
      const lines = content.split(`
`).filter((x) => x);
      const minIndent = Math.min(...lines.map((x) => x.length - x.trimStart().length));
      const dedented = lines.map((x) => x.slice(minIndent)).map((x) => " ".repeat(this.indent * 2) + x);
      for (const line of dedented) {
        this.content.push(line);
      }
    }
    compile() {
      const F = Function;
      const content = this?.content ?? [``];
      const factory = new F(...Object.keys(this.closed), `return function (${this.args.join(", ")}) {
${content.join(`
`)}
};`);
      return factory(...Object.values(this.closed));
    }
  }

  // node_modules/zod/v4/core/versions.js
  var version;
  var init_versions = __esm(() => {
    version = {
      major: 4,
      minor: 6,
      patch: 7
    };
  });

  // node_modules/zod/v4/core/schemas.js
  async function validateAsync2(inst, value) {
    const ctx = { async: true };
    return toStandardResult(await inst._zod.run({ value, issues: [] }, ctx), ctx);
  }
  function standardProps(inst) {
    return {
      validate: (value) => {
        const ctx = { async: false };
        try {
          const r = inst._zod.run({ value, issues: [] }, ctx);
          if (!(r instanceof Promise))
            return toStandardResult(r, ctx);
        } catch (_) {}
        return validateAsync2(inst, value);
      },
      vendor: "zod",
      version: 1
    };
  }
  function canParseURL(input) {
    try {
      if (typeof URL !== "undefined" && typeof URL.canParse === "function")
        return URL.canParse(input);
      new URL(input);
      return true;
    } catch {
      return false;
    }
  }
  function validateURL(trimmed, def) {
    if (!("normalize" in def) && !("hostname" in def) && !("protocol" in def)) {
      return canParseURL(trimmed) || URL_UNPARSEABLE;
    }
    return parseURLObject(trimmed, def);
  }
  function parseURLObject(trimmed, def) {
    if (!def.normalize && def.protocol?.source === httpProtocol.source && !/^https?:\/\//i.test(trimmed)) {
      return URL_BAD_FORMAT;
    }
    try {
      if (typeof URL !== "undefined") {
        const URLStatic = URL;
        if (typeof URLStatic.parse === "function")
          return URLStatic.parse(trimmed) ?? URL_UNPARSEABLE;
      }
      return new URL(trimmed);
    } catch {
      return URL_UNPARSEABLE;
    }
  }
  function stripTabAndNewline(value) {
    return value.replace(asciiTabOrNewline, "");
  }
  function urlHostnameOk(url, hostname2) {
    hostname2.lastIndex = 0;
    return hostname2.test(url.hostname);
  }
  function urlProtocolOk(url, protocol) {
    protocol.lastIndex = 0;
    return protocol.test(url.protocol.endsWith(":") ? url.protocol.slice(0, -1) : url.protocol);
  }
  function isValidIPv6(value) {
    if (!ipv6Alphabet.test(value))
      return false;
    return canParseURL(`http://[${value}]`);
  }
  function isValidCIDRv6(value) {
    const parts = value.split("/");
    if (parts.length !== 2)
      return false;
    const [address, prefix] = parts;
    if (!prefix)
      return false;
    const prefixNum = Number(prefix);
    if (`${prefixNum}` !== prefix)
      return false;
    if (prefixNum < 0 || prefixNum > 128)
      return false;
    return isValidIPv6(address);
  }
  function isValidBase64(data) {
    if (data === "")
      return true;
    if (/\s/.test(data))
      return false;
    if (data.length % 4 !== 0)
      return false;
    try {
      atob(data);
      return true;
    } catch {
      return false;
    }
  }
  function isValidBase64URL(data) {
    if (!base64urlCharset.test(data))
      return false;
    const base642 = data.replace(/[-_]/g, (c) => c === "-" ? "+" : "/");
    const padded = base642.padEnd(Math.ceil(base642.length / 4) * 4, "=");
    return isValidBase64(padded);
  }
  function isLuhnAlgo(digits) {
    let length = digits.length;
    let bit = 1;
    let sum = 0;
    while (length) {
      const value = digits.charCodeAt(--length) - 48;
      bit ^= 1;
      sum += bit ? [0, 2, 4, 6, 8, 1, 3, 5, 7, 9][value] : value;
    }
    return sum % 10 === 0;
  }
  function isValidCreditCard(input) {
    if (!creditCard.test(input))
      return false;
    return isLuhnAlgo(input.replace(CC_SANITIZE, ""));
  }
  function isIso7064Mod97(iban2) {
    let remainder = 0;
    const len = iban2.length;
    for (let i = 4;i < len; i++) {
      const code = iban2.charCodeAt(i);
      remainder = (code >= 65 ? remainder * 100 + (code - 55) : remainder * 10 + (code - 48)) % 97;
    }
    for (let i = 0;i < 4; i++) {
      const code = iban2.charCodeAt(i);
      remainder = (code >= 65 ? remainder * 100 + (code - 55) : remainder * 10 + (code - 48)) % 97;
    }
    return remainder === 1;
  }
  function isValidIBAN(input) {
    if (!iban.test(input))
      return false;
    return isIso7064Mod97(input);
  }
  function isValidJWT(token, algorithm = null) {
    try {
      const tokensParts = token.split(".");
      if (tokensParts.length !== 3)
        return false;
      const [header] = tokensParts;
      if (!header)
        return false;
      const parsedHeader = JSON.parse(atob(header));
      if ("typ" in parsedHeader && parsedHeader?.typ !== "JWT")
        return false;
      if (!parsedHeader.alg)
        return false;
      if (algorithm && (!("alg" in parsedHeader) || parsedHeader.alg !== algorithm))
        return false;
      return true;
    } catch {
      return false;
    }
  }
  function capSize(inst, size) {
    const caps = sizeCaps(inst._zod.def.checks);
    if (!caps.length)
      return;
    const cap = Math.min(...caps.map((c) => c[0]));
    const parse2 = inst._zod.parse;
    inst._zod.parse = (payload, ctx) => {
      const n = size(payload.value);
      if (n > cap && !ctx?.skipChecks && ctx?.direction !== "backward") {
        for (const [max, ch] of sizeCaps(inst._zod.def.checks)) {
          if (n > max && ch._zod.def.when(payload)) {
            const start = payload.issues.length;
            ch._zod.check(payload);
            payload.issues[start].continue = false;
            attachSchema(payload.issues, start, inst);
            return payload;
          }
        }
      }
      return parse2(payload, ctx);
    };
  }
  function handleArrayResult(result, final, index) {
    if (result.issues.length) {
      final.issues.push(...prefixIssues(index, result.issues));
    }
    final.value[index] = result.value;
  }
  function handlePropertyResult(result, final, key, input, optin, optout) {
    const isPresent = key in input;
    const isOptionalOut = optout === "optional";
    if (!isPresent && isOptionalOut && optin === "optional") {
      return;
    }
    if (result.issues.length) {
      if (optin !== undefined && isOptionalOut && !isPresent) {
        return;
      }
      final.issues.push(...prefixIssues(key, result.issues));
    }
    if (!isPresent && optin === undefined) {
      if (!result.issues.length) {
        final.issues.push({
          code: "invalid_type",
          expected: "nonoptional",
          input: undefined,
          path: [key]
        });
      }
      return;
    }
    if (result.value === undefined) {
      if (isPresent || optin === "defaulted" && !isOptionalOut) {
        final.value[key] = undefined;
      }
    } else {
      final.value[key] = result.value;
    }
  }
  function normalizeDef(def) {
    const keys = Object.keys(def.shape);
    const ownSymbols = Object.getOwnPropertySymbols(def.shape);
    const symbolKeys = ownSymbols.length ? ownSymbols : NO_SYMBOL_KEYS;
    const allKeys = symbolKeys.length ? [...keys, ...symbolKeys] : keys;
    for (const k of allKeys) {
      if (!def.shape?.[k]?._zod?.traits?.has("$ZodType")) {
        throw new Error(`Invalid element at key "${String(k)}": expected a Zod schema`);
      }
    }
    const okeys = optionalKeys(def.shape);
    return {
      ...def,
      allKeys,
      symbolKeys,
      keySet: new Set(keys),
      numKeys: keys.length,
      optionalKeys: new Set(okeys)
    };
  }
  function handleCatchall(proms, input, payload, ctx, def, inst, abortEarly) {
    const unrecognized = [];
    const keySet = def.keySet;
    const _catchall = def.catchall._zod;
    const t = _catchall.def.type;
    const optin = _catchall.optin;
    const optout = _catchall.optout;
    let seen = 0;
    for (const key in input) {
      if (abortEarly && payload.issues.length !== seen) {
        if (aborted(payload, seen))
          break;
        seen = payload.issues.length;
      }
      if (keySet.has(key))
        continue;
      if (key === "__proto__") {
        if (t === "never")
          unrecognized.push(key);
        continue;
      }
      if (t === "never") {
        unrecognized.push(key);
        continue;
      }
      const r = _catchall.run({ value: input[key], issues: [] }, ctx);
      if (r instanceof Promise) {
        proms.push(r.then((r2) => handlePropertyResult(r2, payload, key, input, optin, optout)));
      } else {
        handlePropertyResult(r, payload, key, input, optin, optout);
      }
    }
    if (unrecognized.length) {
      payload.issues.push({
        code: "unrecognized_keys",
        keys: unrecognized,
        input,
        inst,
        continue: true
      });
    }
    if (!proms.length)
      return payload;
    return Promise.all(proms).then(() => {
      return payload;
    });
  }
  function handleUnionResults(results, final, inst, ctx) {
    for (const result of results) {
      if (result.issues.length === 0) {
        final.value = result.value;
        return final;
      }
    }
    const nonaborted = results.filter((r) => !aborted(r));
    if (nonaborted.length === 1) {
      final.value = nonaborted[0].value;
      return nonaborted[0];
    }
    final.issues.push({
      code: "invalid_union",
      input: final.value,
      inst,
      errors: results.map((result) => result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
    });
    return final;
  }
  function handleExclusiveUnionResults(results, final, inst, ctx) {
    const matches = [];
    for (let i = 0;i < results.length; i++) {
      if (results[i].issues.length === 0)
        matches.push(i);
    }
    if (matches.length === 1) {
      final.value = results[matches[0]].value;
      return final;
    }
    if (matches.length === 0) {
      final.issues.push({
        code: "invalid_union",
        input: final.value,
        inst,
        errors: results.map((result) => result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
      });
    } else {
      final.issues.push({
        code: "invalid_union",
        input: final.value,
        inst,
        errors: [],
        inclusive: false,
        matches
      });
    }
    return final;
  }
  function getDiscriminatedOption(union, value) {
    const internals = union._zod;
    let map = internals.bag.optionsMap;
    if (!map) {
      map = discriminatorMap(internals.def);
      internals.bag.optionsMap = map;
    }
    const option = map.get(value);
    if (option === null)
      throw new Error(`Ambiguous discriminator value "${String(value)}"`);
    return option;
  }
  function discriminatorMap(def) {
    const map = new Map;
    for (const option of def.options) {
      const values = option._zod.propValues?.[def.discriminator];
      if (!values || values.size === 0)
        throw new Error(`Invalid discriminated union option at index "${def.options.indexOf(option)}"`);
      for (const value of values) {
        if (map.has(value)) {
          if (value !== undefined)
            throw new Error(`Duplicate discriminator value "${String(value)}"`);
          map.set(value, null);
        } else {
          map.set(value, option);
        }
      }
    }
    return map;
  }
  function mergeValues(a, b) {
    if (a === b) {
      return { valid: true, data: a };
    }
    if (a instanceof Date && b instanceof Date && +a === +b) {
      return { valid: true, data: a };
    }
    if (isPlainObject(a) && isPlainObject(b)) {
      const bKeys = Object.keys(b);
      const sharedKeys = Object.keys(a).filter((key) => bKeys.indexOf(key) !== -1);
      const newObj = { ...a, ...b };
      if (Object.prototype.hasOwnProperty.call(newObj, "__proto__"))
        delete newObj.__proto__;
      for (const key of sharedKeys) {
        if (key === "__proto__")
          continue;
        const sharedValue = mergeValues(a[key], b[key]);
        if (!sharedValue.valid) {
          return {
            valid: false,
            mergeErrorPath: [key, ...sharedValue.mergeErrorPath]
          };
        }
        newObj[key] = sharedValue.data;
      }
      return { valid: true, data: newObj };
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) {
        return { valid: false, mergeErrorPath: [] };
      }
      const newArray = [];
      for (let index = 0;index < a.length; index++) {
        const itemA = a[index];
        const itemB = b[index];
        const sharedValue = mergeValues(itemA, itemB);
        if (!sharedValue.valid) {
          return {
            valid: false,
            mergeErrorPath: [index, ...sharedValue.mergeErrorPath]
          };
        }
        newArray.push(sharedValue.data);
      }
      return { valid: true, data: newArray };
    }
    return { valid: false, mergeErrorPath: [] };
  }
  function handleIntersectionResults(result, left, right) {
    const unrecKeys = new Map;
    let unrecIssue;
    const keyIssues = new Map;
    const collect = (iss, side) => {
      let keys;
      if (iss.code === "unrecognized_keys" && !iss.path?.length) {
        unrecIssue ?? (unrecIssue = iss);
        keys = iss.keys;
      } else if (iss.code === "invalid_key" && iss.origin === "record" && iss.path?.length === 1) {
        const k = String(iss.path[0]);
        if (!keyIssues.has(k))
          keyIssues.set(k, iss);
        keys = [k];
      } else {
        return false;
      }
      for (const k of keys) {
        if (!unrecKeys.has(k))
          unrecKeys.set(k, {});
        unrecKeys.get(k)[side] = true;
      }
      return true;
    };
    for (const iss of left.issues) {
      if (!collect(iss, "l"))
        result.issues.push(iss);
    }
    for (const iss of right.issues) {
      if (!collect(iss, "r"))
        result.issues.push(iss);
    }
    const bothKeys = [...unrecKeys].filter(([, f]) => f.l && f.r).map(([k]) => k);
    if (bothKeys.length) {
      const aggregated = unrecIssue ? bothKeys.filter((k) => unrecIssue.keys.includes(k)) : [];
      if (aggregated.length)
        result.issues.push({ ...unrecIssue, keys: aggregated });
      for (const k of bothKeys) {
        if (!aggregated.includes(k) && keyIssues.has(k))
          result.issues.push(keyIssues.get(k));
      }
    }
    const merged = mergeValues(left.value, right.value);
    if (!merged.valid) {
      if (aborted(result))
        return result;
      throw new Error(`Unmergable intersection. Error path: ` + `${JSON.stringify(merged.mergeErrorPath)}`);
    }
    result.value = merged.data;
    return result;
  }
  function getTupleOptStart(items, key) {
    for (let i = items.length - 1;i >= 0; i--) {
      const omittable = key === "optin" ? items[i]._zod.optin !== undefined : items[i]._zod.optout === "optional";
      if (!omittable)
        return i + 1;
    }
    return 0;
  }
  function handleTupleResult(result, final, index) {
    if (result.issues.length) {
      final.issues.push(...prefixIssues(index, result.issues));
    }
    final.value[index] = result.value;
  }
  function handleTupleResults(itemResults, final, items, input, optoutStart) {
    for (let i = 0;i < items.length; i++) {
      const r = itemResults[i];
      const isPresent = i < input.length;
      if (!isPresent && i >= optoutStart && items[i]._zod.optin === "optional") {
        final.value.length = i;
        break;
      }
      if (r.issues.length) {
        if (!isPresent && i >= optoutStart) {
          final.value.length = i;
          break;
        }
        final.issues.push(...prefixIssues(i, r.issues));
      }
      final.value[i] = r.value;
    }
    for (let i = final.value.length - 1;i >= input.length; i--) {
      if (items[i]._zod.optout === "optional" && final.value[i] === undefined) {
        final.value.length = i;
      } else {
        break;
      }
    }
    return final;
  }
  function handleMapResult(keyResult, valueResult, final, key, input, inst, ctx) {
    if (keyResult.issues.length) {
      if (propertyKeyTypes.has(typeof key)) {
        final.issues.push(...prefixIssues(key, keyResult.issues));
      } else {
        final.issues.push({
          code: "invalid_key",
          origin: "map",
          input,
          inst,
          issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config()))
        });
      }
    }
    if (valueResult.issues.length) {
      if (propertyKeyTypes.has(typeof key)) {
        final.issues.push(...prefixIssues(key, valueResult.issues));
      } else {
        final.issues.push({
          origin: "map",
          code: "invalid_element",
          input,
          inst,
          key,
          issues: valueResult.issues.map((iss) => finalizeIssue(iss, ctx, config()))
        });
      }
    }
    final.value.set(keyResult.value, valueResult.value);
  }
  function handleSetResult(result, final) {
    if (result.issues.length) {
      final.issues.push(...result.issues);
    }
    final.value.add(result.value);
  }
  function handleOptionalResult(payload, result) {
    payload.value = result.issues.length ? undefined : result.value;
    return payload;
  }
  function handleDefaultResult(payload, def) {
    if (payload.value === undefined) {
      payload.value = def.defaultValue;
    }
    return payload;
  }
  function handleNonOptionalResult(payload, inst) {
    if (!payload.issues.length && payload.value === undefined) {
      payload.issues.push({
        code: "invalid_type",
        expected: "nonoptional",
        input: payload.value,
        inst
      });
    }
    return payload;
  }
  function handleCatchResult(payload, result, def, ctx) {
    if (!result.issues.length) {
      payload.value = result.value;
      if (result.memo)
        payload.memo = true;
      return payload;
    }
    payload.value = def.catchValue({
      ...result,
      value: payload.value,
      error: {
        issues: result.issues.map((iss) => finalizeIssue(iss, ctx, config()))
      },
      input: payload.value
    });
    return payload;
  }
  function handlePipeResult(left, next, ctx) {
    if (left.issues.some((iss) => iss.code !== "unrecognized_keys")) {
      left.aborted = true;
      return left;
    }
    return next._zod.run({ value: left.value, issues: left.issues }, ctx);
  }
  function handleCodecAResult(result, def, ctx) {
    if (result.issues.length) {
      result.aborted = true;
      return result;
    }
    const direction = ctx.direction || "forward";
    if (direction === "forward") {
      const transformed = def.transform(result.value, result);
      if (transformed instanceof Promise) {
        return transformed.then((value) => handleCodecTxResult(result, value, def.out, ctx));
      }
      return handleCodecTxResult(result, transformed, def.out, ctx);
    } else {
      const transformed = def.reverseTransform(result.value, result);
      if (transformed instanceof Promise) {
        return transformed.then((value) => handleCodecTxResult(result, value, def.in, ctx));
      }
      return handleCodecTxResult(result, transformed, def.in, ctx);
    }
  }
  function handleCodecTxResult(left, value, nextSchema, ctx) {
    if (left.issues.length) {
      left.aborted = true;
      return left;
    }
    return nextSchema._zod.run({ value, issues: left.issues }, ctx);
  }
  function handleReadonlyResult(payload) {
    if (!payload.memo)
      payload.value = Object.freeze(payload.value);
    return payload;
  }
  function leafPattern(schema) {
    const def = schema._zod.def;
    let pattern = def.pattern;
    let isInt = !!def.format?.includes("int");
    let minimum;
    let maximum;
    for (const ch of def.checks ?? []) {
      const d = ch._zod.def;
      if (d.pattern)
        pattern = d.pattern;
      isInt || (isInt = !!d.format?.includes("int"));
      const lo = d.minimum ?? d.length;
      const hi = d.maximum ?? d.length;
      if (lo !== undefined && (minimum === undefined || lo > minimum))
        minimum = lo;
      if (hi !== undefined && (maximum === undefined || hi < maximum))
        maximum = hi;
    }
    if (pattern)
      return pattern.source;
    if (minimum !== undefined && maximum !== undefined && minimum > maximum)
      return "(?!)";
    if (minimum !== undefined || maximum !== undefined)
      return string({ minimum, maximum }).source;
    const own2 = schema._zod.pattern;
    return (isInt && own2 === number ? integer : own2)?.source;
  }
  function partPattern(schema) {
    const def = schema._zod.def;
    const own2 = schema._zod.pattern?.source;
    const inner = def.innerType ?? schema._zod.innerType;
    if (inner) {
      const before = inner._zod.pattern?.source;
      const after = partPattern(inner);
      if (own2 && before && after && after !== before) {
        return own2.replace(cleanRegex(before), () => cleanRegex(after));
      }
      return own2;
    }
    if (def.options) {
      const sources = def.options.map(partPattern);
      if (sources.every(Boolean))
        return `^(${sources.map((s) => cleanRegex(s)).join("|")})$`;
    }
    return leafPattern(schema);
  }
  function handleRefineResult(result, payload, input, inst) {
    if (!result) {
      const _iss = {
        code: "custom",
        input,
        inst,
        path: [...inst._zod.def.path ?? []],
        continue: !inst._zod.def.abort
      };
      if (inst._zod.def.params)
        _iss.params = inst._zod.def.params;
      payload.issues.push(issue(_iss));
    }
  }
  var $ZodType, toStandardResult = (r, ctx) => r.issues.length ? { issues: r.issues.map((iss) => finalizeIssue(iss, ctx, config())) } : { value: r.value }, $ZodString, $ZodStringFormat, $ZodGUID, $ZodUUID, $ZodEmail, URL_BAD_FORMAT = 1, URL_UNPARSEABLE = 2, asciiTabOrNewline, $ZodURL, $ZodEmoji, $ZodNanoID, $ZodCUID, $ZodCUID2, $ZodULID, $ZodXID, $ZodKSUID, $ZodISODateTime, $ZodISODate, $ZodISOTime, $ZodISODuration, $ZodIPv4, ipv6Alphabet, $ZodIPv6, $ZodMAC, $ZodCIDRv4, $ZodCIDRv6, base64Charset, $ZodBase64, base64urlCharset, $ZodBase64URL, $ZodE164, CC_SANITIZE, $ZodCreditCard, $ZodIBAN, $ZodJWT, $ZodCustomStringFormat, $ZodNumber, $ZodNumberFormat, $ZodBoolean, $ZodBigInt, $ZodBigIntFormat, $ZodSymbol, $ZodUndefined, $ZodNull, $ZodAny, $ZodUnknown, $ZodNever, $ZodVoid, $ZodDate, arraySize = (input) => Array.isArray(input) ? input.length : -1, mapSize = (input) => input instanceof Map ? input.size : -1, setSize = (input) => input instanceof Set ? input.size : -1, $ZodArray, NO_SYMBOL_KEYS, $ZodObject, $ZodObjectJIT, $ZodUnion, $ZodXor, $ZodDiscriminatedUnion, $ZodIntersection, $ZodTuple, $ZodRecord, $ZodMap, $ZodSet, $ZodEnum, $ZodLiteral, $ZodFile, $ZodTransform, $ZodOptional, $ZodExactOptional, $ZodNullable, $ZodDefault, $ZodPrefault, $ZodNonOptional, $ZodSuccess, $ZodCatch, $ZodNaN, $ZodPipe, $ZodCodec, $ZodPreprocess, $ZodReadonly, $ZodTemplateLiteral, $ZodFunction, $ZodPromise, $ZodLazy, $ZodCustom;
  var init_schemas = __esm(() => {
    init_checks();
    init_core();
    init_parse();
    init_regexes();
    init_util();
    init_versions();
    init_util();
    $ZodType = /* @__PURE__ */ $constructor("$ZodType", (inst, def) => {
      var _a2;
      inst ?? (inst = {});
      inst._zod.def = def;
      inst._zod.bag = inst._zod.bag || {};
      inst._zod.version = version;
      const defChecks = inst._zod.def.checks;
      const checks = inst._zod.traits.has("$ZodCheck") ? [inst, ...defChecks ?? []] : defChecks?.length ? [...defChecks] : [];
      for (const ch of checks) {
        for (const fn of ch._zod.onattach) {
          fn(inst);
        }
      }
      if (checks.length === 0) {
        (_a2 = inst._zod).deferred ?? (_a2.deferred = []);
        inst._zod.deferred?.push(() => {
          inst._zod.run = inst._zod.parse;
        });
      } else {
        const runChecks = (payload, checks2, ctx) => {
          if (payload.memo)
            return payload;
          let isAborted = aborted(payload);
          let asyncResult;
          for (const ch of checks2) {
            if (ch._zod.def.when) {
              if (explicitlyAborted(payload))
                continue;
              const shouldRun = ch._zod.def.when(payload);
              if (!shouldRun)
                continue;
            } else if (isAborted) {
              continue;
            }
            const currLen = payload.issues.length;
            const _ = ch._zod.check(payload);
            if (_ instanceof Promise && ctx?.async === false) {
              throw new $ZodAsyncError;
            }
            if (asyncResult || _ instanceof Promise) {
              asyncResult = (asyncResult ?? Promise.resolve()).then(async () => {
                await _;
                const nextLen = payload.issues.length;
                if (nextLen === currLen)
                  return;
                attachSchema(payload.issues, currLen, inst);
                if (!isAborted)
                  isAborted = aborted(payload, currLen);
              });
            } else {
              const nextLen = payload.issues.length;
              if (nextLen === currLen)
                continue;
              attachSchema(payload.issues, currLen, inst);
              if (!isAborted)
                isAborted = aborted(payload, currLen);
            }
          }
          if (asyncResult) {
            return asyncResult.then(() => {
              return payload;
            });
          }
          return payload;
        };
        const handleCanaryResult = (canary, payload, ctx) => {
          if (aborted(canary)) {
            canary.aborted = true;
            return canary;
          }
          const checkResult = runChecks(payload, checks, ctx);
          if (checkResult instanceof Promise) {
            if (ctx.async === false)
              throw new $ZodAsyncError;
            return checkResult.then((checkResult2) => inst._zod.parse(checkResult2, ctx));
          }
          return inst._zod.parse(checkResult, ctx);
        };
        inst._zod.run = (payload, ctx) => {
          if (ctx.skipChecks) {
            return inst._zod.parse(payload, ctx);
          }
          if (ctx.direction === "backward") {
            const canary = inst._zod.parse({ value: payload.value, issues: [] }, { ...ctx, skipChecks: true });
            if (canary instanceof Promise) {
              return canary.then((canary2) => {
                return handleCanaryResult(canary2, payload, ctx);
              });
            }
            return handleCanaryResult(canary, payload, ctx);
          }
          const result = inst._zod.parse(payload, ctx);
          if (result instanceof Promise) {
            if (ctx.async === false)
              throw new $ZodAsyncError;
            return result.then((result2) => runChecks(result2, checks, ctx));
          }
          return runChecks(result, checks, ctx);
        };
      }
    }, {
      get "~standard"() {
        return hide(this, "~standard", standardProps(this));
      },
      set "~standard"(value) {
        own(this, "~standard", value);
      }
    });
    $ZodString = /* @__PURE__ */ $constructor("$ZodString", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.pattern = def.pattern ?? anyString;
      inst._zod.parse = (payload, _) => {
        if (def.coerce)
          try {
            payload.value = String(payload.value);
          } catch (_2) {}
        if (typeof payload.value === "string")
          return payload;
        payload.issues.push({
          expected: "string",
          code: "invalid_type",
          input: payload.value,
          inst
        });
        return payload;
      };
    });
    $ZodStringFormat = /* @__PURE__ */ $constructor("$ZodStringFormat", (inst, def) => {
      $ZodCheckStringFormat.init(inst, def);
      $ZodString.init(inst, def);
    });
    $ZodGUID = /* @__PURE__ */ $constructor("$ZodGUID", (inst, def) => {
      def.pattern ?? (def.pattern = guid);
      $ZodStringFormat.init(inst, def);
    });
    $ZodUUID = /* @__PURE__ */ $constructor("$ZodUUID", (inst, def) => {
      if (def.version) {
        const versionMap = {
          v1: 1,
          v2: 2,
          v3: 3,
          v4: 4,
          v5: 5,
          v6: 6,
          v7: 7,
          v8: 8
        };
        const v = versionMap[def.version];
        if (v === undefined)
          throw new Error(`Invalid UUID version: "${def.version}"`);
        def.pattern ?? (def.pattern = uuid(v));
      } else
        def.pattern ?? (def.pattern = uuid());
      $ZodStringFormat.init(inst, def);
    });
    $ZodEmail = /* @__PURE__ */ $constructor("$ZodEmail", (inst, def) => {
      def.pattern ?? (def.pattern = email);
      $ZodStringFormat.init(inst, def);
    });
    asciiTabOrNewline = /[\t\n\r]/g;
    $ZodURL = /* @__PURE__ */ $constructor("$ZodURL", (inst, def) => {
      $ZodStringFormat.init(inst, def);
      inst._zod.check = (payload) => {
        try {
          const trimmed = payload.value.trim();
          const url = validateURL(trimmed, def);
          if (url === URL_BAD_FORMAT) {
            payload.issues.push({
              code: "invalid_format",
              format: "url",
              note: "Invalid URL format",
              input: payload.value,
              inst,
              continue: !def.abort
            });
            return;
          }
          if (url === URL_UNPARSEABLE) {
            payload.issues.push({
              code: "invalid_format",
              format: "url",
              input: payload.value,
              inst,
              continue: !def.abort
            });
            return;
          }
          if (url === true) {
            payload.value = stripTabAndNewline(trimmed);
            return;
          }
          if (def.hostname && !urlHostnameOk(url, def.hostname)) {
            payload.issues.push({
              code: "invalid_format",
              format: "url",
              note: "Invalid hostname",
              pattern: def.hostname.source,
              input: payload.value,
              inst,
              continue: !def.abort
            });
          }
          if (def.protocol && !urlProtocolOk(url, def.protocol)) {
            payload.issues.push({
              code: "invalid_format",
              format: "url",
              note: "Invalid protocol",
              pattern: def.protocol.source,
              input: payload.value,
              inst,
              continue: !def.abort
            });
          }
          payload.value = def.normalize ? url.href : stripTabAndNewline(trimmed);
          return;
        } catch (_) {
          payload.issues.push({
            code: "invalid_format",
            format: "url",
            input: payload.value,
            inst,
            continue: !def.abort
          });
        }
      };
    });
    $ZodEmoji = /* @__PURE__ */ $constructor("$ZodEmoji", (inst, def) => {
      def.pattern ?? (def.pattern = emoji());
      $ZodStringFormat.init(inst, def);
    });
    $ZodNanoID = /* @__PURE__ */ $constructor("$ZodNanoID", (inst, def) => {
      if (def.length !== undefined && (!Number.isInteger(def.length) || def.length < 1))
        throw new Error(`Invalid nanoid length: ${def.length}`);
      def.pattern ?? (def.pattern = def.length === undefined ? nanoid : nanoidOfLength(def.length));
      $ZodStringFormat.init(inst, def);
    });
    $ZodCUID = /* @__PURE__ */ $constructor("$ZodCUID", (inst, def) => {
      def.pattern ?? (def.pattern = cuid);
      $ZodStringFormat.init(inst, def);
    });
    $ZodCUID2 = /* @__PURE__ */ $constructor("$ZodCUID2", (inst, def) => {
      def.pattern ?? (def.pattern = cuid2);
      $ZodStringFormat.init(inst, def);
    });
    $ZodULID = /* @__PURE__ */ $constructor("$ZodULID", (inst, def) => {
      def.pattern ?? (def.pattern = ulid);
      $ZodStringFormat.init(inst, def);
    });
    $ZodXID = /* @__PURE__ */ $constructor("$ZodXID", (inst, def) => {
      def.pattern ?? (def.pattern = xid);
      $ZodStringFormat.init(inst, def);
    });
    $ZodKSUID = /* @__PURE__ */ $constructor("$ZodKSUID", (inst, def) => {
      def.pattern ?? (def.pattern = ksuid);
      $ZodStringFormat.init(inst, def);
    });
    $ZodISODateTime = /* @__PURE__ */ $constructor("$ZodISODateTime", (inst, def) => {
      def.pattern ?? (def.pattern = datetime(def));
      $ZodStringFormat.init(inst, def);
    });
    $ZodISODate = /* @__PURE__ */ $constructor("$ZodISODate", (inst, def) => {
      def.pattern ?? (def.pattern = date);
      $ZodStringFormat.init(inst, def);
    });
    $ZodISOTime = /* @__PURE__ */ $constructor("$ZodISOTime", (inst, def) => {
      def.pattern ?? (def.pattern = time(def));
      $ZodStringFormat.init(inst, def);
    });
    $ZodISODuration = /* @__PURE__ */ $constructor("$ZodISODuration", (inst, def) => {
      def.pattern ?? (def.pattern = duration);
      $ZodStringFormat.init(inst, def);
    });
    $ZodIPv4 = /* @__PURE__ */ $constructor("$ZodIPv4", (inst, def) => {
      def.pattern ?? (def.pattern = ipv4);
      $ZodStringFormat.init(inst, def);
    });
    ipv6Alphabet = /^[0-9a-fA-F:.]+$/;
    $ZodIPv6 = /* @__PURE__ */ $constructor("$ZodIPv6", (inst, def) => {
      def.pattern ?? (def.pattern = ipv6);
      $ZodStringFormat.init(inst, def);
      inst._zod.check = (payload) => {
        if (!isValidIPv6(payload.value)) {
          payload.issues.push({
            code: "invalid_format",
            format: "ipv6",
            input: payload.value,
            inst,
            continue: !def.abort
          });
        }
      };
    });
    $ZodMAC = /* @__PURE__ */ $constructor("$ZodMAC", (inst, def) => {
      def.pattern ?? (def.pattern = mac(def.delimiter));
      $ZodStringFormat.init(inst, def);
    });
    $ZodCIDRv4 = /* @__PURE__ */ $constructor("$ZodCIDRv4", (inst, def) => {
      def.pattern ?? (def.pattern = cidrv4);
      $ZodStringFormat.init(inst, def);
    });
    $ZodCIDRv6 = /* @__PURE__ */ $constructor("$ZodCIDRv6", (inst, def) => {
      def.pattern ?? (def.pattern = cidrv6);
      $ZodStringFormat.init(inst, def);
      inst._zod.check = (payload) => {
        if (!isValidCIDRv6(payload.value)) {
          payload.issues.push({
            code: "invalid_format",
            format: "cidrv6",
            input: payload.value,
            inst,
            continue: !def.abort
          });
        }
      };
    });
    base64Charset = /^[0-9a-zA-Z+/]*={0,2}$/;
    $ZodBase64 = /* @__PURE__ */ $constructor("$ZodBase64", (inst, def) => {
      def.pattern ?? (def.pattern = base64Charset);
      $ZodStringFormat.init(inst, def);
      inst._zod.check = (payload) => {
        if (isValidBase64(payload.value))
          return;
        payload.issues.push({
          code: "invalid_format",
          format: "base64",
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    base64urlCharset = /^[A-Za-z0-9_-]*$/;
    $ZodBase64URL = /* @__PURE__ */ $constructor("$ZodBase64URL", (inst, def) => {
      def.pattern ?? (def.pattern = base64urlCharset);
      $ZodStringFormat.init(inst, def);
      inst._zod.check = (payload) => {
        if (isValidBase64URL(payload.value))
          return;
        payload.issues.push({
          code: "invalid_format",
          format: "base64url",
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodE164 = /* @__PURE__ */ $constructor("$ZodE164", (inst, def) => {
      def.pattern ?? (def.pattern = e164);
      $ZodStringFormat.init(inst, def);
    });
    CC_SANITIZE = /[- ]/g;
    $ZodCreditCard = /* @__PURE__ */ $constructor("$ZodCreditCard", (inst, def) => {
      def.pattern ?? (def.pattern = creditCard);
      $ZodStringFormat.init(inst, def);
      inst._zod.check = (payload) => {
        if (isValidCreditCard(payload.value))
          return;
        payload.issues.push({
          code: "invalid_format",
          format: "credit_card",
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodIBAN = /* @__PURE__ */ $constructor("$ZodIBAN", (inst, def) => {
      def.pattern ?? (def.pattern = iban);
      $ZodStringFormat.init(inst, def);
      inst._zod.check = (payload) => {
        if (isValidIBAN(payload.value))
          return;
        payload.issues.push({
          code: "invalid_format",
          format: "iban",
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodJWT = /* @__PURE__ */ $constructor("$ZodJWT", (inst, def) => {
      $ZodStringFormat.init(inst, def);
      inst._zod.check = (payload) => {
        if (isValidJWT(payload.value, def.alg))
          return;
        payload.issues.push({
          code: "invalid_format",
          format: "jwt",
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCustomStringFormat = /* @__PURE__ */ $constructor("$ZodCustomStringFormat", (inst, def) => {
      $ZodStringFormat.init(inst, def);
      inst._zod.check = (payload) => {
        if (def.fn(payload.value))
          return;
        payload.issues.push({
          code: "invalid_format",
          format: def.format,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodNumber = /* @__PURE__ */ $constructor("$ZodNumber", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.pattern = number;
      inst._zod.parse = (payload, _ctx) => {
        if (def.coerce)
          try {
            payload.value = Number(payload.value);
          } catch (_) {}
        const input = payload.value;
        if (typeof input === "number" && !Number.isNaN(input) && Number.isFinite(input)) {
          return payload;
        }
        const received = typeof input === "number" ? Number.isNaN(input) ? "NaN" : !Number.isFinite(input) ? String(input) : undefined : undefined;
        payload.issues.push({
          expected: "number",
          code: "invalid_type",
          input,
          inst,
          ...received ? { received } : {}
        });
        return payload;
      };
    });
    $ZodNumberFormat = /* @__PURE__ */ $constructor("$ZodNumberFormat", (inst, def) => {
      $ZodCheckNumberFormat.init(inst, def);
      $ZodNumber.init(inst, def);
    });
    $ZodBoolean = /* @__PURE__ */ $constructor("$ZodBoolean", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.pattern = boolean;
      inst._zod.parse = (payload, _ctx) => {
        if (def.coerce)
          try {
            payload.value = Boolean(payload.value);
          } catch (_) {}
        const input = payload.value;
        if (typeof input === "boolean")
          return payload;
        payload.issues.push({
          expected: "boolean",
          code: "invalid_type",
          input,
          inst
        });
        return payload;
      };
    });
    $ZodBigInt = /* @__PURE__ */ $constructor("$ZodBigInt", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.pattern = bigint;
      inst._zod.parse = (payload, _ctx) => {
        if (def.coerce)
          try {
            payload.value = BigInt(payload.value);
          } catch (_) {}
        if (typeof payload.value === "bigint")
          return payload;
        payload.issues.push({
          expected: "bigint",
          code: "invalid_type",
          input: payload.value,
          inst
        });
        return payload;
      };
    });
    $ZodBigIntFormat = /* @__PURE__ */ $constructor("$ZodBigIntFormat", (inst, def) => {
      $ZodCheckBigIntFormat.init(inst, def);
      $ZodBigInt.init(inst, def);
    });
    $ZodSymbol = /* @__PURE__ */ $constructor("$ZodSymbol", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.parse = (payload, _ctx) => {
        const input = payload.value;
        if (typeof input === "symbol")
          return payload;
        payload.issues.push({
          expected: "symbol",
          code: "invalid_type",
          input,
          inst
        });
        return payload;
      };
    });
    $ZodUndefined = /* @__PURE__ */ $constructor("$ZodUndefined", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.pattern = _undefined;
      inst._zod.values = new Set([undefined]);
      inst._zod.parse = (payload, _ctx) => {
        const input = payload.value;
        if (typeof input === "undefined")
          return payload;
        payload.issues.push({
          expected: "undefined",
          code: "invalid_type",
          input,
          inst
        });
        return payload;
      };
    });
    $ZodNull = /* @__PURE__ */ $constructor("$ZodNull", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.pattern = _null;
      inst._zod.values = new Set([null]);
      inst._zod.parse = (payload, _ctx) => {
        const input = payload.value;
        if (input === null)
          return payload;
        payload.issues.push({
          expected: "null",
          code: "invalid_type",
          input,
          inst
        });
        return payload;
      };
    });
    $ZodAny = /* @__PURE__ */ $constructor("$ZodAny", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.parse = (payload) => payload;
    });
    $ZodUnknown = /* @__PURE__ */ $constructor("$ZodUnknown", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.parse = (payload) => payload;
    });
    $ZodNever = /* @__PURE__ */ $constructor("$ZodNever", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.parse = (payload, _ctx) => {
        payload.issues.push({
          expected: "never",
          code: "invalid_type",
          input: payload.value,
          inst
        });
        return payload;
      };
    });
    $ZodVoid = /* @__PURE__ */ $constructor("$ZodVoid", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.parse = (payload, _ctx) => {
        const input = payload.value;
        if (typeof input === "undefined")
          return payload;
        payload.issues.push({
          expected: "void",
          code: "invalid_type",
          input,
          inst
        });
        return payload;
      };
    });
    $ZodDate = /* @__PURE__ */ $constructor("$ZodDate", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.parse = (payload, _ctx) => {
        if (def.coerce) {
          try {
            payload.value = new Date(payload.value);
          } catch (_err) {}
        }
        const input = payload.value;
        const isDate = input instanceof Date;
        const isValidDate = isDate && !Number.isNaN(input.getTime());
        if (isValidDate)
          return payload;
        payload.issues.push({
          expected: "date",
          code: "invalid_type",
          input,
          ...isDate ? { received: "Invalid Date" } : {},
          inst
        });
        return payload;
      };
    });
    $ZodArray = /* @__PURE__ */ $constructor("$ZodArray", (inst, def) => {
      $ZodType.init(inst, def);
      const memo = globalConfig.memoizer;
      memo?.attach(inst);
      inst._zod.parse = (payload, ctx) => {
        const input = payload.value;
        if (!Array.isArray(input)) {
          payload.issues.push({
            expected: "array",
            code: "invalid_type",
            input,
            inst
          });
          return payload;
        }
        payload.value = memo ? memo.alloc(inst, payload, Array(input.length), ctx) : Array(input.length);
        const proms = [];
        const abortEarly = ctx?.abortEarly;
        for (let i = 0;i < input.length; i++) {
          const item = input[i];
          const result = def.element._zod.run({
            value: item,
            issues: []
          }, ctx);
          if (result instanceof Promise) {
            proms.push(result.then((result2) => handleArrayResult(result2, payload, i)));
          } else {
            handleArrayResult(result, payload, i);
            if (abortEarly && result.issues.length !== 0 && aborted(result))
              break;
          }
        }
        if (proms.length) {
          return Promise.all(proms).then(() => payload);
        }
        return payload;
      };
      capSize(inst, arraySize);
    });
    NO_SYMBOL_KEYS = [];
    $ZodObject = /* @__PURE__ */ $constructor("$ZodObject", (inst, def) => {
      $ZodType.init(inst, def);
      const desc = Object.getOwnPropertyDescriptor(def, "shape");
      const sh = desc?.get ? desc.get.raw : def.shape ?? {};
      if (sh) {
        const get = () => {
          const newSh = { ...sh };
          Object.defineProperty(def, "shape", { value: newSh });
          get.raw = newSh;
          return newSh;
        };
        get.raw = sh;
        Object.defineProperty(def, "shape", { get });
      }
      const _normalized = cached(() => normalizeDef(def));
      defineLazyInternal(inst, "propValues", (zod) => {
        const shape = zod.def.shape;
        const propValues = {};
        for (const key in shape) {
          const field = shape[key]._zod;
          if (field.values) {
            if (!Object.prototype.hasOwnProperty.call(propValues, key)) {
              assignProp(propValues, key, new Set);
            }
            for (const v of field.values)
              propValues[key].add(v);
            if (field.optin !== undefined)
              propValues[key].add(undefined);
          }
        }
        return propValues;
      });
      const isObject2 = isObject;
      const catchall = def.catchall;
      let value;
      const memo = globalConfig.memoizer;
      memo?.attach(inst);
      inst._zod.parse = (payload, ctx) => {
        value ?? (value = _normalized.value);
        const input = payload.value;
        if (!isObject2(input)) {
          payload.issues.push({
            expected: "object",
            code: "invalid_type",
            input,
            inst
          });
          return payload;
        }
        payload.value = memo ? memo.alloc(inst, payload, {}, ctx) : {};
        const proms = [];
        const shape = value.shape;
        const abortEarly = ctx?.abortEarly;
        let seen = payload.issues.length;
        for (const key of value.allKeys) {
          if (abortEarly && payload.issues.length !== seen) {
            if (aborted(payload, seen))
              break;
            seen = payload.issues.length;
          }
          if (key === "__proto__")
            continue;
          const el = shape[key];
          const optin = el._zod.optin;
          const optout = el._zod.optout;
          const r = el._zod.run({ value: input[key], issues: [] }, ctx);
          if (r instanceof Promise) {
            proms.push(r.then((r2) => handlePropertyResult(r2, payload, key, input, optin, optout)));
          } else {
            handlePropertyResult(r, payload, key, input, optin, optout);
          }
        }
        if (!catchall) {
          return proms.length ? Promise.all(proms).then(() => payload) : payload;
        }
        return handleCatchall(proms, input, payload, ctx, _normalized.value, inst, abortEarly === true);
      };
    });
    $ZodObjectJIT = /* @__PURE__ */ $constructor("$ZodObjectJIT", (inst, def) => {
      $ZodObject.init(inst, def);
      const superParse = inst._zod.parse;
      const _normalized = cached(() => normalizeDef(def));
      const memo = globalConfig.memoizer;
      const generateFastpass = (shape) => {
        const normalized = _normalized.value;
        const syms = normalized.symbolKeys;
        const doc = new Doc(["payload", "ctx"], { shape, inst, memo, syms });
        const parseStr = (k) => `shape[${k}]._zod.run({ value: input[${k}], issues: [] }, ctx)`;
        const prefixStr = (id, k) => `
          let ${id}_ab = false;
          for (let i = 0; i < ${id}.issues.length; i++) {
            const iss = ${id}.issues[i];
            iss.path = iss.path ? [${k}, ...iss.path] : [${k}];
            payload.issues.push(iss);
            if (iss.continue !== true) ${id}_ab = true;
          }
          if (${id}_ab && ctx && ctx.abortEarly) {
            payload.value = newResult;
            return payload;
          }`;
        doc.write(`const input = payload.value;`);
        const ids = Object.create(null);
        let counter = 0;
        for (const key of normalized.allKeys) {
          ids[key] = `key_${counter++}`;
        }
        doc.write(memo ? `const newResult = memo.alloc(inst, payload, {}, ctx);` : `const newResult = {};`);
        for (const key of normalized.allKeys) {
          if (key === "__proto__")
            continue;
          const id = ids[key];
          const k = typeof key === "symbol" ? `syms[${syms.indexOf(key)}]` : esc(key);
          const isPresent = `${k} in input`;
          const schema = shape[key];
          const optin = schema?._zod?.optin;
          const isOptionalIn = optin !== undefined;
          const isOptionalOut = schema?._zod?.optout === "optional";
          doc.write(`const ${id} = ${parseStr(k)};`);
          if (isOptionalIn && isOptionalOut) {
            const assign = optin === "optional" ? `${id}_present` : `${id}.value !== undefined || ${id}_present`;
            doc.write(`
        const ${id}_present = ${isPresent};
        if (!${id}.issues.length || ${id}_present) {
          if (${id}.issues.length) {${prefixStr(id, k)}
          }

          if (${assign}) {
            newResult[${k}] = ${id}.value;
          }
        }

      `);
          } else if (!isOptionalIn) {
            doc.write(`
        const ${id}_present = ${isPresent};
        if (${id}.issues.length) {${prefixStr(id, k)}
        }
        if (!${id}_present && !${id}.issues.length) {
          payload.issues.push({
            code: "invalid_type",
            expected: "nonoptional",
            input: undefined,
            path: [${k}]
          });
          if (ctx && ctx.abortEarly) {
            payload.value = newResult;
            return payload;
          }
        }

        if (${id}_present) {
          newResult[${k}] = ${id}.value;
        }

      `);
          } else {
            doc.write(`
        if (${id}.issues.length) {${prefixStr(id, k)}
        }
      `);
            if (optin === "defaulted") {
              doc.write(`newResult[${k}] = ${id}.value;`);
            } else {
              doc.write(`
        if (${id}.value !== undefined || ${isPresent}) {
          newResult[${k}] = ${id}.value;
        }
      `);
            }
          }
        }
        doc.write(`payload.value = newResult;`);
        doc.write(`return payload;`);
        return doc.compile();
      };
      let fastpass;
      const isObject2 = isObject;
      const jit = !globalConfig.jitless;
      const allowsEval2 = allowsEval;
      const fastEnabled = jit && allowsEval2.value;
      const catchall = def.catchall;
      let value;
      inst._zod.parse = (payload, ctx) => {
        value ?? (value = _normalized.value);
        const input = payload.value;
        if (!isObject2(input)) {
          payload.issues.push({
            expected: "object",
            code: "invalid_type",
            input,
            inst
          });
          return payload;
        }
        if (jit && fastEnabled && ctx?.async === false && ctx.jitless !== true) {
          if (!fastpass)
            fastpass = generateFastpass(def.shape);
          payload = fastpass(payload, ctx);
          if (!catchall)
            return payload;
          return handleCatchall([], input, payload, ctx, value, inst, ctx?.abortEarly === true);
        }
        return superParse(payload, ctx);
      };
    });
    $ZodUnion = /* @__PURE__ */ $constructor("$ZodUnion", (inst, def) => {
      $ZodType.init(inst, def);
      defineLazyInternal(inst, "optin", (zod) => zod.def.options.some((o) => o._zod.optin === "defaulted") ? "defaulted" : zod.def.options.some((o) => o._zod.optin !== undefined) ? "optional" : undefined);
      defineLazyInternal(inst, "optout", (zod) => zod.def.options.some((o) => o._zod.optout === "optional") ? "optional" : undefined);
      defineLazyInternal(inst, "values", (zod) => {
        if (zod.def.options.every((o) => o._zod.values)) {
          return new Set(zod.def.options.flatMap((option) => Array.from(option._zod.values)));
        }
        return;
      });
      defineLazyInternal(inst, "pattern", (zod) => {
        if (zod.def.options.every((o) => o._zod.pattern)) {
          const patterns = zod.def.options.map((o) => o._zod.pattern);
          return new RegExp(`^(${patterns.map((p) => cleanRegex(p.source)).join("|")})$`);
        }
        return;
      });
      const first = def.options.length === 1 ? def.options[0]._zod.run : null;
      inst._zod.parse = (payload, ctx) => {
        if (first) {
          return first(payload, ctx);
        }
        let async = false;
        const results = [];
        for (const option of def.options) {
          const result = option._zod.run({
            value: payload.value,
            issues: []
          }, ctx);
          if (result instanceof Promise) {
            results.push(result);
            async = true;
          } else {
            if (result.issues.length === 0)
              return result;
            results.push(result);
          }
        }
        if (!async)
          return handleUnionResults(results, payload, inst, ctx);
        return Promise.all(results).then((results2) => {
          return handleUnionResults(results2, payload, inst, ctx);
        });
      };
    });
    $ZodXor = /* @__PURE__ */ $constructor("$ZodXor", (inst, def) => {
      $ZodUnion.init(inst, def);
      def.inclusive = false;
      const first = def.options.length === 1 ? def.options[0]._zod.run : null;
      inst._zod.parse = (payload, ctx) => {
        if (first) {
          return first(payload, ctx);
        }
        let async = false;
        const results = [];
        for (const option of def.options) {
          const result = option._zod.run({
            value: payload.value,
            issues: []
          }, ctx);
          if (result instanceof Promise) {
            results.push(result);
            async = true;
          } else {
            results.push(result);
          }
        }
        if (!async)
          return handleExclusiveUnionResults(results, payload, inst, ctx);
        return Promise.all(results).then((results2) => {
          return handleExclusiveUnionResults(results2, payload, inst, ctx);
        });
      };
    });
    $ZodDiscriminatedUnion = /* @__PURE__ */ $constructor("$ZodDiscriminatedUnion", (inst, def) => {
      def.inclusive = false;
      $ZodUnion.init(inst, def);
      const _super = inst._zod.parse;
      defineLazyInternal(inst, "propValues", (zod) => {
        const propValues = {};
        let undefinedCount = 0;
        for (const option of zod.def.options) {
          const pv = option._zod.propValues;
          if (!pv || Object.keys(pv).length === 0)
            throw new Error(`Invalid discriminated union option at index "${zod.def.options.indexOf(option)}"`);
          if (pv[zod.def.discriminator]?.has(undefined))
            undefinedCount++;
          for (const [k, v] of Object.entries(pv)) {
            if (!Object.prototype.hasOwnProperty.call(propValues, k)) {
              assignProp(propValues, k, new Set);
            }
            for (const val of v) {
              propValues[k].add(val);
            }
          }
        }
        if (!zod.def.unionFallback && undefinedCount > 1)
          propValues[zod.def.discriminator]?.delete(undefined);
        return propValues;
      });
      def.options.forEach((option, i) => {
        const propShape = rawShape(option._zod.def);
        if (propShape && !Object.prototype.hasOwnProperty.call(propShape, def.discriminator)) {
          throw new Error(`Invalid discriminated union option at index "${i}"`);
        }
      });
      const disc = cached(() => discriminatorMap(def));
      inst._zod.parse = (payload, ctx) => {
        const input = payload.value;
        if (!isObject(input)) {
          payload.issues.push({
            code: "invalid_type",
            expected: "object",
            input,
            inst
          });
          return payload;
        }
        const value = input?.[def.discriminator];
        const opt = disc.value.get(value);
        if (opt && (value !== undefined || ctx.direction !== "backward")) {
          return opt._zod.run(payload, ctx);
        }
        if (def.unionFallback || ctx.direction === "backward") {
          return _super(payload, ctx);
        }
        payload.issues.push({
          code: "invalid_union",
          errors: [],
          note: "No matching discriminator",
          discriminator: def.discriminator,
          options: Array.from(disc.value.keys()).filter((value2) => disc.value.get(value2) !== null),
          input,
          path: [def.discriminator],
          inst
        });
        return payload;
      };
    });
    $ZodIntersection = /* @__PURE__ */ $constructor("$ZodIntersection", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.parse = (payload, ctx) => {
        const input = payload.value;
        const left = def.left._zod.run({ value: input, issues: [] }, ctx);
        const right = def.right._zod.run({ value: input, issues: [] }, ctx);
        const async = left instanceof Promise || right instanceof Promise;
        if (async) {
          return Promise.all([left, right]).then(([left2, right2]) => {
            return handleIntersectionResults(payload, left2, right2);
          });
        }
        return handleIntersectionResults(payload, left, right);
      };
    });
    $ZodTuple = /* @__PURE__ */ $constructor("$ZodTuple", (inst, def) => {
      $ZodType.init(inst, def);
      const items = def.items;
      const memo = globalConfig.memoizer;
      memo?.attach(inst);
      inst._zod.parse = (payload, ctx) => {
        const input = payload.value;
        if (!Array.isArray(input)) {
          payload.issues.push({
            input,
            inst,
            expected: "tuple",
            code: "invalid_type"
          });
          return payload;
        }
        payload.value = memo ? memo.alloc(inst, payload, [], ctx) : [];
        const proms = [];
        const optinStart = getTupleOptStart(items, "optin");
        const optoutStart = getTupleOptStart(items, "optout");
        if (!def.rest) {
          if (input.length < optinStart) {
            payload.issues.push({
              code: "too_small",
              minimum: optinStart,
              inclusive: true,
              input,
              inst,
              origin: "array"
            });
            return payload;
          }
          if (input.length > items.length) {
            payload.issues.push({
              code: "too_big",
              maximum: items.length,
              inclusive: true,
              input,
              inst,
              origin: "array"
            });
          }
        }
        const itemResults = new Array(items.length);
        const abortEarly = def.rest ? ctx?.abortEarly : undefined;
        let itemAborted = false;
        for (let i = 0;i < items.length; i++) {
          const r = items[i]._zod.run({ value: input[i], issues: [] }, ctx);
          if (r instanceof Promise) {
            proms.push(r.then((rr) => {
              itemResults[i] = rr;
            }));
          } else {
            itemResults[i] = r;
            if (abortEarly && !itemAborted && r.issues.length)
              itemAborted = aborted(r);
          }
        }
        if (def.rest && !itemAborted) {
          let i = items.length - 1;
          const rest = input.slice(items.length);
          let seen = payload.issues.length;
          for (const el of rest) {
            if (abortEarly && payload.issues.length !== seen) {
              if (aborted(payload, seen))
                break;
              seen = payload.issues.length;
            }
            i++;
            const result = def.rest._zod.run({ value: el, issues: [] }, ctx);
            if (result instanceof Promise) {
              proms.push(result.then((r) => handleTupleResult(r, payload, i)));
            } else {
              handleTupleResult(result, payload, i);
            }
          }
        }
        if (proms.length) {
          return Promise.all(proms).then(() => handleTupleResults(itemResults, payload, items, input, optoutStart));
        }
        return handleTupleResults(itemResults, payload, items, input, optoutStart);
      };
    });
    $ZodRecord = /* @__PURE__ */ $constructor("$ZodRecord", (inst, def) => {
      $ZodType.init(inst, def);
      const memo = globalConfig.memoizer;
      memo?.attach(inst);
      inst._zod.parse = (payload, ctx) => {
        const input = payload.value;
        if (!isPlainObject(input)) {
          payload.issues.push({
            expected: "record",
            code: "invalid_type",
            input,
            inst
          });
          return payload;
        }
        const proms = [];
        const values = def.keyType._zod.values;
        if (values && !def.partial) {
          payload.value = memo ? memo.alloc(inst, payload, {}, ctx) : {};
          const recordKeys = new Set;
          for (const key of values) {
            if (typeof key === "string" || typeof key === "number" || typeof key === "symbol") {
              recordKeys.add(typeof key === "number" ? key.toString() : key);
              if (key === "__proto__")
                continue;
              const keyResult = def.keyType._zod.run({ value: key, issues: [] }, ctx);
              if (keyResult instanceof Promise) {
                throw new Error("Async schemas not supported in object keys currently");
              }
              if (keyResult.issues.length) {
                payload.issues.push({
                  code: "invalid_key",
                  origin: "record",
                  issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config())),
                  input: key,
                  path: [key],
                  inst
                });
                continue;
              }
              const outKey = keyResult.value;
              if (outKey === "__proto__")
                continue;
              const result = def.valueType._zod.run({ value: input[key], issues: [] }, ctx);
              if (result instanceof Promise) {
                proms.push(result.then((result2) => {
                  if (result2.issues.length) {
                    payload.issues.push(...prefixIssues(key, result2.issues));
                  }
                  payload.value[outKey] = result2.value;
                }));
              } else {
                if (result.issues.length) {
                  payload.issues.push(...prefixIssues(key, result.issues));
                }
                payload.value[outKey] = result.value;
              }
            }
          }
          let unrecognized;
          for (const key in input) {
            if (!recordKeys.has(key)) {
              if (def.mode === "loose") {
                if (key === "__proto__")
                  continue;
                payload.value[key] = input[key];
              } else {
                unrecognized = unrecognized ?? [];
                unrecognized.push(key);
              }
            }
          }
          if (unrecognized && unrecognized.length > 0) {
            payload.issues.push({
              code: "unrecognized_keys",
              input,
              inst,
              keys: unrecognized,
              continue: true
            });
          }
        } else {
          payload.value = memo ? memo.alloc(inst, payload, {}, ctx) : {};
          let unrecognized;
          for (const key of Reflect.ownKeys(input)) {
            if (key === "__proto__")
              continue;
            if (!Object.prototype.propertyIsEnumerable.call(input, key))
              continue;
            let keyResult = def.keyType._zod.run({ value: key, issues: [] }, ctx);
            if (keyResult instanceof Promise) {
              throw new Error("Async schemas not supported in object keys currently");
            }
            const checkNumericKey = typeof key === "string" && number.test(key) && keyResult.issues.length;
            if (checkNumericKey) {
              const retryResult = def.keyType._zod.run({ value: Number(key), issues: [] }, ctx);
              if (retryResult instanceof Promise) {
                throw new Error("Async schemas not supported in object keys currently");
              }
              if (retryResult.issues.length === 0) {
                keyResult = retryResult;
              }
            }
            if (keyResult.issues.length) {
              if (def.mode === "loose") {
                payload.value[key] = input[key];
              } else if (values) {
                unrecognized = unrecognized ?? [];
                unrecognized.push(key);
              } else {
                payload.issues.push({
                  code: "invalid_key",
                  origin: "record",
                  issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config())),
                  input: key,
                  path: [key],
                  inst
                });
              }
              continue;
            }
            const outKey = keyResult.value;
            if (outKey === "__proto__")
              continue;
            const result = def.valueType._zod.run({ value: input[key], issues: [] }, ctx);
            if (result instanceof Promise) {
              proms.push(result.then((result2) => {
                if (result2.issues.length) {
                  payload.issues.push(...prefixIssues(key, result2.issues));
                }
                payload.value[outKey] = result2.value;
              }));
            } else {
              if (result.issues.length) {
                payload.issues.push(...prefixIssues(key, result.issues));
              }
              payload.value[outKey] = result.value;
            }
          }
          if (unrecognized && unrecognized.length > 0) {
            payload.issues.push({
              code: "unrecognized_keys",
              input,
              inst,
              keys: unrecognized,
              continue: true
            });
          }
        }
        if (proms.length) {
          return Promise.all(proms).then(() => payload);
        }
        return payload;
      };
    });
    $ZodMap = /* @__PURE__ */ $constructor("$ZodMap", (inst, def) => {
      $ZodType.init(inst, def);
      const memo = globalConfig.memoizer;
      memo?.attach(inst);
      inst._zod.parse = (payload, ctx) => {
        const input = payload.value;
        if (!(input instanceof Map)) {
          payload.issues.push({
            expected: "map",
            code: "invalid_type",
            input,
            inst
          });
          return payload;
        }
        const proms = [];
        payload.value = memo ? memo.alloc(inst, payload, new Map, ctx) : new Map;
        const abortEarly = ctx?.abortEarly;
        let seen = payload.issues.length;
        for (const [key, value] of input) {
          if (abortEarly && payload.issues.length !== seen) {
            if (aborted(payload, seen))
              break;
            seen = payload.issues.length;
          }
          const keyResult = def.keyType._zod.run({ value: key, issues: [] }, ctx);
          const valueResult = def.valueType._zod.run({ value, issues: [] }, ctx);
          if (keyResult instanceof Promise || valueResult instanceof Promise) {
            proms.push(Promise.all([keyResult, valueResult]).then(([keyResult2, valueResult2]) => {
              handleMapResult(keyResult2, valueResult2, payload, key, input, inst, ctx);
            }));
          } else {
            handleMapResult(keyResult, valueResult, payload, key, input, inst, ctx);
          }
        }
        if (proms.length)
          return Promise.all(proms).then(() => payload);
        return payload;
      };
      capSize(inst, mapSize);
    });
    $ZodSet = /* @__PURE__ */ $constructor("$ZodSet", (inst, def) => {
      $ZodType.init(inst, def);
      const memo = globalConfig.memoizer;
      memo?.attach(inst);
      inst._zod.parse = (payload, ctx) => {
        const input = payload.value;
        if (!(input instanceof Set)) {
          payload.issues.push({
            input,
            inst,
            expected: "set",
            code: "invalid_type"
          });
          return payload;
        }
        const proms = [];
        payload.value = memo ? memo.alloc(inst, payload, new Set, ctx) : new Set;
        const abortEarly = ctx?.abortEarly;
        let seen = payload.issues.length;
        for (const item of input) {
          if (abortEarly && payload.issues.length !== seen) {
            if (aborted(payload, seen))
              break;
            seen = payload.issues.length;
          }
          const result = def.valueType._zod.run({ value: item, issues: [] }, ctx);
          if (result instanceof Promise) {
            proms.push(result.then((result2) => handleSetResult(result2, payload)));
          } else
            handleSetResult(result, payload);
        }
        if (proms.length)
          return Promise.all(proms).then(() => payload);
        return payload;
      };
      capSize(inst, setSize);
    });
    $ZodEnum = /* @__PURE__ */ $constructor("$ZodEnum", (inst, def) => {
      $ZodType.init(inst, def);
      const values = getEnumValues(def.entries);
      const valuesSet = new Set(values);
      inst._zod.values = valuesSet;
      defineLazyInternal(inst, "pattern", (zod) => {
        const patternValues = getEnumValues(zod.def.entries).filter((k) => propertyKeyTypes.has(typeof k));
        return new RegExp(patternValues.length ? `^(${patternValues.map((o) => escapeRegex(o.toString())).join("|")})$` : "^[^\\s\\S]$");
      });
      inst._zod.parse = (payload, _ctx) => {
        const input = payload.value;
        if (valuesSet.has(input)) {
          return payload;
        }
        payload.issues.push({
          code: "invalid_value",
          values,
          input,
          inst
        });
        return payload;
      };
    });
    $ZodLiteral = /* @__PURE__ */ $constructor("$ZodLiteral", (inst, def) => {
      $ZodType.init(inst, def);
      const values = new Set(def.values);
      inst._zod.values = values;
      defineLazyInternal(inst, "pattern", (zod) => {
        const vals = zod.def.values;
        return new RegExp(vals.length ? `^(${vals.map((o) => typeof o === "string" ? escapeRegex(o) : o ? escapeRegex(o.toString()) : String(o)).join("|")})$` : "^[^\\s\\S]$");
      });
      inst._zod.parse = (payload, _ctx) => {
        const input = payload.value;
        if (values.has(input)) {
          return payload;
        }
        payload.issues.push({
          code: "invalid_value",
          values: def.values,
          input,
          inst
        });
        return payload;
      };
    });
    $ZodFile = /* @__PURE__ */ $constructor("$ZodFile", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.parse = (payload, _ctx) => {
        const input = payload.value;
        if (input instanceof File)
          return payload;
        payload.issues.push({
          expected: "file",
          code: "invalid_type",
          input,
          inst
        });
        return payload;
      };
    });
    $ZodTransform = /* @__PURE__ */ $constructor("$ZodTransform", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.optin = "optional";
      globalConfig.memoizer?.guard(inst);
      inst._zod.parse = (payload, ctx) => {
        if (ctx.direction === "backward") {
          throw new $ZodEncodeError(inst.constructor.name);
        }
        const _out = def.transform(payload.value, payload);
        if (ctx.async) {
          const output = _out instanceof Promise ? _out : Promise.resolve(_out);
          return output.then((output2) => {
            payload.value = output2;
            return payload;
          });
        }
        if (_out instanceof Promise) {
          throw new $ZodAsyncError;
        }
        payload.value = _out;
        return payload;
      };
    });
    $ZodOptional = /* @__PURE__ */ $constructor("$ZodOptional", (inst, def) => {
      $ZodType.init(inst, def);
      defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional");
      inst._zod.optout = "optional";
      defineLazyInternal(inst, "values", (zod) => {
        const values = zod.def.innerType._zod.values;
        return values ? new Set([...values, undefined]) : undefined;
      });
      defineLazyInternal(inst, "pattern", (zod) => {
        const pattern = zod.def.innerType._zod.pattern;
        return pattern ? new RegExp(`^(${cleanRegex(pattern.source)})?$`) : undefined;
      });
      inst._zod.parse = (payload, ctx) => {
        if (payload.value === undefined) {
          if (def.innerType._zod.optin !== "defaulted")
            return payload;
          const result = def.innerType._zod.run({ value: payload.value, issues: [] }, ctx);
          if (result instanceof Promise)
            return result.then((result2) => handleOptionalResult(payload, result2));
          return handleOptionalResult(payload, result);
        }
        return def.innerType._zod.run(payload, ctx);
      };
    });
    $ZodExactOptional = /* @__PURE__ */ $constructor("$ZodExactOptional", (inst, def) => {
      $ZodOptional.init(inst, def);
      defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
      defineLazyInternal(inst, "pattern", (zod) => zod.def.innerType._zod.pattern);
      inst._zod.parse = (payload, ctx) => {
        return def.innerType._zod.run(payload, ctx);
      };
    });
    $ZodNullable = /* @__PURE__ */ $constructor("$ZodNullable", (inst, def) => {
      $ZodType.init(inst, def);
      defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin);
      defineLazyInternal(inst, "optout", (zod) => zod.def.innerType._zod.optout);
      defineLazyInternal(inst, "pattern", (zod) => {
        const pattern = zod.def.innerType._zod.pattern;
        return pattern ? new RegExp(`^(${cleanRegex(pattern.source)}|null)$`) : undefined;
      });
      defineLazyInternal(inst, "values", (zod) => {
        return zod.def.innerType._zod.values ? new Set([...zod.def.innerType._zod.values, null]) : undefined;
      });
      inst._zod.parse = (payload, ctx) => {
        if (payload.value === null)
          return payload;
        return def.innerType._zod.run(payload, ctx);
      };
    });
    $ZodDefault = /* @__PURE__ */ $constructor("$ZodDefault", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.optin = "defaulted";
      defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
      inst._zod.parse = (payload, ctx) => {
        if (ctx.direction === "backward") {
          return def.innerType._zod.run(payload, ctx);
        }
        if (payload.value === undefined) {
          payload.value = def.defaultValue;
          return payload;
        }
        const result = def.innerType._zod.run(payload, ctx);
        if (result instanceof Promise) {
          return result.then((result2) => handleDefaultResult(result2, def));
        }
        return handleDefaultResult(result, def);
      };
    });
    $ZodPrefault = /* @__PURE__ */ $constructor("$ZodPrefault", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.optin = "defaulted";
      defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
      inst._zod.parse = (payload, ctx) => {
        if (ctx.direction === "backward") {
          return def.innerType._zod.run(payload, ctx);
        }
        if (payload.value === undefined) {
          payload.value = def.defaultValue;
        }
        return def.innerType._zod.run(payload, ctx);
      };
    });
    $ZodNonOptional = /* @__PURE__ */ $constructor("$ZodNonOptional", (inst, def) => {
      $ZodType.init(inst, def);
      defineLazyInternal(inst, "values", (zod) => {
        const v = zod.def.innerType._zod.values;
        return v ? new Set([...v].filter((x) => x !== undefined)) : undefined;
      });
      inst._zod.parse = (payload, ctx) => {
        const result = def.innerType._zod.run(payload, ctx);
        if (result instanceof Promise) {
          return result.then((result2) => handleNonOptionalResult(result2, inst));
        }
        return handleNonOptionalResult(result, inst);
      };
    });
    $ZodSuccess = /* @__PURE__ */ $constructor("$ZodSuccess", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.parse = (payload, ctx) => {
        if (ctx.direction === "backward") {
          throw new $ZodEncodeError("ZodSuccess");
        }
        const result = def.innerType._zod.run(payload, ctx);
        if (result instanceof Promise) {
          return result.then((result2) => {
            payload.value = result2.issues.length === 0;
            return payload;
          });
        }
        payload.value = result.issues.length === 0;
        return payload;
      };
    });
    $ZodCatch = /* @__PURE__ */ $constructor("$ZodCatch", (inst, def) => {
      $ZodType.init(inst, def);
      defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional");
      defineLazyInternal(inst, "optout", (zod) => zod.def.innerType._zod.optout);
      defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
      inst._zod.parse = (payload, ctx) => {
        if (ctx.direction === "backward") {
          return def.innerType._zod.run(payload, ctx);
        }
        const result = def.innerType._zod.run({ value: payload.value, issues: [] }, ctx);
        if (result instanceof Promise) {
          return result.then((result2) => handleCatchResult(payload, result2, def, ctx));
        }
        return handleCatchResult(payload, result, def, ctx);
      };
    });
    $ZodNaN = /* @__PURE__ */ $constructor("$ZodNaN", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.parse = (payload, _ctx) => {
        if (typeof payload.value !== "number" || !Number.isNaN(payload.value)) {
          payload.issues.push({
            input: payload.value,
            inst,
            expected: "nan",
            code: "invalid_type"
          });
          return payload;
        }
        return payload;
      };
    });
    $ZodPipe = /* @__PURE__ */ $constructor("$ZodPipe", (inst, def) => {
      $ZodType.init(inst, def);
      defineLazyInternal(inst, "values", (zod) => zod.def.in._zod.values);
      defineLazyInternal(inst, "optin", (zod) => zod.def.in._zod.optin);
      defineLazyInternal(inst, "optout", (zod) => zod.def.out._zod.optout);
      defineLazyInternal(inst, "propValues", (zod) => zod.def.in._zod.propValues);
      inst._zod.parse = (payload, ctx) => {
        if (ctx.direction === "backward") {
          const right = def.out._zod.run(payload, ctx);
          if (right instanceof Promise) {
            return right.then((right2) => handlePipeResult(right2, def.in, ctx));
          }
          return handlePipeResult(right, def.in, ctx);
        }
        const left = def.in._zod.run(payload, ctx);
        if (left instanceof Promise) {
          return left.then((left2) => handlePipeResult(left2, def.out, ctx));
        }
        return handlePipeResult(left, def.out, ctx);
      };
    });
    $ZodCodec = /* @__PURE__ */ $constructor("$ZodCodec", (inst, def) => {
      $ZodType.init(inst, def);
      defineLazyInternal(inst, "values", (zod) => zod.def.in._zod.values);
      defineLazyInternal(inst, "optin", (zod) => zod.def.in._zod.optin);
      defineLazyInternal(inst, "optout", (zod) => zod.def.out._zod.optout);
      defineLazyInternal(inst, "propValues", (zod) => zod.def.in._zod.propValues);
      inst._zod.parse = (payload, ctx) => {
        const direction = ctx.direction || "forward";
        if (direction === "forward") {
          const left = def.in._zod.run(payload, ctx);
          if (left instanceof Promise) {
            return left.then((left2) => handleCodecAResult(left2, def, ctx));
          }
          return handleCodecAResult(left, def, ctx);
        } else {
          const right = def.out._zod.run(payload, ctx);
          if (right instanceof Promise) {
            return right.then((right2) => handleCodecAResult(right2, def, ctx));
          }
          return handleCodecAResult(right, def, ctx);
        }
      };
    });
    $ZodPreprocess = /* @__PURE__ */ $constructor("$ZodPreprocess", (inst, def) => {
      $ZodPipe.init(inst, def);
    });
    $ZodReadonly = /* @__PURE__ */ $constructor("$ZodReadonly", (inst, def) => {
      $ZodType.init(inst, def);
      defineLazyInternal(inst, "propValues", (zod) => zod.def.innerType._zod.propValues);
      defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
      defineLazyInternal(inst, "optin", (zod) => zod.def.innerType?._zod?.optin);
      defineLazyInternal(inst, "optout", (zod) => zod.def.innerType?._zod?.optout);
      inst._zod.parse = (payload, ctx) => {
        if (ctx.direction === "backward") {
          return def.innerType._zod.run(payload, ctx);
        }
        const result = def.innerType._zod.run(payload, ctx);
        if (result instanceof Promise) {
          return result.then(handleReadonlyResult);
        }
        return handleReadonlyResult(result);
      };
    });
    $ZodTemplateLiteral = /* @__PURE__ */ $constructor("$ZodTemplateLiteral", (inst, def) => {
      $ZodType.init(inst, def);
      const regexParts = [];
      for (const part of def.parts) {
        if (typeof part === "object" && part !== null) {
          const source = partPattern(part);
          if (!source) {
            throw new Error(`Invalid template literal part, no pattern found: ${[...part._zod.traits].shift()}`);
          }
          regexParts.push(cleanRegex(source));
        } else if (part === null || primitiveTypes.has(typeof part)) {
          regexParts.push(escapeRegex(`${part}`));
        } else {
          throw new Error(`Invalid template literal part: ${part}`);
        }
      }
      inst._zod.pattern = new RegExp(`^${regexParts.join("")}$`);
      inst._zod.parse = (payload, _ctx) => {
        if (typeof payload.value !== "string") {
          payload.issues.push({
            input: payload.value,
            inst,
            expected: "string",
            code: "invalid_type"
          });
          return payload;
        }
        inst._zod.pattern.lastIndex = 0;
        if (!inst._zod.pattern.test(payload.value)) {
          payload.issues.push({
            input: payload.value,
            inst,
            code: "invalid_format",
            format: def.format ?? "template_literal",
            pattern: inst._zod.pattern.source
          });
          return payload;
        }
        return payload;
      };
    });
    $ZodFunction = /* @__PURE__ */ $constructor("$ZodFunction", (inst, def) => {
      $ZodType.init(inst, def);
      Object.defineProperty(inst, "_def", { value: def });
      inst._zod.def = def;
      inst.implement = (func) => {
        if (typeof func !== "function") {
          throw new Error("implement() must be called with a function");
        }
        return Object.defineProperty(function(...args) {
          const parsedArgs = inst._def.input ? parse(inst._def.input, args) : args;
          const result = Reflect.apply(func, this, parsedArgs);
          if (inst._def.output) {
            return parse(inst._def.output, result);
          }
          return result;
        }, "_zod", { value: inst._zod, enumerable: false });
      };
      inst.implementAsync = (func) => {
        if (typeof func !== "function") {
          throw new Error("implementAsync() must be called with a function");
        }
        return Object.defineProperty(async function(...args) {
          const parsedArgs = inst._def.input ? await parseAsync(inst._def.input, args) : args;
          const result = await Reflect.apply(func, this, parsedArgs);
          if (inst._def.output) {
            return await parseAsync(inst._def.output, result);
          }
          return result;
        }, "_zod", { value: inst._zod, enumerable: false });
      };
      inst._zod.parse = (payload, _ctx) => {
        if (typeof payload.value !== "function") {
          payload.issues.push({
            code: "invalid_type",
            expected: "function",
            input: payload.value,
            inst
          });
          return payload;
        }
        const hasPromiseOutput = inst._def.output && inst._def.output._zod.def.type === "promise";
        if (hasPromiseOutput) {
          payload.value = inst.implementAsync(payload.value);
        } else {
          payload.value = inst.implement(payload.value);
        }
        return payload;
      };
      inst.input = (...args) => {
        const F = inst.constructor;
        if (Array.isArray(args[0])) {
          return new F({
            type: "function",
            input: new $ZodTuple({
              type: "tuple",
              items: args[0],
              rest: args[1]
            }),
            output: inst._def.output
          });
        }
        return new F({
          type: "function",
          input: args[0],
          output: inst._def.output
        });
      };
      inst.output = (output) => {
        const F = inst.constructor;
        return new F({
          type: "function",
          input: inst._def.input,
          output
        });
      };
      return inst;
    });
    $ZodPromise = /* @__PURE__ */ $constructor("$ZodPromise", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.parse = (payload, ctx) => {
        return Promise.resolve(payload.value).then((inner) => def.innerType._zod.run({ value: inner, issues: [] }, ctx));
      };
    });
    $ZodLazy = /* @__PURE__ */ $constructor("$ZodLazy", (inst, def) => {
      $ZodType.init(inst, def);
      defineLazy(inst._zod, "innerType", () => {
        const d = def;
        if (!d._cachedInner)
          d._cachedInner = def.getter();
        return d._cachedInner;
      });
      defineLazyInternal(inst, "pattern", (zod) => zod.innerType?._zod?.pattern);
      defineLazyInternal(inst, "propValues", (zod) => zod.innerType?._zod?.propValues);
      defineLazyInternal(inst, "optin", (zod) => zod.innerType?._zod?.optin ?? undefined);
      defineLazyInternal(inst, "optout", (zod) => zod.innerType?._zod?.optout ?? undefined);
      inst._zod.parse = (payload, ctx) => {
        const inner = inst._zod.innerType;
        return inner._zod.run(payload, ctx);
      };
    });
    $ZodCustom = /* @__PURE__ */ $constructor("$ZodCustom", (inst, def) => {
      $ZodCheck.init(inst, def);
      $ZodType.init(inst, def);
      inst._zod.parse = (payload, _) => {
        return payload;
      };
      inst._zod.check = (payload) => {
        const input = payload.value;
        const r = def.fn(input);
        if (r instanceof Promise) {
          return r.then((r2) => handleRefineResult(r2, payload, input, inst));
        }
        handleRefineResult(r, payload, input, inst);
        return;
      };
    });
  });

  // node_modules/zod/v4/core/memoizer.js
  function isRef(value) {
    return value !== null && typeof value === "object";
  }
  function cloneIssues(issues) {
    return issues.map((iss) => iss.path ? { ...iss, path: iss.path.slice() } : { ...iss });
  }
  function isRecursive(inst, stack, resolve) {
    const cached2 = recursive.get(inst);
    if (cached2 !== undefined)
      return cached2 ? PROVEN : NONE;
    if (stack.has(inst))
      return PROVEN;
    stack.add(inst);
    let result = NONE;
    const check = (child) => {
      if (result !== PROVEN && child?._zod) {
        const answer = isRecursive(child, stack, resolve);
        if (answer > result)
          result = answer;
      }
    };
    const shape = (sh, spread) => {
      let answer = NONE;
      for (const key of Reflect.ownKeys(sh)) {
        const desc = Object.getOwnPropertyDescriptor(sh, key);
        if (spread && !desc.enumerable)
          continue;
        const child = desc.get ? ASSUMED : desc.value?._zod ? isRecursive(desc.value, stack, resolve) : NONE;
        if (child > answer)
          answer = child;
      }
      return answer;
    };
    const merge2 = (answer) => {
      if (answer > result)
        result = answer;
    };
    const def = inst._zod.def;
    const kind = def.type;
    switch (kind) {
      case "object": {
        const raw = rawShape(def);
        merge2(raw ? shape(raw, true) : ASSUMED);
        check(def.catchall);
        break;
      }
      case "array":
        check(def.element);
        break;
      case "tuple":
        for (const el of def.items)
          check(el);
        check(def.rest);
        break;
      case "record":
      case "map":
        check(def.keyType);
        check(def.valueType);
        break;
      case "set":
        check(def.valueType);
        break;
      case "union":
        for (const el of def.options)
          check(el);
        break;
      case "intersection":
        check(def.left);
        check(def.right);
        break;
      case "optional":
      case "nullable":
      case "default":
      case "prefault":
      case "catch":
      case "readonly":
      case "nonoptional":
      case "promise":
      case "success":
        check(def.innerType);
        break;
      case "pipe":
        check(def.in);
        check(def.out);
        break;
      case "function":
        check(def.input);
        check(def.output);
        break;
      case "lazy": {
        const inner = def._cachedInner ?? (resolve ? inst._zod.innerType : undefined);
        merge2(inner ? isRecursive(inner, stack, false) : ASSUMED);
        break;
      }
      case "template_literal":
      case "string":
      case "number":
      case "int":
      case "boolean":
      case "bigint":
      case "symbol":
      case "undefined":
      case "null":
      case "void":
      case "never":
      case "any":
      case "unknown":
      case "date":
      case "nan":
      case "enum":
      case "literal":
      case "file":
      case "transform":
      case "custom":
        break;
      default: {
        for (const key in def) {
          const desc = Object.getOwnPropertyDescriptor(def, key);
          if (!desc || desc.get)
            continue;
          const value = desc.value;
          if (!value || typeof value !== "object")
            continue;
          if (value._zod)
            check(value);
          else if (Array.isArray(value))
            for (const el of value)
              check(el);
        }
      }
    }
    stack.delete(inst);
    return settle(inst, result);
  }
  function settle(inst, answer) {
    if (answer !== ASSUMED)
      recursive.set(inst, answer === PROVEN);
    return answer;
  }
  function isRecursiveSchema(inst) {
    return isRecursive(inst, new Set, true) !== NONE;
  }
  function bucketFor(state, inst) {
    let bucket = state.buckets.get(inst);
    if (!bucket) {
      bucket = new WeakMap;
      state.buckets.set(inst, bucket);
    }
    return bucket;
  }
  function memoizer() {
    return memo;
  }
  function isBackEdge(ctx, value) {
    const backEdges = ctx[STATE]?.backEdges;
    return backEdges !== undefined && isRef(value) && backEdges.has(value);
  }
  var $ZodCyclicError, STATE = "~memo", NO_ISSUES, recursive, NONE = 0, ASSUMED = 1, PROVEN = 2, handoff, open, memo;
  var init_memoizer = __esm(() => {
    init_util();
    $ZodCyclicError = class $ZodCyclicError extends Error {
      constructor() {
        super(`Cannot parse a reference cycle that closes through a transform`);
        this.name = "ZodCyclicError";
      }
    };
    NO_ISSUES = [];
    recursive = /* @__PURE__ */ new WeakMap;
    open = [];
    memo = {
      alloc(_inst, payload, empty) {
        const bucket = handoff;
        if (!bucket)
          return empty;
        handoff = undefined;
        const entry = { value: empty, issues: null };
        bucket.set(payload.value, entry);
        open.push(entry);
        return empty;
      },
      guard(inst) {
        var _a2;
        (_a2 = inst._zod).deferred ?? (_a2.deferred = []);
        inst._zod.deferred.push(() => {
          const base = inst._zod.parse;
          const wrapped = (payload, ctx) => {
            if (ctx.direction !== "backward" && isBackEdge(ctx, payload.value))
              throw new $ZodCyclicError;
            return base(payload, ctx);
          };
          inst._zod.parse = wrapped;
          if (inst._zod.run === base)
            inst._zod.run = wrapped;
        });
      },
      attach(inst) {
        var _a2;
        let isRecursiveInst;
        let rechecked = false;
        let lastCtx;
        let lastBucket;
        (_a2 = inst._zod).deferred ?? (_a2.deferred = []);
        inst._zod.deferred.push(() => {
          const base = inst._zod.parse;
          const wrapped = (payload, ctx) => {
            if (isRecursiveInst === undefined) {
              const walked = isRecursive(inst, new Set, false);
              if (walked === NONE) {
                inst._zod.parse = base;
                if (inst._zod.run === wrapped)
                  inst._zod.run = base;
                return base(payload, ctx);
              }
              if (walked === PROVEN || rechecked)
                isRecursiveInst = true;
              else
                rechecked = true;
            }
            const input = payload.value;
            if (!isRef(input))
              return base(payload, ctx);
            let state = ctx[STATE];
            if (!state) {
              state = { buckets: new WeakMap, backEdges: undefined };
              ctx[STATE] = state;
            }
            let bucket;
            if (lastCtx === ctx) {
              bucket = lastBucket;
            } else {
              bucket = bucketFor(state, inst);
              lastCtx = ctx;
              lastBucket = bucket;
            }
            const hit = bucket.get(input);
            if (hit) {
              payload.value = hit.value;
              if (hit.issues) {
                if (hit.issues.length)
                  payload.issues.push(...cloneIssues(hit.issues));
              } else {
                payload.memo = true;
                state.backEdges ?? (state.backEdges = new WeakSet);
                state.backEdges.add(hit.value);
              }
              return payload;
            }
            handoff = bucket;
            const depth = open.length;
            const result = base(payload, ctx);
            handoff = undefined;
            const entry = open.length > depth ? open.pop() : undefined;
            if (result instanceof Promise) {
              return result.then((r) => {
                if (entry)
                  entry.issues = r.issues.length ? cloneIssues(r.issues) : NO_ISSUES;
                return r;
              });
            }
            if (entry)
              entry.issues = result.issues.length ? cloneIssues(result.issues) : NO_ISSUES;
            return result;
          };
          inst._zod.parse = wrapped;
          if (inst._zod.run === base)
            inst._zod.run = wrapped;
        });
      }
    };
  });

  // node_modules/zod/v4/locales/ar.js
  function ar_default() {
    return {
      localeError: error()
    };
  }
  var error = () => {
    const Sizable = {
      string: { unit: "حرف", verb: "أن يحوي" },
      file: { unit: "بايت", verb: "أن يحوي" },
      array: { unit: "عنصر", verb: "أن يحوي" },
      set: { unit: "عنصر", verb: "أن يحوي" },
      map: { unit: "عنصر", verb: "أن يحوي" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "مدخل",
      email: "بريد إلكتروني",
      url: "رابط",
      emoji: "إيموجي",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "تاريخ ووقت بمعيار ISO",
      date: "تاريخ بمعيار ISO",
      time: "وقت بمعيار ISO",
      duration: "مدة بمعيار ISO",
      ipv4: "عنوان IPv4",
      ipv6: "عنوان IPv6",
      mac: "عنوان MAC",
      cidrv4: "مدى عناوين بصيغة IPv4",
      cidrv6: "مدى عناوين بصيغة IPv6",
      base64: "نَص بترميز base64-encoded",
      base64url: "نَص بترميز base64url-encoded",
      json_string: "نَص على هيئة JSON",
      e164: "رقم هاتف بمعيار E.164",
      credit_card: "رقم بطاقة الائتمان",
      currency_code: "رمز العملة",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "مدخل"
    };
    const TypeDictionary = {
      nan: "NaN"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `مدخلات غير مقبولة: يفترض إدخال instanceof ${issue2.expected}، ولكن تم إدخال ${received}`;
          }
          return `مدخلات غير مقبولة: يفترض إدخال ${expected}، ولكن تم إدخال ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `مدخلات غير مقبولة: يفترض إدخال ${stringifyPrimitive(issue2.values[0])}`;
          return `اختيار غير مقبول: يتوقع انتقاء أحد هذه الخيارات: ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return ` أكبر من اللازم: يفترض أن تكون ${issue2.origin ?? "القيمة"} ${adj} ${issue2.maximum.toString()} ${sizing.unit ?? "عنصر"}`;
          return `أكبر من اللازم: يفترض أن تكون ${issue2.origin ?? "القيمة"} ${adj} ${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `أصغر من اللازم: يفترض لـ ${issue2.origin} أن يكون ${adj} ${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `أصغر من اللازم: يفترض لـ ${issue2.origin} أن يكون ${adj} ${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `نَص غير مقبول: يجب أن يبدأ بـ "${issue2.prefix}"`;
          if (_issue.format === "ends_with")
            return `نَص غير مقبول: يجب أن ينتهي بـ "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `نَص غير مقبول: يجب أن يتضمَّن "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `نَص غير مقبول: يجب أن يطابق النمط ${_issue.pattern}`;
          return `${FormatDictionary[_issue.format] ?? issue2.format} غير مقبول`;
        }
        case "not_multiple_of":
          return `رقم غير مقبول: يجب أن يكون من مضاعفات ${issue2.divisor}`;
        case "unrecognized_keys":
          return `معرف${issue2.keys.length > 1 ? "ات" : ""} غريب${issue2.keys.length > 1 ? "ة" : ""}: ${joinValues(issue2.keys, "، ")}`;
        case "invalid_key":
          return `معرف غير مقبول في ${issue2.origin}`;
        case "invalid_union":
          return "مدخل غير مقبول";
        case "invalid_element":
          return `مدخل غير مقبول في ${issue2.origin}`;
        default:
          return "مدخل غير مقبول";
      }
    };
  };
  var init_ar = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/az.js
  function az_default() {
    return {
      localeError: error2()
    };
  }
  var error2 = () => {
    const Sizable = {
      string: { unit: "simvol", verb: "olmalıdır" },
      file: { unit: "bayt", verb: "olmalıdır" },
      array: { unit: "element", verb: "olmalıdır" },
      set: { unit: "element", verb: "olmalıdır" },
      map: { unit: "element", verb: "olmalıdır" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "input",
      email: "email address",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO datetime",
      date: "ISO date",
      time: "ISO time",
      duration: "ISO duration",
      ipv4: "IPv4 address",
      ipv6: "IPv6 address",
      mac: "MAC address",
      cidrv4: "IPv4 range",
      cidrv6: "IPv6 range",
      base64: "base64-encoded string",
      base64url: "base64url-encoded string",
      json_string: "JSON string",
      e164: "E.164 number",
      credit_card: "kredit kartı nömrəsi",
      currency_code: "valyuta kodu",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "input"
    };
    const TypeDictionary = {
      nan: "NaN"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Yanlış dəyər: gözlənilən instanceof ${issue2.expected}, daxil olan ${received}`;
          }
          return `Yanlış dəyər: gözlənilən ${expected}, daxil olan ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Yanlış dəyər: gözlənilən ${stringifyPrimitive(issue2.values[0])}`;
          return `Yanlış seçim: aşağıdakılardan biri olmalıdır: ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Çox böyük: gözlənilən ${issue2.origin ?? "dəyər"} ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "element"}`;
          return `Çox böyük: gözlənilən ${issue2.origin ?? "dəyər"} ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Çox kiçik: gözlənilən ${issue2.origin} ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          return `Çox kiçik: gözlənilən ${issue2.origin} ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Yanlış mətn: "${_issue.prefix}" ilə başlamalıdır`;
          if (_issue.format === "ends_with")
            return `Yanlış mətn: "${_issue.suffix}" ilə bitməlidir`;
          if (_issue.format === "includes")
            return `Yanlış mətn: "${_issue.includes}" daxil olmalıdır`;
          if (_issue.format === "regex")
            return `Yanlış mətn: ${_issue.pattern} şablonuna uyğun olmalıdır`;
          return `Yanlış ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Yanlış ədəd: ${issue2.divisor} ilə bölünə bilən olmalıdır`;
        case "unrecognized_keys":
          return `Tanınmayan açar${issue2.keys.length > 1 ? "lar" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `${issue2.origin} daxilində yanlış açar`;
        case "invalid_union":
          return "Yanlış dəyər";
        case "invalid_element":
          return `${issue2.origin} daxilində yanlış dəyər`;
        default:
          return `Yanlış dəyər`;
      }
    };
  };
  var init_az = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/be.js
  function getBelarusianPlural(count, one, few, many) {
    const absCount = Math.abs(count);
    const lastDigit = absCount % 10;
    const lastTwoDigits = absCount % 100;
    if (lastTwoDigits >= 11 && lastTwoDigits <= 19) {
      return many;
    }
    if (lastDigit === 1) {
      return one;
    }
    if (lastDigit >= 2 && lastDigit <= 4) {
      return few;
    }
    return many;
  }
  function be_default() {
    return {
      localeError: error3()
    };
  }
  var error3 = () => {
    const Sizable = {
      string: {
        unit: {
          one: "сімвал",
          few: "сімвалы",
          many: "сімвалаў"
        },
        verb: "мець"
      },
      array: {
        unit: {
          one: "элемент",
          few: "элементы",
          many: "элементаў"
        },
        verb: "мець"
      },
      set: {
        unit: {
          one: "элемент",
          few: "элементы",
          many: "элементаў"
        },
        verb: "мець"
      },
      map: {
        unit: {
          one: "элемент",
          few: "элементы",
          many: "элементаў"
        },
        verb: "мець"
      },
      file: {
        unit: {
          one: "байт",
          few: "байты",
          many: "байтаў"
        },
        verb: "мець"
      }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "увод",
      email: "email адрас",
      url: "URL",
      emoji: "эмодзі",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO дата і час",
      date: "ISO дата",
      time: "ISO час",
      duration: "ISO працягласць",
      ipv4: "IPv4 адрас",
      ipv6: "IPv6 адрас",
      mac: "MAC адрас",
      cidrv4: "IPv4 дыяпазон",
      cidrv6: "IPv6 дыяпазон",
      base64: "радок у фармаце base64",
      base64url: "радок у фармаце base64url",
      json_string: "JSON радок",
      e164: "нумар E.164",
      credit_card: "нумар крэдытнай карты",
      currency_code: "код валюты",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "увод"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "лік",
      array: "масіў"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Няправільны ўвод: чакаўся instanceof ${issue2.expected}, атрымана ${received}`;
          }
          return `Няправільны ўвод: чакаўся ${expected}, атрымана ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Няправільны ўвод: чакалася ${stringifyPrimitive(issue2.values[0])}`;
          return `Няправільны варыянт: чакаўся адзін з ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            const maxValue = Number(issue2.maximum);
            const unit = getBelarusianPlural(maxValue, sizing.unit.one, sizing.unit.few, sizing.unit.many);
            return `Занадта вялікі: чакалася, што ${issue2.origin ?? "значэнне"} павінна ${sizing.verb} ${adj}${issue2.maximum.toString()} ${unit}`;
          }
          return `Занадта вялікі: чакалася, што ${issue2.origin ?? "значэнне"} павінна быць ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            const minValue = Number(issue2.minimum);
            const unit = getBelarusianPlural(minValue, sizing.unit.one, sizing.unit.few, sizing.unit.many);
            return `Занадта малы: чакалася, што ${issue2.origin} павінна ${sizing.verb} ${adj}${issue2.minimum.toString()} ${unit}`;
          }
          return `Занадта малы: чакалася, што ${issue2.origin} павінна быць ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Няправільны радок: павінен пачынацца з "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `Няправільны радок: павінен заканчвацца на "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Няправільны радок: павінен змяшчаць "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Няправільны радок: павінен адпавядаць шаблону ${_issue.pattern}`;
          return `Няправільны ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Няправільны лік: павінен быць кратным ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Нераспазнаны ${issue2.keys.length > 1 ? "ключы" : "ключ"}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Няправільны ключ у ${issue2.origin}`;
        case "invalid_union":
          return "Няправільны ўвод";
        case "invalid_element":
          return `Няправільнае значэнне ў ${issue2.origin}`;
        default:
          return `Няправільны ўвод`;
      }
    };
  };
  var init_be = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/bg.js
  function bg_default() {
    return {
      localeError: error4()
    };
  }
  var error4 = () => {
    const Sizable = {
      string: { unit: "символа", verb: "да съдържа" },
      file: { unit: "байта", verb: "да съдържа" },
      array: { unit: "елемента", verb: "да съдържа" },
      set: { unit: "елемента", verb: "да съдържа" },
      map: { unit: "елемента", verb: "да съдържа" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "вход",
      email: "имейл адрес",
      url: "URL",
      emoji: "емоджи",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO време",
      date: "ISO дата",
      time: "ISO време",
      duration: "ISO продължителност",
      ipv4: "IPv4 адрес",
      ipv6: "IPv6 адрес",
      mac: "MAC адрес",
      cidrv4: "IPv4 диапазон",
      cidrv6: "IPv6 диапазон",
      base64: "base64-кодиран низ",
      base64url: "base64url-кодиран низ",
      json_string: "JSON низ",
      e164: "E.164 номер",
      credit_card: "номер на кредитна карта",
      currency_code: "код на валута",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "вход"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "число",
      array: "масив"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Невалиден вход: очакван instanceof ${issue2.expected}, получен ${received}`;
          }
          return `Невалиден вход: очакван ${expected}, получен ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Невалиден вход: очакван ${stringifyPrimitive(issue2.values[0])}`;
          return `Невалидна опция: очаквано едно от ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Твърде голямо: очаква се ${issue2.origin ?? "стойност"} да съдържа ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "елемента"}`;
          return `Твърде голямо: очаква се ${issue2.origin ?? "стойност"} да бъде ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Твърде малко: очаква се ${issue2.origin} да съдържа ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `Твърде малко: очаква се ${issue2.origin} да бъде ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `Невалиден низ: трябва да започва с "${_issue.prefix}"`;
          }
          if (_issue.format === "ends_with")
            return `Невалиден низ: трябва да завършва с "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Невалиден низ: трябва да включва "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Невалиден низ: трябва да съвпада с ${_issue.pattern}`;
          let invalid_adj = "Невалиден";
          if (_issue.format === "emoji")
            invalid_adj = "Невалидно";
          if (_issue.format === "datetime")
            invalid_adj = "Невалидно";
          if (_issue.format === "date")
            invalid_adj = "Невалидна";
          if (_issue.format === "time")
            invalid_adj = "Невалидно";
          if (_issue.format === "duration")
            invalid_adj = "Невалидна";
          return `${invalid_adj} ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Невалидно число: трябва да бъде кратно на ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Неразпознат${issue2.keys.length > 1 ? "и" : ""} ключ${issue2.keys.length > 1 ? "ове" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Невалиден ключ в ${issue2.origin}`;
        case "invalid_union":
          return "Невалиден вход";
        case "invalid_element":
          return `Невалидна стойност в ${issue2.origin}`;
        default:
          return `Невалиден вход`;
      }
    };
  };
  var init_bg = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/bn.js
  function bn_default() {
    return {
      localeError: error5()
    };
  }
  var error5 = () => {
    const Sizable = {
      string: { unit: "অক্ষর", verb: "থাকতে হবে" },
      file: { unit: "বাইট", verb: "থাকতে হবে" },
      array: { unit: "আইটেম", verb: "থাকতে হবে" },
      set: { unit: "আইটেম", verb: "থাকতে হবে" },
      map: { unit: "এন্ট্রি", verb: "থাকতে হবে" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "ইনপুট",
      email: "ইমেইল ঠিকানা",
      url: "URL",
      emoji: "ইমোজি",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO তারিখ ও সময়",
      date: "ISO তারিখ",
      time: "ISO সময়",
      duration: "ISO সময়কাল",
      ipv4: "IPv4 ঠিকানা",
      ipv6: "IPv6 ঠিকানা",
      mac: "MAC ঠিকানা",
      cidrv4: "IPv4 রেঞ্জ",
      cidrv6: "IPv6 রেঞ্জ",
      base64: "base64-এনকোডেড স্ট্রিং",
      base64url: "base64url-এনকোডেড স্ট্রিং",
      json_string: "JSON স্ট্রিং",
      e164: "E.164 নম্বর",
      credit_card: "ক্রেডিট কার্ড নম্বর",
      currency_code: "মুদ্রা কোড",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "ইনপুট"
    };
    const TypeDictionary = {
      nan: "NaN"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          return `অবৈধ ইনপুট: প্রত্যাশিত ${expected}, প্রাপ্ত ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `অবৈধ ইনপুট: প্রত্যাশিত ${stringifyPrimitive(issue2.values[0])}`;
          return `অবৈধ অপশন: ${joinValues(issue2.values, " | ")} এর মধ্যে একটি প্রত্যাশিত`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `অনেক বড়: ${issue2.origin ?? "মান"} ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "এলিমেন্ট"} হতে হবে`;
          return `অনেক বড়: ${issue2.origin ?? "মান"} ${adj}${issue2.maximum.toString()} হতে হবে`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `অনেক ছোট: ${issue2.origin} ${adj}${issue2.minimum.toString()} ${sizing.unit} হতে হবে`;
          }
          return `অনেক ছোট: ${issue2.origin} ${adj}${issue2.minimum.toString()} হতে হবে`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `অবৈধ স্ট্রিং: "${_issue.prefix}" দিয়ে শুরু হতে হবে`;
          }
          if (_issue.format === "ends_with")
            return `অবৈধ স্ট্রিং: "${_issue.suffix}" দিয়ে শেষ হতে হবে`;
          if (_issue.format === "includes")
            return `অবৈধ স্ট্রিং: "${_issue.includes}" অন্তর্ভুক্ত থাকতে হবে`;
          if (_issue.format === "regex")
            return `অবৈধ স্ট্রিং: ${_issue.pattern} প্যাটার্ন মিলতে হবে`;
          return `অবৈধ ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `অবৈধ নম্বর: ${issue2.divisor} এর গুণিতক হতে হবে`;
        case "unrecognized_keys":
          return `অচেনা কী${issue2.keys.length > 1 ? "গুলো" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `${issue2.origin} এ অবৈধ কী`;
        case "invalid_union":
          if (issue2.options && Array.isArray(issue2.options) && issue2.options.length > 0) {
            const opts = issue2.options.map((o) => `'${o}'`).join(" | ");
            return `অবৈধ ডিসক্রিমিনেটর মান। প্রত্যাশিত ${opts}`;
          }
          return "অবৈধ ইনপুট";
        case "invalid_element":
          return `${issue2.origin} এ অবৈধ মান`;
        default:
          return "অবৈধ ইনপুট";
      }
    };
  };
  var init_bn = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/ca.js
  function ca_default() {
    return {
      localeError: error6()
    };
  }
  var error6 = () => {
    const Sizable = {
      string: { unit: "caràcters", verb: "contenir" },
      file: { unit: "bytes", verb: "contenir" },
      array: { unit: "elements", verb: "contenir" },
      set: { unit: "elements", verb: "contenir" },
      map: { unit: "elements", verb: "contenir" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "entrada",
      email: "adreça electrònica",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "data i hora ISO",
      date: "data ISO",
      time: "hora ISO",
      duration: "durada ISO",
      ipv4: "adreça IPv4",
      ipv6: "adreça IPv6",
      mac: "adreça MAC",
      cidrv4: "rang IPv4",
      cidrv6: "rang IPv6",
      base64: "cadena codificada en base64",
      base64url: "cadena codificada en base64url",
      json_string: "cadena JSON",
      e164: "número E.164",
      credit_card: "número de targeta de crèdit",
      currency_code: "codi de moneda",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "entrada"
    };
    const TypeDictionary = {
      nan: "NaN"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Tipus invàlid: s'esperava instanceof ${issue2.expected}, s'ha rebut ${received}`;
          }
          return `Tipus invàlid: s'esperava ${expected}, s'ha rebut ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Valor invàlid: s'esperava ${stringifyPrimitive(issue2.values[0])}`;
          return `Opció invàlida: s'esperava una de ${joinValues(issue2.values, " o ")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "com a màxim" : "menys de";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Massa gran: s'esperava que ${issue2.origin ?? "el valor"} contingués ${adj} ${issue2.maximum.toString()} ${sizing.unit ?? "elements"}`;
          return `Massa gran: s'esperava que ${issue2.origin ?? "el valor"} fos ${adj} ${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? "com a mínim" : "més de";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Massa petit: s'esperava que ${issue2.origin} contingués ${adj} ${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `Massa petit: s'esperava que ${issue2.origin} fos ${adj} ${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `Format invàlid: ha de començar amb "${_issue.prefix}"`;
          }
          if (_issue.format === "ends_with")
            return `Format invàlid: ha d'acabar amb "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Format invàlid: ha d'incloure "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Format invàlid: ha de coincidir amb el patró ${_issue.pattern}`;
          return `Format invàlid per a ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Número invàlid: ha de ser múltiple de ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Clau${issue2.keys.length > 1 ? "s" : ""} no reconeguda${issue2.keys.length > 1 ? "s" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Clau invàlida a ${issue2.origin}`;
        case "invalid_union":
          return "Entrada invàlida";
        case "invalid_element":
          return `Element invàlid a ${issue2.origin}`;
        default:
          return `Entrada invàlida`;
      }
    };
  };
  var init_ca = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/ckb.js
  function ckb_default() {
    return {
      localeError: error7()
    };
  }
  var error7 = () => {
    const Sizable = {
      string: { unit: "پیت", verb: "بێت" },
      file: { unit: "بایت", verb: "بێت" },
      array: { unit: "دانە", verb: "بێت" },
      set: { unit: "دانە", verb: "بێت" },
      map: { unit: "دانە", verb: "بێت" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "regex",
      email: "ئیمەیڵ",
      url: "بەستەر (URL)",
      emoji: "ئیمۆجی",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ڕێکەوت و کات",
      date: "ڕێکەوت",
      time: "کات",
      duration: "ماوە",
      ipv4: "ناونیشانی IPv4",
      ipv6: "ناونیشانی IPv6",
      mac: "ناونیشانی MAC",
      cidrv4: "مەودای IPv4",
      cidrv6: "مەودای IPv6",
      base64: "دەقی base64",
      base64url: "دەقی base64url",
      json_string: "دەقی JSON",
      e164: "ژمارەی E.164",
      credit_card: "ژمارەی کارتی کرێدیت",
      currency_code: "کۆدی دراو",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "تێکردە"
    };
    const TypeDictionary = {
      nan: "NaN",
      string: "نووسین",
      number: "ژمارە",
      boolean: "boolean",
      array: "array",
      object: "object",
      date: "ڕێکەوت",
      integer: "ژمارە",
      float: "ژمارە",
      null: "null",
      undefined: "undefined",
      function: "function",
      symbol: "symbol",
      unknown: "unknown",
      promise: "promise",
      void: "void",
      never: "never",
      map: "map",
      set: "set"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          const postfix = ["ا", "و", "ۆ", "وو", "ە", "ی", "ێ"].some((p) => received.endsWith(p)) ? "یە" : "ە";
          const isEnglish = /^[a-zA-Z]+$/.test(received);
          if (receivedType === "null" || receivedType === "undefined")
            return `داواکراوە`;
          return `چاوەڕوانکراوە ${expected} بێت، بەڵام ${received}${isEnglish ? "" : postfix}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `بەهاکە نادرووستە: چاوەڕوانکراوە ${stringifyPrimitive(issue2.values[0])} بێت`;
          return `هەڵبژاردەی نادروست: چاوەڕوانکراوە یەکێک بێت لە ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `پێویستە بە لایەنی زۆرەوە ${issue2.maximum.toString()} ${sizing.unit} ${sizing.verb}`;
          return `پێویستە بە لایەنی زۆرەوە ${issue2.maximum.toString()} بێت`;
        }
        case "too_small": {
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `پێویستە بە لایەنی کەمەوە ${issue2.minimum.toString()} ${sizing.unit} ${sizing.verb}`;
          return `پێویستە بە لایەنی کەمەوە ${issue2.minimum.toString()} بێت`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `دەقی نادروست: پێویستە دەستپێبکات بە "${_issue.prefix}"`;
          }
          if (_issue.format === "ends_with")
            return `دەقی نادروست: پێویستە کۆتاییبێت بە "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `دەقی نادروست: پێویستە "${_issue.includes}" لەخۆبگرێت`;
          if (_issue.format === "regex")
            return `دەقی نادروست: پێویستە لەگەڵ پاتێرنی ${_issue.pattern} بگونجێت`;
          return `بەهای ${FormatDictionary[_issue.format] ?? issue2.format} نادروستە`;
        }
        case "not_multiple_of":
          return `ژمارەی نادروست: دەبێت چەند هێندە بێت بۆ ${issue2.divisor}`;
        case "unrecognized_keys":
          return `کلیلی نەناسراو: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `کلیلی نادروست لە ${issue2.origin}`;
        case "invalid_union":
          if (issue2.options && Array.isArray(issue2.options) && issue2.options.length > 0) {
            const opts = issue2.options.map((o) => `'${o}'`).join(" | ");
            return `بەهای نەناسراو هەیە. بەهای چاوەڕوانکراو: ${opts}`;
          }
          return "یەکگرتنی نادروست";
        case "invalid_element":
          return `${issue2.origin} بەهاکە نادروستە`;
        default:
          return `تێکردەی نادروست`;
      }
    };
  };
  var init_ckb = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/cs.js
  function cs_default() {
    return {
      localeError: error8()
    };
  }
  var error8 = () => {
    const Sizable = {
      string: { unit: "znaků", verb: "mít" },
      file: { unit: "bajtů", verb: "mít" },
      array: { unit: "prvků", verb: "mít" },
      set: { unit: "prvků", verb: "mít" },
      map: { unit: "prvků", verb: "mít" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "regulární výraz",
      email: "e-mailová adresa",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "datum a čas ve formátu ISO",
      date: "datum ve formátu ISO",
      time: "čas ve formátu ISO",
      duration: "doba trvání ISO",
      ipv4: "IPv4 adresa",
      ipv6: "IPv6 adresa",
      mac: "MAC adresa",
      cidrv4: "rozsah IPv4",
      cidrv6: "rozsah IPv6",
      base64: "řetězec zakódovaný ve formátu base64",
      base64url: "řetězec zakódovaný ve formátu base64url",
      json_string: "řetězec ve formátu JSON",
      e164: "číslo E.164",
      credit_card: "číslo kreditní karty",
      currency_code: "kód měny",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "vstup"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "číslo",
      string: "řetězec",
      function: "funkce",
      array: "pole"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Neplatný vstup: očekáváno instanceof ${issue2.expected}, obdrženo ${received}`;
          }
          return `Neplatný vstup: očekáváno ${expected}, obdrženo ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Neplatný vstup: očekáváno ${stringifyPrimitive(issue2.values[0])}`;
          return `Neplatná možnost: očekávána jedna z hodnot ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Hodnota je příliš velká: ${issue2.origin ?? "hodnota"} musí mít ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "prvků"}`;
          }
          return `Hodnota je příliš velká: ${issue2.origin ?? "hodnota"} musí být ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Hodnota je příliš malá: ${issue2.origin ?? "hodnota"} musí mít ${adj}${issue2.minimum.toString()} ${sizing.unit ?? "prvků"}`;
          }
          return `Hodnota je příliš malá: ${issue2.origin ?? "hodnota"} musí být ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Neplatný řetězec: musí začínat na "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `Neplatný řetězec: musí končit na "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Neplatný řetězec: musí obsahovat "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Neplatný řetězec: musí odpovídat vzoru ${_issue.pattern}`;
          return `Neplatný formát ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Neplatné číslo: musí být násobkem ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Neznámé klíče: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Neplatný klíč v ${issue2.origin}`;
        case "invalid_union":
          return "Neplatný vstup";
        case "invalid_element":
          return `Neplatná hodnota v ${issue2.origin}`;
        default:
          return `Neplatný vstup`;
      }
    };
  };
  var init_cs = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/da.js
  function da_default() {
    return {
      localeError: error9()
    };
  }
  var error9 = () => {
    const Sizable = {
      string: { unit: "tegn", verb: "havde" },
      file: { unit: "bytes", verb: "havde" },
      array: { unit: "elementer", verb: "indeholdt" },
      set: { unit: "elementer", verb: "indeholdt" },
      map: { unit: "elementer", verb: "indeholdt" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "input",
      email: "e-mailadresse",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO dato- og klokkeslæt",
      date: "ISO-dato",
      time: "ISO-klokkeslæt",
      duration: "ISO-varighed",
      ipv4: "IPv4-adresse",
      ipv6: "IPv6-adresse",
      mac: "MAC-adresse",
      cidrv4: "IPv4-spektrum",
      cidrv6: "IPv6-spektrum",
      base64: "base64-kodet streng",
      base64url: "base64url-kodet streng",
      json_string: "JSON-streng",
      e164: "E.164-nummer",
      credit_card: "kreditkortnummer",
      currency_code: "valutakode",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "input"
    };
    const TypeDictionary = {
      nan: "NaN",
      string: "streng",
      number: "tal",
      boolean: "boolean",
      array: "liste",
      object: "objekt",
      set: "sæt",
      file: "fil"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Ugyldigt input: forventede instanceof ${issue2.expected}, fik ${received}`;
          }
          return `Ugyldigt input: forventede ${expected}, fik ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Ugyldig værdi: forventede ${stringifyPrimitive(issue2.values[0])}`;
          return `Ugyldigt valg: forventede en af følgende ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          const origin = TypeDictionary[issue2.origin] ?? issue2.origin;
          if (sizing)
            return `For stor: forventede ${origin ?? "value"} ${sizing.verb} ${adj} ${issue2.maximum.toString()} ${sizing.unit ?? "elementer"}`;
          return `For stor: forventede ${origin ?? "value"} havde ${adj} ${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          const origin = TypeDictionary[issue2.origin] ?? issue2.origin;
          if (sizing) {
            return `For lille: forventede ${origin} ${sizing.verb} ${adj} ${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `For lille: forventede ${origin} havde ${adj} ${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Ugyldig streng: skal starte med "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `Ugyldig streng: skal ende med "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Ugyldig streng: skal indeholde "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Ugyldig streng: skal matche mønsteret ${_issue.pattern}`;
          return `Ugyldig ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Ugyldigt tal: skal være deleligt med ${issue2.divisor}`;
        case "unrecognized_keys":
          return `${issue2.keys.length > 1 ? "Ukendte nøgler" : "Ukendt nøgle"}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Ugyldig nøgle i ${issue2.origin}`;
        case "invalid_union":
          return "Ugyldigt input: matcher ingen af de tilladte typer";
        case "invalid_element":
          return `Ugyldig værdi i ${issue2.origin}`;
        default:
          return `Ugyldigt input`;
      }
    };
  };
  var init_da = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/de.js
  function de_default() {
    return {
      localeError: error10()
    };
  }
  var error10 = () => {
    const Sizable = {
      string: { unit: "Zeichen", verb: "zu haben" },
      file: { unit: "Bytes", verb: "zu haben" },
      array: { unit: "Elemente", verb: "zu haben" },
      set: { unit: "Elemente", verb: "zu haben" },
      map: { unit: "Elemente", verb: "zu haben" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "Eingabe",
      email: "E-Mail-Adresse",
      url: "URL",
      emoji: "Emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO-Datum und -Uhrzeit",
      date: "ISO-Datum",
      time: "ISO-Uhrzeit",
      duration: "ISO-Dauer",
      ipv4: "IPv4-Adresse",
      ipv6: "IPv6-Adresse",
      mac: "MAC-Adresse",
      cidrv4: "IPv4-Bereich",
      cidrv6: "IPv6-Bereich",
      base64: "Base64-codierter String",
      base64url: "Base64-URL-codierter String",
      json_string: "JSON-String",
      e164: "E.164-Nummer",
      credit_card: "Kreditkartennummer",
      currency_code: "Währungscode",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "Eingabe"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "Zahl",
      array: "Array"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Ungültige Eingabe: erwartet instanceof ${issue2.expected}, erhalten ${received}`;
          }
          return `Ungültige Eingabe: erwartet ${expected}, erhalten ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Ungültige Eingabe: erwartet ${stringifyPrimitive(issue2.values[0])}`;
          return `Ungültige Option: erwartet eine von ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Zu groß: erwartet, dass ${issue2.origin ?? "Wert"} ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "Elemente"} hat`;
          return `Zu groß: erwartet, dass ${issue2.origin ?? "Wert"} ${adj}${issue2.maximum.toString()} ist`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Zu klein: erwartet, dass ${issue2.origin} ${adj}${issue2.minimum.toString()} ${sizing.unit} hat`;
          }
          return `Zu klein: erwartet, dass ${issue2.origin} ${adj}${issue2.minimum.toString()} ist`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Ungültiger String: muss mit "${_issue.prefix}" beginnen`;
          if (_issue.format === "ends_with")
            return `Ungültiger String: muss mit "${_issue.suffix}" enden`;
          if (_issue.format === "includes")
            return `Ungültiger String: muss "${_issue.includes}" enthalten`;
          if (_issue.format === "regex")
            return `Ungültiger String: muss dem Muster ${_issue.pattern} entsprechen`;
          return `Ungültig: ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Ungültige Zahl: muss ein Vielfaches von ${issue2.divisor} sein`;
        case "unrecognized_keys":
          return `${issue2.keys.length > 1 ? "Unbekannte Schlüssel" : "Unbekannter Schlüssel"}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Ungültiger Schlüssel in ${issue2.origin}`;
        case "invalid_union":
          return "Ungültige Eingabe";
        case "invalid_element":
          return `Ungültiger Wert in ${issue2.origin}`;
        default:
          return `Ungültige Eingabe`;
      }
    };
  };
  var init_de = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/el.js
  function el_default() {
    return {
      localeError: error11()
    };
  }
  var error11 = () => {
    const Sizable = {
      string: { unit: "χαρακτήρες", verb: "να έχει" },
      file: { unit: "bytes", verb: "να έχει" },
      array: { unit: "στοιχεία", verb: "να έχει" },
      set: { unit: "στοιχεία", verb: "να έχει" },
      map: { unit: "καταχωρήσεις", verb: "να έχει" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "είσοδος",
      email: "διεύθυνση email",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO ημερομηνία και ώρα",
      date: "ISO ημερομηνία",
      time: "ISO ώρα",
      duration: "ISO διάρκεια",
      ipv4: "διεύθυνση IPv4",
      ipv6: "διεύθυνση IPv6",
      mac: "διεύθυνση MAC",
      cidrv4: "εύρος IPv4",
      cidrv6: "εύρος IPv6",
      base64: "συμβολοσειρά κωδικοποιημένη σε base64",
      base64url: "συμβολοσειρά κωδικοποιημένη σε base64url",
      json_string: "συμβολοσειρά JSON",
      e164: "αριθμός E.164",
      credit_card: "αριθμός πιστωτικής κάρτας",
      currency_code: "κωδικός νομίσματος",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "είσοδος"
    };
    const TypeDictionary = {
      nan: "NaN"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (typeof issue2.expected === "string" && /^[A-Z]/.test(issue2.expected)) {
            return `Μη έγκυρη είσοδος: αναμενόταν instanceof ${issue2.expected}, λήφθηκε ${received}`;
          }
          return `Μη έγκυρη είσοδος: αναμενόταν ${expected}, λήφθηκε ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Μη έγκυρη είσοδος: αναμενόταν ${stringifyPrimitive(issue2.values[0])}`;
          return `Μη έγκυρη επιλογή: αναμενόταν ένα από ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Πολύ μεγάλο: αναμενόταν ${issue2.origin ?? "τιμή"} να έχει ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "στοιχεία"}`;
          return `Πολύ μεγάλο: αναμενόταν ${issue2.origin ?? "τιμή"} να είναι ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Πολύ μικρό: αναμενόταν ${issue2.origin} να έχει ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `Πολύ μικρό: αναμενόταν ${issue2.origin} να είναι ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `Μη έγκυρη συμβολοσειρά: πρέπει να ξεκινά με "${_issue.prefix}"`;
          }
          if (_issue.format === "ends_with")
            return `Μη έγκυρη συμβολοσειρά: πρέπει να τελειώνει με "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Μη έγκυρη συμβολοσειρά: πρέπει να περιέχει "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Μη έγκυρη συμβολοσειρά: πρέπει να ταιριάζει με το μοτίβο ${_issue.pattern}`;
          return `Μη έγκυρο: ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Μη έγκυρος αριθμός: πρέπει να είναι πολλαπλάσιο του ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Άγνωστ${issue2.keys.length > 1 ? "α" : "ο"} κλειδ${issue2.keys.length > 1 ? "ιά" : "ί"}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Μη έγκυρο κλειδί στο ${issue2.origin}`;
        case "invalid_union":
          return "Μη έγκυρη είσοδος";
        case "invalid_element":
          return `Μη έγκυρη τιμή στο ${issue2.origin}`;
        default:
          return `Μη έγκυρη είσοδος`;
      }
    };
  };
  var init_el = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/en.js
  function en_default() {
    return {
      localeError: error12()
    };
  }
  var error12 = () => {
    const Sizable = {
      string: { unit: "characters", verb: "to have" },
      file: { unit: "bytes", verb: "to have" },
      array: { unit: "items", verb: "to have" },
      set: { unit: "items", verb: "to have" },
      map: { unit: "entries", verb: "to have" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "input",
      email: "email address",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO datetime",
      date: "ISO date",
      time: "ISO time",
      duration: "ISO duration",
      ipv4: "IPv4 address",
      ipv6: "IPv6 address",
      mac: "MAC address",
      cidrv4: "IPv4 range",
      cidrv6: "IPv6 range",
      base64: "base64-encoded string",
      base64url: "base64url-encoded string",
      json_string: "JSON string",
      e164: "E.164 number",
      currency_code: "currency code",
      credit_card: "credit card number",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "input"
    };
    const TypeDictionary = {
      nan: "NaN"
    };
    function getTypeName(type, input) {
      if (type === "number" && typeof input === "number" && !Number.isFinite(input)) {
        return String(input);
      }
      return TypeDictionary[type] ?? type;
    }
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = getTypeName(issue2.expected);
          const receivedType = parsedType(issue2.input);
          const received = getTypeName(receivedType, issue2.input);
          return `Invalid input: expected ${expected}, received ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Invalid input: expected ${stringifyPrimitive(issue2.values[0])}`;
          return `Invalid option: expected one of ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.exact ? "exactly " : issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Too big: expected ${issue2.origin ?? "value"} to have ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elements"}`;
          return `Too big: expected ${issue2.origin ?? "value"} to be ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.exact ? "exactly " : issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Too small: expected ${issue2.origin} to have ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `Too small: expected ${issue2.origin} to be ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `Invalid string: must start with "${_issue.prefix}"`;
          }
          if (_issue.format === "ends_with")
            return `Invalid string: must end with "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Invalid string: must include "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Invalid string: must match pattern ${_issue.pattern}`;
          return `Invalid ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Invalid number: must be a multiple of ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Unrecognized key${issue2.keys.length > 1 ? "s" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Invalid key in ${issue2.origin}`;
        case "invalid_union":
          if (issue2.options && Array.isArray(issue2.options) && issue2.options.length > 0) {
            const opts = issue2.options.map((o) => `'${o}'`).join(" | ");
            return `Invalid discriminator value. Expected ${opts}`;
          }
          if (issue2.inclusive === false) {
            return "Invalid input: more than one option matched";
          }
          return "Invalid input";
        case "invalid_element":
          return `Invalid value in ${issue2.origin}`;
        default:
          return `Invalid input`;
      }
    };
  };
  var init_en = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/eo.js
  function eo_default() {
    return {
      localeError: error13()
    };
  }
  var error13 = () => {
    const Sizable = {
      string: { unit: "karaktrojn", verb: "havi" },
      file: { unit: "bajtojn", verb: "havi" },
      array: { unit: "elementojn", verb: "havi" },
      set: { unit: "elementojn", verb: "havi" },
      map: { unit: "elementojn", verb: "havi" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "enigo",
      email: "retadreso",
      url: "URL",
      emoji: "emoĝio",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO-datotempo",
      date: "ISO-dato",
      time: "ISO-tempo",
      duration: "ISO-daŭro",
      ipv4: "IPv4-adreso",
      ipv6: "IPv6-adreso",
      mac: "MAC-adreso",
      cidrv4: "IPv4-rango",
      cidrv6: "IPv6-rango",
      base64: "64-ume kodita karaktraro",
      base64url: "URL-64-ume kodita karaktraro",
      json_string: "JSON-karaktraro",
      e164: "E.164-nombro",
      credit_card: "kreditkarta numero",
      currency_code: "valuta kodo",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "enigo"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "nombro",
      array: "tabelo",
      null: "senvalora"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Nevalida enigo: atendiĝis instanceof ${issue2.expected}, riceviĝis ${received}`;
          }
          return `Nevalida enigo: atendiĝis ${expected}, riceviĝis ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Nevalida enigo: atendiĝis ${stringifyPrimitive(issue2.values[0])}`;
          return `Nevalida opcio: atendiĝis unu el ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Tro granda: atendiĝis ke ${issue2.origin ?? "valoro"} havu ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elementojn"}`;
          return `Tro granda: atendiĝis ke ${issue2.origin ?? "valoro"} havu ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Tro malgranda: atendiĝis ke ${issue2.origin} havu ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `Tro malgranda: atendiĝis ke ${issue2.origin} estu ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Nevalida karaktraro: devas komenciĝi per "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `Nevalida karaktraro: devas finiĝi per "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Nevalida karaktraro: devas inkluzivi "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Nevalida karaktraro: devas kongrui kun la modelo ${_issue.pattern}`;
          return `Nevalida ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Nevalida nombro: devas esti oblo de ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Nekonata${issue2.keys.length > 1 ? "j" : ""} ŝlosilo${issue2.keys.length > 1 ? "j" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Nevalida ŝlosilo en ${issue2.origin}`;
        case "invalid_union":
          return "Nevalida enigo";
        case "invalid_element":
          return `Nevalida valoro en ${issue2.origin}`;
        default:
          return `Nevalida enigo`;
      }
    };
  };
  var init_eo = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/es.js
  function es_default() {
    return {
      localeError: error14()
    };
  }
  var error14 = () => {
    const Sizable = {
      string: { unit: "caracteres", verb: "tener" },
      file: { unit: "bytes", verb: "tener" },
      array: { unit: "elementos", verb: "tener" },
      set: { unit: "elementos", verb: "tener" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "entrada",
      email: "dirección de correo electrónico",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "fecha y hora ISO",
      date: "fecha ISO",
      time: "hora ISO",
      duration: "duración ISO",
      ipv4: "dirección IPv4",
      ipv6: "dirección IPv6",
      mac: "dirección MAC",
      cidrv4: "rango IPv4",
      cidrv6: "rango IPv6",
      base64: "cadena codificada en base64",
      base64url: "URL codificada en base64",
      json_string: "cadena JSON",
      e164: "número E.164",
      credit_card: "número de tarjeta de crédito",
      currency_code: "código de moneda",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "entrada"
    };
    const TypeDictionary = {
      nan: "NaN",
      string: "texto",
      number: "número",
      boolean: "booleano",
      array: "arreglo",
      object: "objeto",
      set: "conjunto",
      file: "archivo",
      date: "fecha",
      bigint: "número grande",
      symbol: "símbolo",
      undefined: "indefinido",
      null: "nulo",
      function: "función",
      map: "mapa",
      record: "registro",
      tuple: "tupla",
      enum: "enumeración",
      union: "unión",
      literal: "literal",
      promise: "promesa",
      void: "vacío",
      never: "nunca",
      unknown: "desconocido",
      any: "cualquiera"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Entrada inválida: se esperaba instanceof ${issue2.expected}, recibido ${received}`;
          }
          return `Entrada inválida: se esperaba ${expected}, recibido ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Entrada inválida: se esperaba ${stringifyPrimitive(issue2.values[0])}`;
          return `Opción inválida: se esperaba una de ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          const origin = TypeDictionary[issue2.origin] ?? issue2.origin;
          if (sizing)
            return `Demasiado grande: se esperaba que ${origin ?? "valor"} tuviera ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elementos"}`;
          return `Demasiado grande: se esperaba que ${origin ?? "valor"} fuera ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          const origin = TypeDictionary[issue2.origin] ?? issue2.origin;
          if (sizing) {
            return `Demasiado pequeño: se esperaba que ${origin} tuviera ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `Demasiado pequeño: se esperaba que ${origin} fuera ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Cadena inválida: debe comenzar con "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `Cadena inválida: debe terminar en "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Cadena inválida: debe incluir "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Cadena inválida: debe coincidir con el patrón ${_issue.pattern}`;
          return `Inválido ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Número inválido: debe ser múltiplo de ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Llave${issue2.keys.length > 1 ? "s" : ""} desconocida${issue2.keys.length > 1 ? "s" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Llave inválida en ${TypeDictionary[issue2.origin] ?? issue2.origin}`;
        case "invalid_union":
          return "Entrada inválida";
        case "invalid_element":
          return `Valor inválido en ${TypeDictionary[issue2.origin] ?? issue2.origin}`;
        default:
          return `Entrada inválida`;
      }
    };
  };
  var init_es = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/fa.js
  function fa_default() {
    return {
      localeError: error15()
    };
  }
  var error15 = () => {
    const Sizable = {
      string: { unit: "کاراکتر", verb: "داشته باشد" },
      file: { unit: "بایت", verb: "داشته باشد" },
      array: { unit: "آیتم", verb: "داشته باشد" },
      set: { unit: "آیتم", verb: "داشته باشد" },
      map: { unit: "آیتم", verb: "داشته باشد" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "ورودی",
      email: "آدرس ایمیل",
      url: "URL",
      emoji: "ایموجی",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "تاریخ و زمان ایزو",
      date: "تاریخ ایزو",
      time: "زمان ایزو",
      duration: "مدت زمان ایزو",
      ipv4: "IPv4 آدرس",
      ipv6: "IPv6 آدرس",
      mac: "MAC آدرس",
      cidrv4: "IPv4 دامنه",
      cidrv6: "IPv6 دامنه",
      base64: "base64-encoded رشته",
      base64url: "base64url-encoded رشته",
      json_string: "JSON رشته",
      e164: "E.164 عدد",
      credit_card: "شماره کارت اعتباری",
      currency_code: "کد ارز",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "ورودی"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "عدد",
      array: "آرایه"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `ورودی نامعتبر: می‌بایست instanceof ${issue2.expected} می‌بود، ${received} دریافت شد`;
          }
          return `ورودی نامعتبر: می‌بایست ${expected} می‌بود، ${received} دریافت شد`;
        }
        case "invalid_value":
          if (issue2.values.length === 1) {
            return `ورودی نامعتبر: می‌بایست ${stringifyPrimitive(issue2.values[0])} می‌بود`;
          }
          return `گزینه نامعتبر: می‌بایست یکی از ${joinValues(issue2.values, "|")} می‌بود`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `خیلی بزرگ: ${issue2.origin ?? "مقدار"} باید ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "عنصر"} باشد`;
          }
          return `خیلی بزرگ: ${issue2.origin ?? "مقدار"} باید ${adj}${issue2.maximum.toString()} باشد`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `خیلی کوچک: ${issue2.origin} باید ${adj}${issue2.minimum.toString()} ${sizing.unit} باشد`;
          }
          return `خیلی کوچک: ${issue2.origin} باید ${adj}${issue2.minimum.toString()} باشد`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `رشته نامعتبر: باید با "${_issue.prefix}" شروع شود`;
          }
          if (_issue.format === "ends_with") {
            return `رشته نامعتبر: باید با "${_issue.suffix}" تمام شود`;
          }
          if (_issue.format === "includes") {
            return `رشته نامعتبر: باید شامل "${_issue.includes}" باشد`;
          }
          if (_issue.format === "regex") {
            return `رشته نامعتبر: باید با الگوی ${_issue.pattern} مطابقت داشته باشد`;
          }
          return `${FormatDictionary[_issue.format] ?? issue2.format} نامعتبر`;
        }
        case "not_multiple_of":
          return `عدد نامعتبر: باید مضرب ${issue2.divisor} باشد`;
        case "unrecognized_keys":
          return `کلید${issue2.keys.length > 1 ? "های" : ""} ناشناس: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `کلید ناشناس در ${issue2.origin}`;
        case "invalid_union":
          return `ورودی نامعتبر`;
        case "invalid_element":
          return `مقدار نامعتبر در ${issue2.origin}`;
        default:
          return `ورودی نامعتبر`;
      }
    };
  };
  var init_fa = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/fi.js
  function fi_default() {
    return {
      localeError: error16()
    };
  }
  var error16 = () => {
    const Sizable = {
      string: { unit: "merkkiä", subject: "merkkijonon" },
      file: { unit: "tavua", subject: "tiedoston" },
      array: { unit: "alkiota", subject: "listan" },
      set: { unit: "alkiota", subject: "joukon" },
      map: { unit: "alkiota", subject: "kuvauksen" },
      number: { unit: "", subject: "luvun" },
      bigint: { unit: "", subject: "suuren kokonaisluvun" },
      int: { unit: "", subject: "kokonaisluvun" },
      date: { unit: "", subject: "päivämäärän" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "säännöllinen lauseke",
      email: "sähköpostiosoite",
      url: "URL-osoite",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO-aikaleima",
      date: "ISO-päivämäärä",
      time: "ISO-aika",
      duration: "ISO-kesto",
      ipv4: "IPv4-osoite",
      ipv6: "IPv6-osoite",
      mac: "MAC-osoite",
      cidrv4: "IPv4-alue",
      cidrv6: "IPv6-alue",
      base64: "base64-koodattu merkkijono",
      base64url: "base64url-koodattu merkkijono",
      json_string: "JSON-merkkijono",
      e164: "E.164-luku",
      credit_card: "luottokortin numero",
      currency_code: "valuuttakoodi",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "templaattimerkkijono"
    };
    const TypeDictionary = {
      nan: "NaN"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Virheellinen tyyppi: odotettiin instanceof ${issue2.expected}, oli ${received}`;
          }
          return `Virheellinen tyyppi: odotettiin ${expected}, oli ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Virheellinen syöte: täytyy olla ${stringifyPrimitive(issue2.values[0])}`;
          return `Virheellinen valinta: täytyy olla yksi seuraavista: ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Liian suuri: ${sizing.subject} täytyy olla ${adj}${issue2.maximum.toString()} ${sizing.unit}`.trim();
          }
          return `Liian suuri: arvon täytyy olla ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Liian pieni: ${sizing.subject} täytyy olla ${adj}${issue2.minimum.toString()} ${sizing.unit}`.trim();
          }
          return `Liian pieni: arvon täytyy olla ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Virheellinen syöte: täytyy alkaa "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `Virheellinen syöte: täytyy loppua "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Virheellinen syöte: täytyy sisältää "${_issue.includes}"`;
          if (_issue.format === "regex") {
            return `Virheellinen syöte: täytyy vastata säännöllistä lauseketta ${_issue.pattern}`;
          }
          return `Virheellinen ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Virheellinen luku: täytyy olla luvun ${issue2.divisor} monikerta`;
        case "unrecognized_keys":
          return `${issue2.keys.length > 1 ? "Tuntemattomat avaimet" : "Tuntematon avain"}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return "Virheellinen avain tietueessa";
        case "invalid_union":
          return "Virheellinen unioni";
        case "invalid_element":
          return "Virheellinen arvo joukossa";
        default:
          return `Virheellinen syöte`;
      }
    };
  };
  var init_fi = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/fr.js
  function fr_default() {
    return {
      localeError: error17()
    };
  }
  var error17 = () => {
    const Sizable = {
      string: { unit: "caractères", verb: "avoir" },
      file: { unit: "octets", verb: "avoir" },
      array: { unit: "éléments", verb: "avoir" },
      set: { unit: "éléments", verb: "avoir" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "expression régulière",
      email: "adresse e-mail",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "date et heure ISO",
      date: "date ISO",
      time: "heure ISO",
      duration: "durée ISO",
      ipv4: "adresse IPv4",
      ipv6: "adresse IPv6",
      mac: "adresse MAC",
      cidrv4: "plage IPv4",
      cidrv6: "plage IPv6",
      base64: "chaîne de caractères encodée en base64",
      base64url: "chaîne de caractères encodée en base64url",
      json_string: "chaîne de caractères JSON",
      e164: "numéro au format E.164",
      credit_card: "numéro de carte de crédit",
      currency_code: "code de devise",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "entrée"
    };
    const TypeDictionary = {
      string: "chaîne de caractères",
      number: "nombre",
      int: "entier",
      boolean: "booléen",
      bigint: "grand entier",
      symbol: "symbole",
      undefined: "indéfini",
      null: "null",
      never: "jamais",
      void: "vide",
      date: "date",
      array: "tableau",
      object: "objet",
      tuple: "tuple",
      record: "record",
      map: "map",
      set: "ensemble",
      file: "fichier",
      nonoptional: "non optionnel",
      nan: "NaN",
      function: "fonction"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Entrée invalide : instance de ${issue2.expected} attendu, ${received} reçu`;
          }
          return `Entrée invalide : ${expected} attendu, ${received} reçu`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Entrée invalide : ${stringifyPrimitive(issue2.values[0])} attendu`;
          return `Option invalide : une valeur parmi ${joinValues(issue2.values, "|")} attendue`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Trop grand : ${TypeDictionary[issue2.origin] ?? "valeur"} doit ${sizing.verb} ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "élément(s)"}`;
          return `Trop grand : ${TypeDictionary[issue2.origin] ?? "valeur"} doit être ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Trop petit : ${TypeDictionary[issue2.origin] ?? "valeur"} doit ${sizing.verb} ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          return `Trop petit : ${TypeDictionary[issue2.origin] ?? "valeur"} doit être ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Chaîne de caractères invalide : doit commencer par "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `Chaîne de caractères invalide : doit se terminer par "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Chaîne de caractères invalide : doit inclure "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Chaîne de caractères invalide : doit correspondre au motif ${_issue.pattern}`;
          return `${FormatDictionary[_issue.format] ?? issue2.format} invalide`;
        }
        case "not_multiple_of":
          return `Nombre invalide : doit être un multiple de ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Clé${issue2.keys.length > 1 ? "s" : ""} non reconnue${issue2.keys.length > 1 ? "s" : ""} : ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Clé invalide dans ${issue2.origin}`;
        case "invalid_union":
          return "Entrée invalide";
        case "invalid_element":
          return `Valeur invalide dans ${issue2.origin}`;
        default:
          return `Entrée invalide`;
      }
    };
  };
  var init_fr = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/fr-CA.js
  function fr_CA_default() {
    return {
      localeError: error18()
    };
  }
  var error18 = () => {
    const Sizable = {
      string: { unit: "caractères", verb: "avoir" },
      file: { unit: "octets", verb: "avoir" },
      array: { unit: "éléments", verb: "avoir" },
      set: { unit: "éléments", verb: "avoir" },
      map: { unit: "éléments", verb: "avoir" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "entrée",
      email: "adresse courriel",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "date-heure ISO",
      date: "date ISO",
      time: "heure ISO",
      duration: "durée ISO",
      ipv4: "adresse IPv4",
      ipv6: "adresse IPv6",
      mac: "adresse MAC",
      cidrv4: "plage IPv4",
      cidrv6: "plage IPv6",
      base64: "chaîne encodée en base64",
      base64url: "chaîne encodée en base64url",
      json_string: "chaîne JSON",
      e164: "numéro E.164",
      credit_card: "numéro de carte de crédit",
      currency_code: "code de devise",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "entrée"
    };
    const TypeDictionary = {
      nan: "NaN"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Entrée invalide : attendu instanceof ${issue2.expected}, reçu ${received}`;
          }
          return `Entrée invalide : attendu ${expected}, reçu ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Entrée invalide : attendu ${stringifyPrimitive(issue2.values[0])}`;
          return `Option invalide : attendu l'une des valeurs suivantes ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "≤" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Trop grand : attendu que ${issue2.origin ?? "la valeur"} ait ${adj}${issue2.maximum.toString()} ${sizing.unit}`;
          return `Trop grand : attendu que ${issue2.origin ?? "la valeur"} soit ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? "≥" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Trop petit : attendu que ${issue2.origin} ait ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `Trop petit : attendu que ${issue2.origin} soit ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `Chaîne invalide : doit commencer par "${_issue.prefix}"`;
          }
          if (_issue.format === "ends_with")
            return `Chaîne invalide : doit se terminer par "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Chaîne invalide : doit inclure "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Chaîne invalide : doit correspondre au motif ${_issue.pattern}`;
          return `${FormatDictionary[_issue.format] ?? issue2.format} invalide`;
        }
        case "not_multiple_of":
          return `Nombre invalide : doit être un multiple de ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Clé${issue2.keys.length > 1 ? "s" : ""} non reconnue${issue2.keys.length > 1 ? "s" : ""} : ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Clé invalide dans ${issue2.origin}`;
        case "invalid_union":
          return "Entrée invalide";
        case "invalid_element":
          return `Valeur invalide dans ${issue2.origin}`;
        default:
          return `Entrée invalide`;
      }
    };
  };
  var init_fr_CA = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/gu.js
  function gu_default() {
    return {
      localeError: error19()
    };
  }
  var error19 = () => {
    const Sizable = {
      string: { unit: "અક્ષર", verb: "હોવા જોઈએ" },
      file: { unit: "બાયટ", verb: "હોવા જોઈએ" },
      array: { unit: "આઇટમ", verb: "હોવા જોઈએ" },
      set: { unit: "આઇટમ", verb: "હોવા જોઈએ" },
      map: { unit: "એન્ટ્રી", verb: "હોવા જોઈએ" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "ઇનપુટ",
      email: "ઈમેઇલ એડ્રેસ",
      url: "URL",
      emoji: "ઇમોજી",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO તારીખ અને સમય",
      date: "ISO તારીખ",
      time: "ISO સમય",
      duration: "ISO અવધિ",
      ipv4: "IPv4 એડ્રેસ",
      ipv6: "IPv6 એડ્રેસ",
      mac: "MAC એડ્રેસ",
      cidrv4: "IPv4 શ્રેણી",
      cidrv6: "IPv6 શ્રેણી",
      base64: "base64-એન્કોડેડ સ્ટ્રિંગ",
      base64url: "base64url-એન્કોડેડ સ્ટ્રિંગ",
      json_string: "JSON સ્ટ્રિંગ",
      e164: "E.164 નંબર",
      credit_card: "ક્રેડિટ કાર્ડ નંબર",
      currency_code: "ચલણ કોડ",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "ઇનપુટ"
    };
    const TypeDictionary = {
      nan: "NaN"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          return `અમાન્ય ઇનપુટ: અપેક્ષિત ${expected}, પ્રાપ્ત ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `અમાન્ય ઇનપુટ: અપેક્ષિત ${stringifyPrimitive(issue2.values[0])}`;
          return `અમાન્ય વિકલ્પ: ${joinValues(issue2.values, " | ")} માધ્યમથી એક અપેક્ષિત`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `ખૂબ મોટું: ${issue2.origin ?? "મૂલ્ય"} ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "એલિમેન્ટ"} હોવા જોઈએ`;
          return `ખૂબ મોટું: ${issue2.origin ?? "મૂલ્ય"} ${adj}${issue2.maximum.toString()} હોવું જોઈએ`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `ખૂબ નાનું: ${issue2.origin} ${adj}${issue2.minimum.toString()} ${sizing.unit} હોવા જોઈએ`;
          }
          return `ખૂબ નાનું: ${issue2.origin} ${adj}${issue2.minimum.toString()} હોવું જોઈએ`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `અમાન્ય સ્ટ્રિંગ: "${_issue.prefix}" થી શરૂ થવું જોઈએ`;
          }
          if (_issue.format === "ends_with")
            return `અમાન્ય સ્ટ્રિંગ: "${_issue.suffix}" પર સમાપ્ત થવું જોઈએ`;
          if (_issue.format === "includes")
            return `અમાન્ય સ્ટ્રિંગ: "${_issue.includes}" શામેલ હોવું જોઈએ`;
          if (_issue.format === "regex")
            return `અમાન્ય સ્ટ્રિંગ: પેટર્ન ${_issue.pattern} સાથે મેળ ખાવું જોઈએ`;
          return `અમાન્ય ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `અમાન્ય નંબર: ${issue2.divisor} નો ગુણાંક હોવો જોઈએ`;
        case "unrecognized_keys":
          return `ઓળખી શકાતા નહીં તે કી${issue2.keys.length > 1 ? "ઓ" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `${issue2.origin} માં અમાન્ય કી`;
        case "invalid_union":
          if (issue2.options && Array.isArray(issue2.options) && issue2.options.length > 0) {
            const opts = issue2.options.map((o) => `'${o}'`).join(" | ");
            return `અમાન્ય ડિસ્ક્રિમિનેટર મૂલ્ય. અપેક્ષિત ${opts}`;
          }
          return "અમાન્ય ઇનપુટ";
        case "invalid_element":
          return `${issue2.origin} માં અમાન્ય મૂલ્ય`;
        default:
          return "અમાન્ય ઇનપુટ";
      }
    };
  };
  var init_gu = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/he.js
  function he_default() {
    return {
      localeError: error20()
    };
  }
  var error20 = () => {
    const TypeNames = {
      string: { label: "מחרוזת", gender: "f" },
      number: { label: "מספר", gender: "m" },
      boolean: { label: "ערך בוליאני", gender: "m" },
      bigint: { label: "BigInt", gender: "m" },
      date: { label: "תאריך", gender: "m" },
      array: { label: "מערך", gender: "m" },
      object: { label: "אובייקט", gender: "m" },
      null: { label: "ערך ריק (null)", gender: "m" },
      undefined: { label: "ערך לא מוגדר (undefined)", gender: "m" },
      symbol: { label: "סימבול (Symbol)", gender: "m" },
      function: { label: "פונקציה", gender: "f" },
      map: { label: "מפה (Map)", gender: "f" },
      set: { label: "קבוצה (Set)", gender: "f" },
      file: { label: "קובץ", gender: "m" },
      promise: { label: "Promise", gender: "m" },
      NaN: { label: "NaN", gender: "m" },
      unknown: { label: "ערך לא ידוע", gender: "m" },
      value: { label: "ערך", gender: "m" }
    };
    const Sizable = {
      string: { unit: "תווים", shortLabel: "קצר", longLabel: "ארוך" },
      file: { unit: "בייטים", shortLabel: "קטן", longLabel: "גדול" },
      array: { unit: "פריטים", shortLabel: "קטן", longLabel: "גדול" },
      set: { unit: "פריטים", shortLabel: "קטן", longLabel: "גדול" },
      number: { unit: "", shortLabel: "קטן", longLabel: "גדול" }
    };
    const typeEntry = (t) => t ? TypeNames[t] : undefined;
    const typeLabel = (t) => {
      const e = typeEntry(t);
      if (e)
        return e.label;
      return t ?? TypeNames.unknown.label;
    };
    const withDefinite = (t) => `ה${typeLabel(t)}`;
    const verbFor = (t) => {
      const e = typeEntry(t);
      const gender = e?.gender ?? "m";
      return gender === "f" ? "צריכה להיות" : "צריך להיות";
    };
    const getSizing = (origin) => {
      if (!origin)
        return null;
      return Sizable[origin] ?? null;
    };
    const FormatDictionary = {
      regex: { label: "קלט", gender: "m" },
      email: { label: "כתובת אימייל", gender: "f" },
      url: { label: "כתובת רשת", gender: "f" },
      emoji: { label: "אימוג'י", gender: "m" },
      uuid: { label: "UUID", gender: "m" },
      uuidv4: { label: "UUIDv4", gender: "m" },
      uuidv6: { label: "UUIDv6", gender: "m" },
      nanoid: { label: "nanoid", gender: "m" },
      guid: { label: "GUID", gender: "m" },
      cuid: { label: "cuid", gender: "m" },
      cuid2: { label: "cuid2", gender: "m" },
      ulid: { label: "ULID", gender: "m" },
      xid: { label: "XID", gender: "m" },
      ksuid: { label: "KSUID", gender: "m" },
      datetime: { label: "תאריך וזמן ISO", gender: "m" },
      date: { label: "תאריך ISO", gender: "m" },
      time: { label: "זמן ISO", gender: "m" },
      duration: { label: "משך זמן ISO", gender: "m" },
      ipv4: { label: "כתובת IPv4", gender: "f" },
      ipv6: { label: "כתובת IPv6", gender: "f" },
      mac: { label: "כתובת MAC", gender: "f" },
      cidrv4: { label: "טווח IPv4", gender: "m" },
      cidrv6: { label: "טווח IPv6", gender: "m" },
      base64: { label: "מחרוזת בבסיס 64", gender: "f" },
      base64url: { label: "מחרוזת בבסיס 64 לכתובות רשת", gender: "f" },
      json_string: { label: "מחרוזת JSON", gender: "f" },
      e164: { label: "מספר E.164", gender: "m" },
      credit_card: { label: "מספר כרטיס אשראי", gender: "m" },
      currency_code: { label: "קוד מטבע", gender: "m" },
      iban: { label: "IBAN", gender: "m" },
      jwt: { label: "JWT", gender: "m" },
      template_literal: { label: "קלט", gender: "m" },
      ends_with: { label: "קלט", gender: "m" },
      includes: { label: "קלט", gender: "m" },
      lowercase: { label: "קלט", gender: "m" },
      starts_with: { label: "קלט", gender: "m" },
      uppercase: { label: "קלט", gender: "m" }
    };
    const TypeDictionary = {
      nan: "NaN"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expectedKey = issue2.expected;
          const expected = TypeDictionary[expectedKey ?? ""] ?? typeLabel(expectedKey);
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? TypeNames[receivedType]?.label ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `קלט לא תקין: צריך להיות instanceof ${issue2.expected}, התקבל ${received}`;
          }
          return `קלט לא תקין: צריך להיות ${expected}, התקבל ${received}`;
        }
        case "invalid_value": {
          if (issue2.values.length === 1) {
            return `ערך לא תקין: הערך חייב להיות ${stringifyPrimitive(issue2.values[0])}`;
          }
          const stringified = issue2.values.map((v) => stringifyPrimitive(v));
          if (issue2.values.length === 2) {
            return `ערך לא תקין: האפשרויות המתאימות הן ${stringified[0]} או ${stringified[1]}`;
          }
          const lastValue = stringified[stringified.length - 1];
          const restValues = stringified.slice(0, -1).join(", ");
          return `ערך לא תקין: האפשרויות המתאימות הן ${restValues} או ${lastValue}`;
        }
        case "too_big": {
          const sizing = getSizing(issue2.origin);
          const subject = withDefinite(issue2.origin ?? "value");
          if (issue2.origin === "string") {
            return `${sizing?.longLabel ?? "ארוך"} מדי: ${subject} צריכה להכיל ${issue2.maximum.toString()} ${sizing?.unit ?? ""} ${issue2.inclusive ? "או פחות" : "לכל היותר"}`.trim();
          }
          if (issue2.origin === "number") {
            const comparison = issue2.inclusive ? `קטן או שווה ל-${issue2.maximum}` : `קטן מ-${issue2.maximum}`;
            return `גדול מדי: ${subject} צריך להיות ${comparison}`;
          }
          if (issue2.origin === "array" || issue2.origin === "set") {
            const verb = issue2.origin === "set" ? "צריכה" : "צריך";
            const comparison = issue2.inclusive ? `${issue2.maximum} ${sizing?.unit ?? ""} או פחות` : `פחות מ-${issue2.maximum} ${sizing?.unit ?? ""}`;
            return `גדול מדי: ${subject} ${verb} להכיל ${comparison}`.trim();
          }
          const adj = issue2.inclusive ? "<=" : "<";
          const be = verbFor(issue2.origin ?? "value");
          if (sizing?.unit) {
            return `${sizing.longLabel} מדי: ${subject} ${be} ${adj}${issue2.maximum.toString()} ${sizing.unit}`;
          }
          return `${sizing?.longLabel ?? "גדול"} מדי: ${subject} ${be} ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const sizing = getSizing(issue2.origin);
          const subject = withDefinite(issue2.origin ?? "value");
          if (issue2.origin === "string") {
            return `${sizing?.shortLabel ?? "קצר"} מדי: ${subject} צריכה להכיל ${issue2.minimum.toString()} ${sizing?.unit ?? ""} ${issue2.inclusive ? "או יותר" : "לפחות"}`.trim();
          }
          if (issue2.origin === "number") {
            const comparison = issue2.inclusive ? `גדול או שווה ל-${issue2.minimum}` : `גדול מ-${issue2.minimum}`;
            return `קטן מדי: ${subject} צריך להיות ${comparison}`;
          }
          if (issue2.origin === "array" || issue2.origin === "set") {
            const verb = issue2.origin === "set" ? "צריכה" : "צריך";
            if (issue2.minimum === 1 && issue2.inclusive) {
              const singularPhrase = issue2.origin === "set" ? "לפחות פריט אחד" : "לפחות פריט אחד";
              return `קטן מדי: ${subject} ${verb} להכיל ${singularPhrase}`;
            }
            const comparison = issue2.inclusive ? `${issue2.minimum} ${sizing?.unit ?? ""} או יותר` : `יותר מ-${issue2.minimum} ${sizing?.unit ?? ""}`;
            return `קטן מדי: ${subject} ${verb} להכיל ${comparison}`.trim();
          }
          const adj = issue2.inclusive ? ">=" : ">";
          const be = verbFor(issue2.origin ?? "value");
          if (sizing?.unit) {
            return `${sizing.shortLabel} מדי: ${subject} ${be} ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `${sizing?.shortLabel ?? "קטן"} מדי: ${subject} ${be} ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `המחרוזת חייבת להתחיל ב "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `המחרוזת חייבת להסתיים ב "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `המחרוזת חייבת לכלול "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `המחרוזת חייבת להתאים לתבנית ${_issue.pattern}`;
          const nounEntry = FormatDictionary[_issue.format];
          const noun = nounEntry?.label ?? _issue.format;
          const gender = nounEntry?.gender ?? "m";
          const adjective = gender === "f" ? "תקינה" : "תקין";
          return `${noun} לא ${adjective}`;
        }
        case "not_multiple_of":
          return `מספר לא תקין: חייב להיות מכפלה של ${issue2.divisor}`;
        case "unrecognized_keys":
          return `מפתח${issue2.keys.length > 1 ? "ות" : ""} לא מזוה${issue2.keys.length > 1 ? "ים" : "ה"}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key": {
          return `שדה לא תקין באובייקט`;
        }
        case "invalid_union":
          return "קלט לא תקין";
        case "invalid_element": {
          const place = withDefinite(issue2.origin ?? "array");
          return `ערך לא תקין ב${place}`;
        }
        default:
          return `קלט לא תקין`;
      }
    };
  };
  var init_he = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/hi.js
  function hi_default() {
    return {
      localeError: error21()
    };
  }
  var error21 = () => {
    const Sizable = {
      string: { unit: "अक्षर", verb: "रखने के लिए" },
      file: { unit: "बाइट्स", verb: "रखने के लिए" },
      array: { unit: "तत्व", verb: "रखने के लिए" },
      set: { unit: "तत्व", verb: "रखने के लिए" },
      map: { unit: "प्रविष्टियाँ", verb: "रखने के लिए" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "इनपुट",
      email: "ईमेल पता",
      url: "URL",
      emoji: "इमोजी",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO तिथि और समय",
      date: "ISO तिथि",
      time: "ISO समय",
      duration: "ISO अवधि",
      ipv4: "IPv4 पता",
      ipv6: "IPv6 पता",
      mac: "MAC पता",
      cidrv4: "IPv4 श्रेणी",
      cidrv6: "IPv6 श्रेणी",
      base64: "Base64-एन्कोडेड स्ट्रिंग",
      base64url: "Base64URL-एन्कोडेड स्ट्रिंग",
      json_string: "JSON स्ट्रिंग",
      e164: "E.164 संख्या",
      credit_card: "क्रेडिट कार्ड संख्या",
      currency_code: "मुद्रा कोड",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "इनपुट"
    };
    const TypeDictionary = {
      nan: "NaN"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          return `अमान्य इनपुट: अपेक्षित ${expected}, प्राप्त ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `अमान्य इनपुट: अपेक्षित ${stringifyPrimitive(issue2.values[0])}`;
          return `अमान्य विकल्प: अपेक्षित मानों में से एक ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `बहुत बड़ा: अपेक्षित था कि ${issue2.origin ?? "मान"} में ${adj}${issue2.maximum} ${sizing.unit} हों`;
          return `बहुत बड़ा: अपेक्षित था कि ${issue2.origin ?? "मान"} ${adj}${issue2.maximum} हो`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `बहुत छोटा: अपेक्षित था कि ${issue2.origin} में ${adj}${issue2.minimum} ${sizing.unit} हों`;
          return `बहुत छोटा: अपेक्षित था कि ${issue2.origin} ${adj}${issue2.minimum} हो`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `अमान्य स्ट्रिंग: "${_issue.prefix}" से शुरू होना चाहिए`;
          if (_issue.format === "ends_with")
            return `अमान्य स्ट्रिंग: "${_issue.suffix}" पर समाप्त होना चाहिए`;
          if (_issue.format === "includes")
            return `अमान्य स्ट्रिंग: इसमें "${_issue.includes}" शामिल होना चाहिए`;
          if (_issue.format === "regex")
            return `अमान्य स्ट्रिंग: पैटर्न ${_issue.pattern} से मेल खाना चाहिए`;
          return `अमान्य ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `अमान्य संख्या: यह ${issue2.divisor} का गुणज होना चाहिए`;
        case "unrecognized_keys":
          return `अपरिचित कुंजी${issue2.keys.length > 1 ? "याँ" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `अमान्य कुंजी: ${issue2.origin} में`;
        case "invalid_union":
          if (issue2.options && Array.isArray(issue2.options) && issue2.options.length > 0) {
            const opts = issue2.options.map((o) => `'${o}'`).join(" | ");
            return `अमान्य डिस्क्रिमिनेटर मान: अपेक्षित ${opts}`;
          }
          return "अमान्य इनपुट";
        case "invalid_element":
          return `अमान्य मान: ${issue2.origin} में`;
        default:
          return `अमान्य इनपुट`;
      }
    };
  };
  var init_hi = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/hr.js
  function hr_default() {
    return {
      localeError: error22()
    };
  }
  var error22 = () => {
    const Sizable = {
      string: { unit: "znakova", verb: "imati" },
      file: { unit: "bajtova", verb: "imati" },
      array: { unit: "stavki", verb: "imati" },
      set: { unit: "stavki", verb: "imati" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "unos",
      email: "email adresa",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO datum i vrijeme",
      date: "ISO datum",
      time: "ISO vrijeme",
      duration: "ISO trajanje",
      ipv4: "IPv4 adresa",
      ipv6: "IPv6 adresa",
      mac: "MAC adresa",
      cidrv4: "IPv4 raspon",
      cidrv6: "IPv6 raspon",
      base64: "base64 kodirani tekst",
      base64url: "base64url kodirani tekst",
      json_string: "JSON tekst",
      e164: "E.164 broj",
      credit_card: "broj kreditne kartice",
      currency_code: "kod valute",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "unos"
    };
    const TypeDictionary = {
      nan: "NaN",
      string: "tekst",
      number: "broj",
      boolean: "boolean",
      array: "niz",
      object: "objekt",
      set: "skup",
      file: "datoteka",
      date: "datum",
      bigint: "bigint",
      symbol: "simbol",
      undefined: "undefined",
      null: "null",
      function: "funkcija",
      map: "mapa"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Neispravan unos: očekuje se instanceof ${issue2.expected}, a primljeno je ${received}`;
          }
          return `Neispravan unos: očekuje se ${expected}, a primljeno je ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Neispravna vrijednost: očekivano ${stringifyPrimitive(issue2.values[0])}`;
          return `Neispravna opcija: očekivano jedno od ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          const origin = TypeDictionary[issue2.origin] ?? issue2.origin;
          if (sizing)
            return `Preveliko: očekivano da ${origin ?? "vrijednost"} ima ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elemenata"}`;
          return `Preveliko: očekivano da ${origin ?? "vrijednost"} bude ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          const origin = TypeDictionary[issue2.origin] ?? issue2.origin;
          if (sizing) {
            return `Premalo: očekivano da ${origin} ima ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `Premalo: očekivano da ${origin} bude ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Neispravan tekst: mora započinjati s "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `Neispravan tekst: mora završavati s "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Neispravan tekst: mora sadržavati "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Neispravan tekst: mora odgovarati uzorku ${_issue.pattern}`;
          return `Neispravna ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Neispravan broj: mora biti višekratnik od ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Neprepoznat${issue2.keys.length > 1 ? "i ključevi" : " ključ"}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Neispravan ključ u ${TypeDictionary[issue2.origin] ?? issue2.origin}`;
        case "invalid_union":
          return "Neispravan unos";
        case "invalid_element":
          return `Neispravna vrijednost u ${TypeDictionary[issue2.origin] ?? issue2.origin}`;
        default:
          return `Neispravan unos`;
      }
    };
  };
  var init_hr = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/hu.js
  function hu_default() {
    return {
      localeError: error23()
    };
  }
  var error23 = () => {
    const Sizable = {
      string: { unit: "karakter", verb: "legyen" },
      file: { unit: "byte", verb: "legyen" },
      array: { unit: "elem", verb: "legyen" },
      set: { unit: "elem", verb: "legyen" },
      map: { unit: "elem", verb: "legyen" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "bemenet",
      email: "email cím",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO időbélyeg",
      date: "ISO dátum",
      time: "ISO idő",
      duration: "ISO időintervallum",
      ipv4: "IPv4 cím",
      ipv6: "IPv6 cím",
      mac: "MAC cím",
      cidrv4: "IPv4 tartomány",
      cidrv6: "IPv6 tartomány",
      base64: "base64-kódolt string",
      base64url: "base64url-kódolt string",
      json_string: "JSON string",
      e164: "E.164 szám",
      credit_card: "hitelkártyaszám",
      currency_code: "pénznemkód",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "bemenet"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "szám",
      array: "tömb"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Érvénytelen bemenet: a várt érték instanceof ${issue2.expected}, a kapott érték ${received}`;
          }
          return `Érvénytelen bemenet: a várt érték ${expected}, a kapott érték ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Érvénytelen bemenet: a várt érték ${stringifyPrimitive(issue2.values[0])}`;
          return `Érvénytelen opció: valamelyik érték várt ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Túl nagy: ${issue2.origin ?? "érték"} mérete túl nagy ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elem"}`;
          return `Túl nagy: a bemeneti érték ${issue2.origin ?? "érték"} túl nagy: ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Túl kicsi: a bemeneti érték ${issue2.origin} mérete túl kicsi ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `Túl kicsi: a bemeneti érték ${issue2.origin} túl kicsi ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Érvénytelen string: "${_issue.prefix}" értékkel kell kezdődnie`;
          if (_issue.format === "ends_with")
            return `Érvénytelen string: "${_issue.suffix}" értékkel kell végződnie`;
          if (_issue.format === "includes")
            return `Érvénytelen string: "${_issue.includes}" értéket kell tartalmaznia`;
          if (_issue.format === "regex")
            return `Érvénytelen string: ${_issue.pattern} mintának kell megfelelnie`;
          return `Érvénytelen ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Érvénytelen szám: ${issue2.divisor} többszörösének kell lennie`;
        case "unrecognized_keys":
          return `Ismeretlen kulcs${issue2.keys.length > 1 ? "s" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Érvénytelen kulcs ${issue2.origin}`;
        case "invalid_union":
          return "Érvénytelen bemenet";
        case "invalid_element":
          return `Érvénytelen érték: ${issue2.origin}`;
        default:
          return `Érvénytelen bemenet`;
      }
    };
  };
  var init_hu = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/hy.js
  function getArmenianPlural(count, one, many) {
    return Math.abs(count) === 1 ? one : many;
  }
  function withDefiniteArticle(word) {
    if (!word)
      return "";
    const vowels = ["ա", "ե", "ը", "ի", "ո", "ու", "օ"];
    const lastChar = word[word.length - 1];
    return word + (vowels.includes(lastChar) ? "ն" : "ը");
  }
  function hy_default() {
    return {
      localeError: error24()
    };
  }
  var error24 = () => {
    const Sizable = {
      string: {
        unit: {
          one: "նշան",
          many: "նշաններ"
        },
        verb: "ունենալ"
      },
      file: {
        unit: {
          one: "բայթ",
          many: "բայթեր"
        },
        verb: "ունենալ"
      },
      array: {
        unit: {
          one: "տարր",
          many: "տարրեր"
        },
        verb: "ունենալ"
      },
      set: {
        unit: {
          one: "տարր",
          many: "տարրեր"
        },
        verb: "ունենալ"
      },
      map: {
        unit: {
          one: "տարր",
          many: "տարրեր"
        },
        verb: "ունենալ"
      }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "մուտք",
      email: "էլ. հասցե",
      url: "URL",
      emoji: "էմոջի",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO ամսաթիվ և ժամ",
      date: "ISO ամսաթիվ",
      time: "ISO ժամ",
      duration: "ISO տևողություն",
      ipv4: "IPv4 հասցե",
      ipv6: "IPv6 հասցե",
      mac: "MAC հասցե",
      cidrv4: "IPv4 միջակայք",
      cidrv6: "IPv6 միջակայք",
      base64: "base64 ձևաչափով տող",
      base64url: "base64url ձևաչափով տող",
      json_string: "JSON տող",
      e164: "E.164 համար",
      credit_card: "կրեդիտ քարտի համար",
      currency_code: "արժույթի կոդ",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "մուտք"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "թիվ",
      array: "զանգված"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Սխալ մուտքագրում․ սպասվում էր instanceof ${issue2.expected}, ստացվել է ${received}`;
          }
          return `Սխալ մուտքագրում․ սպասվում էր ${expected}, ստացվել է ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Սխալ մուտքագրում․ սպասվում էր ${stringifyPrimitive(issue2.values[1])}`;
          return `Սխալ տարբերակ․ սպասվում էր հետևյալներից մեկը՝ ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            const maxValue = Number(issue2.maximum);
            const unit = getArmenianPlural(maxValue, sizing.unit.one, sizing.unit.many);
            return `Չափազանց մեծ արժեք․ սպասվում է, որ ${withDefiniteArticle(issue2.origin ?? "արժեք")} կունենա ${adj}${issue2.maximum.toString()} ${unit}`;
          }
          return `Չափազանց մեծ արժեք․ սպասվում է, որ ${withDefiniteArticle(issue2.origin ?? "արժեք")} լինի ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            const minValue = Number(issue2.minimum);
            const unit = getArmenianPlural(minValue, sizing.unit.one, sizing.unit.many);
            return `Չափազանց փոքր արժեք․ սպասվում է, որ ${withDefiniteArticle(issue2.origin)} կունենա ${adj}${issue2.minimum.toString()} ${unit}`;
          }
          return `Չափազանց փոքր արժեք․ սպասվում է, որ ${withDefiniteArticle(issue2.origin)} լինի ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Սխալ տող․ պետք է սկսվի "${_issue.prefix}"-ով`;
          if (_issue.format === "ends_with")
            return `Սխալ տող․ պետք է ավարտվի "${_issue.suffix}"-ով`;
          if (_issue.format === "includes")
            return `Սխալ տող․ պետք է պարունակի "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Սխալ տող․ պետք է համապատասխանի ${_issue.pattern} ձևաչափին`;
          return `Սխալ ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Սխալ թիվ․ պետք է բազմապատիկ լինի ${issue2.divisor}-ի`;
        case "unrecognized_keys":
          return `Չճանաչված բանալի${issue2.keys.length > 1 ? "ներ" : ""}. ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Սխալ բանալի ${withDefiniteArticle(issue2.origin)}-ում`;
        case "invalid_union":
          return "Սխալ մուտքագրում";
        case "invalid_element":
          return `Սխալ արժեք ${withDefiniteArticle(issue2.origin)}-ում`;
        default:
          return `Սխալ մուտքագրում`;
      }
    };
  };
  var init_hy = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/id.js
  function id_default() {
    return {
      localeError: error25()
    };
  }
  var error25 = () => {
    const Sizable = {
      string: { unit: "karakter", verb: "memiliki" },
      file: { unit: "byte", verb: "memiliki" },
      array: { unit: "item", verb: "memiliki" },
      set: { unit: "item", verb: "memiliki" },
      map: { unit: "item", verb: "memiliki" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "input",
      email: "alamat email",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "tanggal dan waktu format ISO",
      date: "tanggal format ISO",
      time: "jam format ISO",
      duration: "durasi format ISO",
      ipv4: "alamat IPv4",
      ipv6: "alamat IPv6",
      mac: "alamat MAC",
      cidrv4: "rentang alamat IPv4",
      cidrv6: "rentang alamat IPv6",
      base64: "string dengan enkode base64",
      base64url: "string dengan enkode base64url",
      json_string: "string JSON",
      e164: "angka E.164",
      credit_card: "nomor kartu kredit",
      currency_code: "kode mata uang",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "input"
    };
    const TypeDictionary = {
      nan: "NaN"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Input tidak valid: diharapkan instanceof ${issue2.expected}, diterima ${received}`;
          }
          return `Input tidak valid: diharapkan ${expected}, diterima ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Input tidak valid: diharapkan ${stringifyPrimitive(issue2.values[0])}`;
          return `Pilihan tidak valid: diharapkan salah satu dari ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Terlalu besar: diharapkan ${issue2.origin ?? "value"} memiliki ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elemen"}`;
          return `Terlalu besar: diharapkan ${issue2.origin ?? "value"} menjadi ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Terlalu kecil: diharapkan ${issue2.origin} memiliki ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `Terlalu kecil: diharapkan ${issue2.origin} menjadi ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `String tidak valid: harus dimulai dengan "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `String tidak valid: harus berakhir dengan "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `String tidak valid: harus menyertakan "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `String tidak valid: harus sesuai pola ${_issue.pattern}`;
          return `${FormatDictionary[_issue.format] ?? issue2.format} tidak valid`;
        }
        case "not_multiple_of":
          return `Angka tidak valid: harus kelipatan dari ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Kunci tidak dikenali ${issue2.keys.length > 1 ? "s" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Kunci tidak valid di ${issue2.origin}`;
        case "invalid_union":
          return "Input tidak valid";
        case "invalid_element":
          return `Nilai tidak valid di ${issue2.origin}`;
        default:
          return `Input tidak valid`;
      }
    };
  };
  var init_id = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/is.js
  function is_default() {
    return {
      localeError: error26()
    };
  }
  var error26 = () => {
    const Sizable = {
      string: { unit: "stafi", verb: "að hafa" },
      file: { unit: "bæti", verb: "að hafa" },
      array: { unit: "hluti", verb: "að hafa" },
      set: { unit: "hluti", verb: "að hafa" },
      map: { unit: "hluti", verb: "að hafa" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "gildi",
      email: "netfang",
      url: "vefslóð",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO dagsetning og tími",
      date: "ISO dagsetning",
      time: "ISO tími",
      duration: "ISO tímalengd",
      ipv4: "IPv4 address",
      ipv6: "IPv6 address",
      mac: "MAC address",
      cidrv4: "IPv4 range",
      cidrv6: "IPv6 range",
      base64: "base64-encoded strengur",
      base64url: "base64url-encoded strengur",
      json_string: "JSON strengur",
      e164: "E.164 tölugildi",
      credit_card: "kreditkortanúmer",
      currency_code: "gjaldmiðilskóði",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "gildi"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "númer",
      array: "fylki"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Rangt gildi: Þú slóst inn ${received} þar sem á að vera instanceof ${issue2.expected}`;
          }
          return `Rangt gildi: Þú slóst inn ${received} þar sem á að vera ${expected}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Rangt gildi: gert ráð fyrir ${stringifyPrimitive(issue2.values[0])}`;
          return `Ógilt val: má vera eitt af eftirfarandi ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Of stórt: gert er ráð fyrir að ${issue2.origin ?? "gildi"} hafi ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "hluti"}`;
          return `Of stórt: gert er ráð fyrir að ${issue2.origin ?? "gildi"} sé ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Of lítið: gert er ráð fyrir að ${issue2.origin} hafi ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `Of lítið: gert er ráð fyrir að ${issue2.origin} sé ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `Ógildur strengur: verður að byrja á "${_issue.prefix}"`;
          }
          if (_issue.format === "ends_with")
            return `Ógildur strengur: verður að enda á "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Ógildur strengur: verður að innihalda "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Ógildur strengur: verður að fylgja mynstri ${_issue.pattern}`;
          return `Rangt ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Röng tala: verður að vera margfeldi af ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Óþekkt ${issue2.keys.length > 1 ? "ir lyklar" : "ur lykill"}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Rangur lykill í ${issue2.origin}`;
        case "invalid_union":
          return "Rangt gildi";
        case "invalid_element":
          return `Rangt gildi í ${issue2.origin}`;
        default:
          return `Rangt gildi`;
      }
    };
  };
  var init_is = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/it.js
  function it_default() {
    return {
      localeError: error27()
    };
  }
  var error27 = () => {
    const Sizable = {
      string: { unit: "caratteri", verb: "avere" },
      file: { unit: "byte", verb: "avere" },
      array: { unit: "elementi", verb: "avere" },
      set: { unit: "elementi", verb: "avere" },
      map: { unit: "elementi", verb: "avere" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "input",
      email: "indirizzo email",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "data e ora ISO",
      date: "data ISO",
      time: "ora ISO",
      duration: "durata ISO",
      ipv4: "indirizzo IPv4",
      ipv6: "indirizzo IPv6",
      mac: "indirizzo MAC",
      cidrv4: "intervallo IPv4",
      cidrv6: "intervallo IPv6",
      base64: "stringa codificata in base64",
      base64url: "URL codificata in base64",
      json_string: "stringa JSON",
      e164: "numero E.164",
      credit_card: "numero di carta di credito",
      currency_code: "codice valuta",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "input"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "numero",
      array: "vettore"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Input non valido: atteso instanceof ${issue2.expected}, ricevuto ${received}`;
          }
          return `Input non valido: atteso ${expected}, ricevuto ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Input non valido: atteso ${stringifyPrimitive(issue2.values[0])}`;
          return `Opzione non valida: atteso uno tra ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Troppo grande: ${issue2.origin ?? "valore"} deve avere ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elementi"}`;
          return `Troppo grande: ${issue2.origin ?? "valore"} deve essere ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Troppo piccolo: ${issue2.origin} deve avere ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `Troppo piccolo: ${issue2.origin} deve essere ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Stringa non valida: deve iniziare con "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `Stringa non valida: deve terminare con "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Stringa non valida: deve includere "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Stringa non valida: deve corrispondere al pattern ${_issue.pattern}`;
          return `Input non valido: ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Numero non valido: deve essere un multiplo di ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Chiav${issue2.keys.length > 1 ? "i" : "e"} non riconosciut${issue2.keys.length > 1 ? "e" : "a"}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Chiave non valida in ${issue2.origin}`;
        case "invalid_union":
          return "Input non valido";
        case "invalid_element":
          return `Valore non valido in ${issue2.origin}`;
        default:
          return `Input non valido`;
      }
    };
  };
  var init_it = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/ja.js
  function ja_default() {
    return {
      localeError: error28()
    };
  }
  var error28 = () => {
    const Sizable = {
      string: { unit: "文字", verb: "である" },
      file: { unit: "バイト", verb: "である" },
      array: { unit: "要素", verb: "である" },
      set: { unit: "要素", verb: "である" },
      map: { unit: "要素", verb: "である" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "入力値",
      email: "メールアドレス",
      url: "URL",
      emoji: "絵文字",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO日時",
      date: "ISO日付",
      time: "ISO時刻",
      duration: "ISO期間",
      ipv4: "IPv4アドレス",
      ipv6: "IPv6アドレス",
      mac: "MACアドレス",
      cidrv4: "IPv4範囲",
      cidrv6: "IPv6範囲",
      base64: "base64エンコード文字列",
      base64url: "base64urlエンコード文字列",
      json_string: "JSON文字列",
      e164: "E.164番号",
      credit_card: "クレジットカード番号",
      currency_code: "通貨コード",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "入力値"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "数値",
      array: "配列"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `無効な入力: instanceof ${issue2.expected}が期待されましたが、${received}が入力されました`;
          }
          return `無効な入力: ${expected}が期待されましたが、${received}が入力されました`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `無効な入力: ${stringifyPrimitive(issue2.values[0])}が期待されました`;
          return `無効な選択: ${joinValues(issue2.values, "、")}のいずれかである必要があります`;
        case "too_big": {
          const adj = issue2.inclusive ? "以下である" : "より小さい";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `大きすぎる値: ${issue2.origin ?? "値"}は${issue2.maximum.toString()}${sizing.unit ?? "要素"}${adj}必要があります`;
          return `大きすぎる値: ${issue2.origin ?? "値"}は${issue2.maximum.toString()}${adj}必要があります`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? "以上である" : "より大きい";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `小さすぎる値: ${issue2.origin}は${issue2.minimum.toString()}${sizing.unit}${adj}必要があります`;
          return `小さすぎる値: ${issue2.origin}は${issue2.minimum.toString()}${adj}必要があります`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `無効な文字列: "${_issue.prefix}"で始まる必要があります`;
          if (_issue.format === "ends_with")
            return `無効な文字列: "${_issue.suffix}"で終わる必要があります`;
          if (_issue.format === "includes")
            return `無効な文字列: "${_issue.includes}"を含む必要があります`;
          if (_issue.format === "regex")
            return `無効な文字列: パターン${_issue.pattern}に一致する必要があります`;
          return `無効な${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `無効な数値: ${issue2.divisor}の倍数である必要があります`;
        case "unrecognized_keys":
          return `認識されていないキー${issue2.keys.length > 1 ? "群" : ""}: ${joinValues(issue2.keys, "、")}`;
        case "invalid_key":
          return `${issue2.origin}内の無効なキー`;
        case "invalid_union":
          return "無効な入力";
        case "invalid_element":
          return `${issue2.origin}内の無効な値`;
        default:
          return `無効な入力`;
      }
    };
  };
  var init_ja = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/ka.js
  function ka_default() {
    return {
      localeError: error29()
    };
  }
  var error29 = () => {
    const Sizable = {
      string: { unit: "სიმბოლო", verb: "უნდა შეიცავდეს" },
      file: { unit: "ბაიტი", verb: "უნდა შეიცავდეს" },
      array: { unit: "ელემენტი", verb: "უნდა შეიცავდეს" },
      set: { unit: "ელემენტი", verb: "უნდა შეიცავდეს" },
      map: { unit: "ელემენტი", verb: "უნდა შეიცავდეს" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "შეყვანა",
      email: "ელ-ფოსტის მისამართი",
      url: "URL",
      emoji: "ემოჯი",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "თარიღი-დრო",
      date: "თარიღი",
      time: "დრო",
      duration: "ხანგრძლივობა",
      ipv4: "IPv4 მისამართი",
      ipv6: "IPv6 მისამართი",
      mac: "MAC მისამართი",
      cidrv4: "IPv4 დიაპაზონი",
      cidrv6: "IPv6 დიაპაზონი",
      base64: "base64-კოდირებული ველი",
      base64url: "base64url-კოდირებული ველი",
      json_string: "JSON ველი",
      e164: "E.164 ნომერი",
      credit_card: "საკრედიტო ბარათის ნომერი",
      currency_code: "ვალუტის კოდი",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "შეყვანა"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "რიცხვი",
      string: "ველი",
      boolean: "ბულეანი",
      function: "ფუნქცია",
      array: "მასივი"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `არასწორი შეყვანა: მოსალოდნელი instanceof ${issue2.expected}, მიღებული ${received}`;
          }
          return `არასწორი შეყვანა: მოსალოდნელი ${expected}, მიღებული ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `არასწორი შეყვანა: მოსალოდნელი ${stringifyPrimitive(issue2.values[0])}`;
          return `არასწორი ვარიანტი: მოსალოდნელია ერთ-ერთი ${joinValues(issue2.values, "|")}-დან`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `ზედმეტად დიდი: მოსალოდნელი ${issue2.origin ?? "მნიშვნელობა"} ${sizing.verb} ${adj}${issue2.maximum.toString()} ${sizing.unit}`;
          return `ზედმეტად დიდი: მოსალოდნელი ${issue2.origin ?? "მნიშვნელობა"} იყოს ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `ზედმეტად პატარა: მოსალოდნელი ${issue2.origin} ${sizing.verb} ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `ზედმეტად პატარა: მოსალოდნელი ${issue2.origin} იყოს ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `არასწორი ველი: უნდა იწყებოდეს "${_issue.prefix}"-ით`;
          }
          if (_issue.format === "ends_with")
            return `არასწორი ველი: უნდა მთავრდებოდეს "${_issue.suffix}"-ით`;
          if (_issue.format === "includes")
            return `არასწორი ველი: უნდა შეიცავდეს "${_issue.includes}"-ს`;
          if (_issue.format === "regex")
            return `არასწორი ველი: უნდა შეესაბამებოდეს შაბლონს ${_issue.pattern}`;
          return `არასწორი ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `არასწორი რიცხვი: უნდა იყოს ${issue2.divisor}-ის ჯერადი`;
        case "unrecognized_keys":
          return `უცნობი გასაღებ${issue2.keys.length > 1 ? "ები" : "ი"}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `არასწორი გასაღები ${issue2.origin}-ში`;
        case "invalid_union":
          return "არასწორი შეყვანა";
        case "invalid_element":
          return `არასწორი მნიშვნელობა ${issue2.origin}-ში`;
        default:
          return `არასწორი შეყვანა`;
      }
    };
  };
  var init_ka = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/km.js
  function km_default() {
    return {
      localeError: error30()
    };
  }
  var error30 = () => {
    const Sizable = {
      string: { unit: "តួអក្សរ", verb: "គួរមាន" },
      file: { unit: "បៃ", verb: "គួរមាន" },
      array: { unit: "ធាតុ", verb: "គួរមាន" },
      set: { unit: "ធាតុ", verb: "គួរមាន" },
      map: { unit: "ធាតុ", verb: "គួរមាន" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "ទិន្នន័យបញ្ចូល",
      email: "អាសយដ្ឋានអ៊ីមែល",
      url: "URL",
      emoji: "សញ្ញាអារម្មណ៍",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "កាលបរិច្ឆេទ និងម៉ោង ISO",
      date: "កាលបរិច្ឆេទ ISO",
      time: "ម៉ោង ISO",
      duration: "រយៈពេល ISO",
      ipv4: "អាសយដ្ឋាន IPv4",
      ipv6: "អាសយដ្ឋាន IPv6",
      mac: "អាសយដ្ឋាន MAC",
      cidrv4: "ដែនអាសយដ្ឋាន IPv4",
      cidrv6: "ដែនអាសយដ្ឋាន IPv6",
      base64: "ខ្សែអក្សរអ៊ិកូដ base64",
      base64url: "ខ្សែអក្សរអ៊ិកូដ base64url",
      json_string: "ខ្សែអក្សរ JSON",
      e164: "លេខ E.164",
      credit_card: "លេខប័ណ្ណឥណទាន",
      currency_code: "កូដរូបិយប័ណ្ណ",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "ទិន្នន័យបញ្ចូល"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "លេខ",
      array: "អារេ (Array)",
      null: "គ្មានតម្លៃ (null)"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `ទិន្នន័យបញ្ចូលមិនត្រឹមត្រូវ៖ ត្រូវការ instanceof ${issue2.expected} ប៉ុន្តែទទួលបាន ${received}`;
          }
          return `ទិន្នន័យបញ្ចូលមិនត្រឹមត្រូវ៖ ត្រូវការ ${expected} ប៉ុន្តែទទួលបាន ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `ទិន្នន័យបញ្ចូលមិនត្រឹមត្រូវ៖ ត្រូវការ ${stringifyPrimitive(issue2.values[0])}`;
          return `ជម្រើសមិនត្រឹមត្រូវ៖ ត្រូវជាមួយក្នុងចំណោម ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `ធំពេក៖ ត្រូវការ ${issue2.origin ?? "តម្លៃ"} ${adj} ${issue2.maximum.toString()} ${sizing.unit ?? "ធាតុ"}`;
          return `ធំពេក៖ ត្រូវការ ${issue2.origin ?? "តម្លៃ"} ${adj} ${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `តូចពេក៖ ត្រូវការ ${issue2.origin} ${adj} ${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `តូចពេក៖ ត្រូវការ ${issue2.origin} ${adj} ${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `ខ្សែអក្សរមិនត្រឹមត្រូវ៖ ត្រូវចាប់ផ្តើមដោយ "${_issue.prefix}"`;
          }
          if (_issue.format === "ends_with")
            return `ខ្សែអក្សរមិនត្រឹមត្រូវ៖ ត្រូវបញ្ចប់ដោយ "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `ខ្សែអក្សរមិនត្រឹមត្រូវ៖ ត្រូវមាន "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `ខ្សែអក្សរមិនត្រឹមត្រូវ៖ ត្រូវតែផ្គូផ្គងនឹងទម្រង់ដែលបានកំណត់ ${_issue.pattern}`;
          return `មិនត្រឹមត្រូវ៖ ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `លេខមិនត្រឹមត្រូវ៖ ត្រូវតែជាពហុគុណនៃ ${issue2.divisor}`;
        case "unrecognized_keys":
          return `រកឃើញសោមិនស្គាល់៖ ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `សោមិនត្រឹមត្រូវនៅក្នុង ${issue2.origin}`;
        case "invalid_union":
          return `ទិន្នន័យមិនត្រឹមត្រូវ`;
        case "invalid_element":
          return `ទិន្នន័យមិនត្រឹមត្រូវនៅក្នុង ${issue2.origin}`;
        default:
          return `ទិន្នន័យមិនត្រឹមត្រូវ`;
      }
    };
  };
  var init_km = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/kh.js
  function kh_default() {
    return km_default();
  }
  var init_kh = __esm(() => {
    init_km();
  });

  // node_modules/zod/v4/locales/kn.js
  function kn_default() {
    return {
      localeError: error31()
    };
  }
  var error31 = () => {
    const Sizable = {
      string: { unit: "ಅಕ್ಷರಗಳು", verb: "ಹೊಂದಲು" },
      file: { unit: "ಬೈಟ್‌ಗಳು", verb: "ಹೊಂದಲು" },
      array: { unit: "ವಸ್ತುಗಳು", verb: "ಹೊಂದಲು" },
      set: { unit: "ವಸ್ತುಗಳು", verb: "ಹೊಂದಲು" },
      map: { unit: "entries", verb: "ಹೊಂದಲು" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "ಇನ್ಪುಟ್",
      email: "email ವಿಳಾಸ",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO ದಿನಾಂಕದ ಸಮಯ",
      date: "ISO ದಿನಾಂಕ",
      time: "ISO ಸಮಯ",
      duration: "ISO ಅವಧಿ",
      ipv4: "IPv4 ವಿಳಾಸ",
      ipv6: "IPv6 ವಿಳಾಸ",
      mac: "MAC ವಿಳಾಸ",
      cidrv4: "IPv4 ವ್ಯಾಪ್ತಿಯ",
      cidrv6: "IPv6 ವ್ಯಾಪ್ತಿಯ",
      base64: "base64-encodedಸ್ಟ್ರಿಂಗ್",
      base64url: "base64url-encodedಸ್ಟ್ರಿಂಗ್",
      json_string: "JSONಸ್ಟ್ರಿಂಗ್",
      e164: "E.164 ಸಂಖ್ಯೆ",
      credit_card: "ಕ್ರೆಡಿಟ್ ಕಾರ್ಡ್ ಸಂಖ್ಯೆ",
      currency_code: "ಕರೆನ್ಸಿ ಕೋಡ್",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "ಇನ್ಪುಟ್"
    };
    const TypeDictionary = {
      nan: "NaN"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          return `ಅಮಾನ್ಯ ಇನ್‌ಪುಟ್: ನಿರೀಕ್ಷಿಸಲಾಗಿದೆ ${expected}, ಸ್ವೀಕರಿಸಿದನು ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `ಅಮಾನ್ಯ ಇನ್‌ಪುಟ್: ನಿರೀಕ್ಷಿಸಲಾಗಿದೆ ${stringifyPrimitive(issue2.values[0])}`;
          return `ಅಮಾನ್ಯ ಆಯ್ಕೆ: ಇವುಗಳಲ್ಲಿ ಒಂದನ್ನು ನಿರೀಕ್ಷಿಸಲಾಗಿದೆ ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `ತುಂಬಾ ದೊಡ್ಡದು: ನಿರೀಕ್ಷಿಸಲಾಗಿದೆ ${issue2.origin ?? "value"} ಹೊಂದಲು ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "ಅಂಶಗಳು"}`;
          return `ತುಂಬಾ ದೊಡ್ಡದು: ನಿರೀಕ್ಷಿಸಲಾಗಿದೆ ${issue2.origin ?? "value"} ಎಂದು ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `ತುಂಬಾ ಚಿಕ್ಕದು: ನಿರೀಕ್ಷಿಸಲಾಗಿದೆ ${issue2.origin} ಹೊಂದಲು ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `ತುಂಬಾ ಚಿಕ್ಕದು: ನಿರೀಕ್ಷಿಸಲಾಗಿದೆ ${issue2.origin} ಎಂದು ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `ಅಮಾನ್ಯವಾದ ಸ್ಟ್ರಿಂಗ್: ಇದರೊಂದಿಗೆ ಪ್ರಾರಂಭಿಸಬೇಕು "${_issue.prefix}"`;
          }
          if (_issue.format === "ends_with")
            return `ಅಮಾನ್ಯವಾದ ಸ್ಟ್ರಿಂಗ್: ಇದರೊಂದಿಗೆ ಕೊನೆಗೊಳ್ಳಬೇಕು "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `ಅಮಾನ್ಯ ಸ್ಟ್ರಿಂಗ್: ಒಳಗೊಂಡಿರಬೇಕು "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `ಅಮಾನ್ಯವಾದ ಸ್ಟ್ರಿಂಗ್: ಮಾದರಿಗೆ ಹೊಂದಿಕೆಯಾಗಬೇಕು ${_issue.pattern}`;
          return `ಅಮಾನ್ಯ ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `ಅಮಾನ್ಯ ಸಂಖ್ಯೆ: ಬಹುಸಂಖ್ಯೆಯಾಗಿರಬೇಕು ${issue2.divisor}`;
        case "unrecognized_keys":
          return `ಗುರುತಿಸಲಾಗದ ಕೀ ${issue2.keys.length > 1 ? "s" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `ಅಮಾನ್ಯವಾದ ಕೀ ಇನ್ ${issue2.origin}`;
        case "invalid_union":
          if (issue2.options && Array.isArray(issue2.options) && issue2.options.length > 0) {
            const opts = issue2.options.map((o) => `'${o}'`).join(" | ");
            return `ಅಮಾನ್ಯ ತಾರತಮ್ಯ ಮೌಲ್ಯ. ನಿರೀಕ್ಷಿಸಲಾಗಿದೆ ${opts}`;
          }
          return "ಅಮಾನ್ಯ ಇನ್‌ಪುಟ್";
        case "invalid_element":
          return `ರಲ್ಲಿ ಅಮಾನ್ಯ ಮೌಲ್ಯ ${issue2.origin}`;
        default:
          return `ಅಮಾನ್ಯ ಇನ್‌ಪುಟ್`;
      }
    };
  };
  var init_kn = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/ko.js
  function ko_default() {
    return {
      localeError: error32()
    };
  }
  var error32 = () => {
    const Sizable = {
      string: { unit: "문자", verb: "to have" },
      file: { unit: "바이트", verb: "to have" },
      array: { unit: "개", verb: "to have" },
      set: { unit: "개", verb: "to have" },
      map: { unit: "개", verb: "to have" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "입력",
      email: "이메일 주소",
      url: "URL",
      emoji: "이모지",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO 날짜시간",
      date: "ISO 날짜",
      time: "ISO 시간",
      duration: "ISO 기간",
      ipv4: "IPv4 주소",
      ipv6: "IPv6 주소",
      mac: "MAC 주소",
      cidrv4: "IPv4 범위",
      cidrv6: "IPv6 범위",
      base64: "base64 인코딩 문자열",
      base64url: "base64url 인코딩 문자열",
      json_string: "JSON 문자열",
      e164: "E.164 번호",
      credit_card: "신용카드 번호",
      currency_code: "통화 코드",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "입력"
    };
    const TypeDictionary = {
      nan: "NaN"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `잘못된 입력: 예상 타입은 instanceof ${issue2.expected}, 받은 타입은 ${received}입니다`;
          }
          return `잘못된 입력: 예상 타입은 ${expected}, 받은 타입은 ${received}입니다`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `잘못된 입력: 값은 ${stringifyPrimitive(issue2.values[0])} 이어야 합니다`;
          return `잘못된 옵션: ${joinValues(issue2.values, "또는 ")} 중 하나여야 합니다`;
        case "too_big": {
          const adj = issue2.inclusive ? "이하" : "미만";
          const suffix = adj === "미만" ? "이어야 합니다" : "여야 합니다";
          const sizing = getSizing(issue2.origin);
          const unit = sizing?.unit ?? "요소";
          if (sizing)
            return `${issue2.origin ?? "값"}이 너무 큽니다: ${issue2.maximum.toString()}${unit} ${adj}${suffix}`;
          return `${issue2.origin ?? "값"}이 너무 큽니다: ${issue2.maximum.toString()} ${adj}${suffix}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? "이상" : "초과";
          const suffix = adj === "이상" ? "이어야 합니다" : "여야 합니다";
          const sizing = getSizing(issue2.origin);
          const unit = sizing?.unit ?? "요소";
          if (sizing) {
            return `${issue2.origin ?? "값"}이 너무 작습니다: ${issue2.minimum.toString()}${unit} ${adj}${suffix}`;
          }
          return `${issue2.origin ?? "값"}이 너무 작습니다: ${issue2.minimum.toString()} ${adj}${suffix}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `잘못된 문자열: "${_issue.prefix}"(으)로 시작해야 합니다`;
          }
          if (_issue.format === "ends_with")
            return `잘못된 문자열: "${_issue.suffix}"(으)로 끝나야 합니다`;
          if (_issue.format === "includes")
            return `잘못된 문자열: "${_issue.includes}"을(를) 포함해야 합니다`;
          if (_issue.format === "regex")
            return `잘못된 문자열: 정규식 ${_issue.pattern} 패턴과 일치해야 합니다`;
          return `잘못된 ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `잘못된 숫자: ${issue2.divisor}의 배수여야 합니다`;
        case "unrecognized_keys":
          return `인식할 수 없는 키: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `잘못된 키: ${issue2.origin}`;
        case "invalid_union":
          return `잘못된 입력`;
        case "invalid_element":
          return `잘못된 값: ${issue2.origin}`;
        default:
          return `잘못된 입력`;
      }
    };
  };
  var init_ko = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/lt.js
  function getUnitTypeFromNumber(number2) {
    const abs = Math.abs(number2);
    const last = abs % 10;
    const last2 = abs % 100;
    if (last2 >= 11 && last2 <= 19 || last === 0)
      return "many";
    if (last === 1)
      return "one";
    return "few";
  }
  function lt_default() {
    return {
      localeError: error33()
    };
  }
  var capitalizeFirstCharacter = (text) => {
    return text.charAt(0).toUpperCase() + text.slice(1);
  }, error33 = () => {
    const Sizable = {
      string: {
        unit: {
          one: "simbolis",
          few: "simboliai",
          many: "simbolių"
        },
        verb: {
          smaller: {
            inclusive: "turi būti ne ilgesnė kaip",
            notInclusive: "turi būti trumpesnė kaip"
          },
          bigger: {
            inclusive: "turi būti ne trumpesnė kaip",
            notInclusive: "turi būti ilgesnė kaip"
          }
        }
      },
      file: {
        unit: {
          one: "baitas",
          few: "baitai",
          many: "baitų"
        },
        verb: {
          smaller: {
            inclusive: "turi būti ne didesnis kaip",
            notInclusive: "turi būti mažesnis kaip"
          },
          bigger: {
            inclusive: "turi būti ne mažesnis kaip",
            notInclusive: "turi būti didesnis kaip"
          }
        }
      },
      array: {
        unit: {
          one: "elementą",
          few: "elementus",
          many: "elementų"
        },
        verb: {
          smaller: {
            inclusive: "turi turėti ne daugiau kaip",
            notInclusive: "turi turėti mažiau kaip"
          },
          bigger: {
            inclusive: "turi turėti ne mažiau kaip",
            notInclusive: "turi turėti daugiau kaip"
          }
        }
      },
      set: {
        unit: {
          one: "elementą",
          few: "elementus",
          many: "elementų"
        },
        verb: {
          smaller: {
            inclusive: "turi turėti ne daugiau kaip",
            notInclusive: "turi turėti mažiau kaip"
          },
          bigger: {
            inclusive: "turi turėti ne mažiau kaip",
            notInclusive: "turi turėti daugiau kaip"
          }
        }
      }
    };
    function getSizing(origin, unitType, inclusive, targetShouldBe) {
      const result = Sizable[origin] ?? null;
      if (result === null)
        return result;
      return {
        unit: result.unit[unitType],
        verb: result.verb[targetShouldBe][inclusive ? "inclusive" : "notInclusive"]
      };
    }
    const FormatDictionary = {
      regex: "įvestis",
      email: "el. pašto adresas",
      url: "URL",
      emoji: "jaustukas",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO data ir laikas",
      date: "ISO data",
      time: "ISO laikas",
      duration: "ISO trukmė",
      ipv4: "IPv4 adresas",
      ipv6: "IPv6 adresas",
      mac: "MAC adresas",
      cidrv4: "IPv4 tinklo prefiksas (CIDR)",
      cidrv6: "IPv6 tinklo prefiksas (CIDR)",
      base64: "base64 užkoduota eilutė",
      base64url: "base64url užkoduota eilutė",
      json_string: "JSON eilutė",
      e164: "E.164 numeris",
      credit_card: "kredito kortelės numeris",
      currency_code: "valiutos kodas",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "įvestis"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "skaičius",
      bigint: "sveikasis skaičius",
      string: "eilutė",
      boolean: "loginė reikšmė",
      undefined: "neapibrėžta reikšmė",
      function: "funkcija",
      symbol: "simbolis",
      array: "masyvas",
      object: "objektas",
      null: "nulinė reikšmė"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Gautas tipas ${received}, o tikėtasi - instanceof ${issue2.expected}`;
          }
          return `Gautas tipas ${received}, o tikėtasi - ${expected}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Privalo būti ${stringifyPrimitive(issue2.values[0])}`;
          return `Privalo būti vienas iš ${joinValues(issue2.values, "|")} pasirinkimų`;
        case "too_big": {
          const origin = TypeDictionary[issue2.origin] ?? issue2.origin;
          const sizing = getSizing(issue2.origin, getUnitTypeFromNumber(Number(issue2.maximum)), issue2.inclusive ?? false, "smaller");
          if (sizing?.verb)
            return `${capitalizeFirstCharacter(origin ?? issue2.origin ?? "reikšmė")} ${sizing.verb} ${issue2.maximum.toString()} ${sizing.unit ?? "elementų"}`;
          const adj = issue2.inclusive ? "ne didesnis kaip" : "mažesnis kaip";
          return `${capitalizeFirstCharacter(origin ?? issue2.origin ?? "reikšmė")} turi būti ${adj} ${issue2.maximum.toString()} ${sizing?.unit}`;
        }
        case "too_small": {
          const origin = TypeDictionary[issue2.origin] ?? issue2.origin;
          const sizing = getSizing(issue2.origin, getUnitTypeFromNumber(Number(issue2.minimum)), issue2.inclusive ?? false, "bigger");
          if (sizing?.verb)
            return `${capitalizeFirstCharacter(origin ?? issue2.origin ?? "reikšmė")} ${sizing.verb} ${issue2.minimum.toString()} ${sizing.unit ?? "elementų"}`;
          const adj = issue2.inclusive ? "ne mažesnis kaip" : "didesnis kaip";
          return `${capitalizeFirstCharacter(origin ?? issue2.origin ?? "reikšmė")} turi būti ${adj} ${issue2.minimum.toString()} ${sizing?.unit}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `Eilutė privalo prasidėti "${_issue.prefix}"`;
          }
          if (_issue.format === "ends_with")
            return `Eilutė privalo pasibaigti "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Eilutė privalo įtraukti "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Eilutė privalo atitikti ${_issue.pattern}`;
          return `Neteisingas ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Skaičius privalo būti ${issue2.divisor} kartotinis.`;
        case "unrecognized_keys":
          return `Neatpažint${issue2.keys.length > 1 ? "i" : "as"} rakt${issue2.keys.length > 1 ? "ai" : "as"}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return "Rastas klaidingas raktas";
        case "invalid_union":
          return "Klaidinga įvestis";
        case "invalid_element": {
          const origin = TypeDictionary[issue2.origin] ?? issue2.origin;
          return `${capitalizeFirstCharacter(origin ?? issue2.origin ?? "reikšmė")} turi klaidingą įvestį`;
        }
        default:
          return "Klaidinga įvestis";
      }
    };
  };
  var init_lt = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/mk.js
  function mk_default() {
    return {
      localeError: error34()
    };
  }
  var error34 = () => {
    const Sizable = {
      string: { unit: "знаци", verb: "да имаат" },
      file: { unit: "бајти", verb: "да имаат" },
      array: { unit: "ставки", verb: "да имаат" },
      set: { unit: "ставки", verb: "да имаат" },
      map: { unit: "ставки", verb: "да имаат" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "внес",
      email: "адреса на е-пошта",
      url: "URL",
      emoji: "емоџи",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO датум и време",
      date: "ISO датум",
      time: "ISO време",
      duration: "ISO времетраење",
      ipv4: "IPv4 адреса",
      ipv6: "IPv6 адреса",
      mac: "MAC адреса",
      cidrv4: "IPv4 опсег",
      cidrv6: "IPv6 опсег",
      base64: "base64-енкодирана низа",
      base64url: "base64url-енкодирана низа",
      json_string: "JSON низа",
      e164: "E.164 број",
      credit_card: "број на кредитна картичка",
      currency_code: "код на валута",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "внес"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "број",
      array: "низа"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Грешен внес: се очекува instanceof ${issue2.expected}, примено ${received}`;
          }
          return `Грешен внес: се очекува ${expected}, примено ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Invalid input: expected ${stringifyPrimitive(issue2.values[0])}`;
          return `Грешана опција: се очекува една ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Премногу голем: се очекува ${issue2.origin ?? "вредноста"} да има ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "елементи"}`;
          return `Премногу голем: се очекува ${issue2.origin ?? "вредноста"} да биде ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Премногу мал: се очекува ${issue2.origin} да има ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `Премногу мал: се очекува ${issue2.origin} да биде ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `Неважечка низа: мора да започнува со "${_issue.prefix}"`;
          }
          if (_issue.format === "ends_with")
            return `Неважечка низа: мора да завршува со "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Неважечка низа: мора да вклучува "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Неважечка низа: мора да одгоара на патернот ${_issue.pattern}`;
          return `Invalid ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Грешен број: мора да биде делив со ${issue2.divisor}`;
        case "unrecognized_keys":
          return `${issue2.keys.length > 1 ? "Непрепознаени клучеви" : "Непрепознаен клуч"}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Грешен клуч во ${issue2.origin}`;
        case "invalid_union":
          return "Грешен внес";
        case "invalid_element":
          return `Грешна вредност во ${issue2.origin}`;
        default:
          return `Грешен внес`;
      }
    };
  };
  var init_mk = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/ms.js
  function ms_default() {
    return {
      localeError: error35()
    };
  }
  var error35 = () => {
    const Sizable = {
      string: { unit: "aksara", verb: "mempunyai" },
      file: { unit: "bait", verb: "mempunyai" },
      array: { unit: "elemen", verb: "mempunyai" },
      set: { unit: "elemen", verb: "mempunyai" },
      map: { unit: "elemen", verb: "mempunyai" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "input",
      email: "alamat e-mel",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "tarikh masa ISO",
      date: "tarikh ISO",
      time: "masa ISO",
      duration: "tempoh ISO",
      ipv4: "alamat IPv4",
      ipv6: "alamat IPv6",
      mac: "alamat MAC",
      cidrv4: "julat IPv4",
      cidrv6: "julat IPv6",
      base64: "string dikodkan base64",
      base64url: "string dikodkan base64url",
      json_string: "string JSON",
      e164: "nombor E.164",
      credit_card: "nombor kad kredit",
      currency_code: "kod mata wang",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "input"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "nombor"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Input tidak sah: dijangka instanceof ${issue2.expected}, diterima ${received}`;
          }
          return `Input tidak sah: dijangka ${expected}, diterima ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Input tidak sah: dijangka ${stringifyPrimitive(issue2.values[0])}`;
          return `Pilihan tidak sah: dijangka salah satu daripada ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Terlalu besar: dijangka ${issue2.origin ?? "nilai"} ${sizing.verb} ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elemen"}`;
          return `Terlalu besar: dijangka ${issue2.origin ?? "nilai"} adalah ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Terlalu kecil: dijangka ${issue2.origin} ${sizing.verb} ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `Terlalu kecil: dijangka ${issue2.origin} adalah ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `String tidak sah: mesti bermula dengan "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `String tidak sah: mesti berakhir dengan "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `String tidak sah: mesti mengandungi "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `String tidak sah: mesti sepadan dengan corak ${_issue.pattern}`;
          return `${FormatDictionary[_issue.format] ?? issue2.format} tidak sah`;
        }
        case "not_multiple_of":
          return `Nombor tidak sah: perlu gandaan ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Kunci tidak dikenali: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Kunci tidak sah dalam ${issue2.origin}`;
        case "invalid_union":
          return "Input tidak sah";
        case "invalid_element":
          return `Nilai tidak sah dalam ${issue2.origin}`;
        default:
          return `Input tidak sah`;
      }
    };
  };
  var init_ms = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/ne.js
  function ne_default() {
    return {
      localeError: error36()
    };
  }
  var error36 = () => {
    const Sizable = {
      string: { unit: "अक्षर", verb: "हुनुपर्छ" },
      file: { unit: "बाइट", verb: "हुनुपर्छ" },
      array: { unit: "तत्व", verb: "हुनुपर्छ" },
      set: { unit: "तत्व", verb: "हुनुपर्छ" },
      map: { unit: "प्रविष्टि", verb: "हुनुपर्छ" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "इनपुट",
      email: "इमेल ठेगाना",
      url: "URL",
      emoji: "इमोजी",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO मिति र समय",
      date: "ISO मिति",
      time: "ISO समय",
      duration: "ISO अवधि",
      ipv4: "IPv4 ठेगाना",
      ipv6: "IPv6 ठेगाना",
      mac: "MAC ठेगाना",
      cidrv4: "IPv4 दायरा",
      cidrv6: "IPv6 दायरा",
      base64: "base64-इन्कोड गरिएको स्ट्रिङ",
      base64url: "base64url-इन्कोड गरिएको स्ट्रिङ",
      json_string: "JSON स्ट्रिङ",
      e164: "E.164 नम्बर",
      credit_card: "क्रेडिट कार्ड नम्बर",
      currency_code: "मुद्रा कोड",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "इनपुट"
    };
    const TypeDictionary = {
      nan: "NaN"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          return `अमान्य इनपुट: अपेक्षित ${expected}, प्राप्त ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `अमान्य इनपुट: अपेक्षित ${stringifyPrimitive(issue2.values[0])}`;
          return `अमान्य विकल्प: अपेक्षित मानहरू मध्ये एक ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `धेरै ठूलो: ${issue2.origin ?? "मान"} मा ${adj}${issue2.maximum.toString()} ${sizing.unit} ${sizing.verb}`;
          return `धेरै ठूलो: ${issue2.origin ?? "मान"} ${adj}${issue2.maximum.toString()} हुनुपर्छ`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `धेरै सानो: ${issue2.origin} मा ${adj}${issue2.minimum.toString()} ${sizing.unit} ${sizing.verb}`;
          return `धेरै सानो: ${issue2.origin} ${adj}${issue2.minimum.toString()} हुनुपर्छ`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `अमान्य स्ट्रिङ: "${_issue.prefix}" बाट सुरु हुनुपर्छ`;
          if (_issue.format === "ends_with")
            return `अमान्य स्ट्रिङ: "${_issue.suffix}" मा समाप्त हुनुपर्छ`;
          if (_issue.format === "includes")
            return `अमान्य स्ट्रिङ: "${_issue.includes}" समावेश हुनुपर्छ`;
          if (_issue.format === "regex")
            return `अमान्य स्ट्रिङ: ढाँचा ${_issue.pattern} सँग मेल खानुपर्छ`;
          return `अमान्य ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `अमान्य संख्या: ${issue2.divisor} को गुणज हुनुपर्छ`;
        case "unrecognized_keys":
          return `अपरिचित कुञ्जी${issue2.keys.length > 1 ? "हरू" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `अमान्य कुञ्जी: ${issue2.origin} मा`;
        case "invalid_union":
          if (issue2.options && Array.isArray(issue2.options) && issue2.options.length > 0) {
            const opts = issue2.options.map((o) => `'${o}'`).join(" | ");
            return `अमान्य डिस्क्रिमिनेटर मान: अपेक्षित ${opts}`;
          }
          return "अमान्य इनपुट";
        case "invalid_element":
          return `अमान्य मान: ${issue2.origin} मा`;
        default:
          return `अमान्य इनपुट`;
      }
    };
  };
  var init_ne = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/nl.js
  function nl_default() {
    return {
      localeError: error37()
    };
  }
  var error37 = () => {
    const Sizable = {
      string: { unit: "tekens", verb: "heeft" },
      file: { unit: "bytes", verb: "heeft" },
      array: { unit: "elementen", verb: "heeft" },
      set: { unit: "elementen", verb: "heeft" },
      map: { unit: "elementen", verb: "heeft" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "invoer",
      email: "emailadres",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO datum en tijd",
      date: "ISO datum",
      time: "ISO tijd",
      duration: "ISO duur",
      ipv4: "IPv4-adres",
      ipv6: "IPv6-adres",
      mac: "MAC-adres",
      cidrv4: "IPv4-bereik",
      cidrv6: "IPv6-bereik",
      base64: "base64-gecodeerde tekst",
      base64url: "base64 URL-gecodeerde tekst",
      json_string: "JSON string",
      e164: "E.164-nummer",
      credit_card: "creditcardnummer",
      currency_code: "valutacode",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "invoer"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "getal"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Ongeldige invoer: verwacht instanceof ${issue2.expected}, ontving ${received}`;
          }
          return `Ongeldige invoer: verwacht ${expected}, ontving ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Ongeldige invoer: verwacht ${stringifyPrimitive(issue2.values[0])}`;
          return `Ongeldige optie: verwacht één van ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          const longName = issue2.origin === "date" ? "laat" : issue2.origin === "string" ? "lang" : "groot";
          if (sizing)
            return `Te ${longName}: verwacht dat ${issue2.origin ?? "waarde"} ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elementen"} ${sizing.verb}`;
          return `Te ${longName}: verwacht dat ${issue2.origin ?? "waarde"} ${adj}${issue2.maximum.toString()} is`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          const shortName = issue2.origin === "date" ? "vroeg" : issue2.origin === "string" ? "kort" : "klein";
          if (sizing) {
            return `Te ${shortName}: verwacht dat ${issue2.origin} ${adj}${issue2.minimum.toString()} ${sizing.unit} ${sizing.verb}`;
          }
          return `Te ${shortName}: verwacht dat ${issue2.origin} ${adj}${issue2.minimum.toString()} is`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `Ongeldige tekst: moet met "${_issue.prefix}" beginnen`;
          }
          if (_issue.format === "ends_with")
            return `Ongeldige tekst: moet op "${_issue.suffix}" eindigen`;
          if (_issue.format === "includes")
            return `Ongeldige tekst: moet "${_issue.includes}" bevatten`;
          if (_issue.format === "regex")
            return `Ongeldige tekst: moet overeenkomen met patroon ${_issue.pattern}`;
          return `Ongeldig: ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Ongeldig getal: moet een veelvoud van ${issue2.divisor} zijn`;
        case "unrecognized_keys":
          return `Onbekende key${issue2.keys.length > 1 ? "s" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Ongeldige key in ${issue2.origin}`;
        case "invalid_union":
          return "Ongeldige invoer";
        case "invalid_element":
          return `Ongeldige waarde in ${issue2.origin}`;
        default:
          return `Ongeldige invoer`;
      }
    };
  };
  var init_nl = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/nn.js
  function nn_default() {
    return {
      localeError: error38()
    };
  }
  var error38 = () => {
    const Sizable = {
      string: { unit: "teikn", verb: "å ha" },
      file: { unit: "bytes", verb: "å ha" },
      array: { unit: "element", verb: "å innehalde" },
      set: { unit: "element", verb: "å innehalde" },
      map: { unit: "element", verb: "å innehalde" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "input",
      email: "e-postadresse",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO dato- og klokkeslett",
      date: "ISO-dato",
      time: "ISO-klokkeslett",
      duration: "ISO-varigheit",
      ipv4: "IPv4-adresse",
      ipv6: "IPv6-adresse",
      mac: "MAC-adresse",
      cidrv4: "IPv4-spekter",
      cidrv6: "IPv6-spekter",
      base64: "base64-enkoda streng",
      base64url: "base64url-enkoda streng",
      json_string: "JSON-streng",
      e164: "E.164-nummer",
      credit_card: "kredittkortnummer",
      currency_code: "valutakode",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "input"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "tal",
      array: "liste"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Ugyldig input: forventa instanceof ${issue2.expected}, fekk ${received}`;
          }
          return `Ugyldig input: forventa ${expected}, fekk ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Ugyldig verdi: forventa ${stringifyPrimitive(issue2.values[0])}`;
          return `Ugyldig val: forventa eitt av ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `For stor(t): forventa ${issue2.origin ?? "value"} til å ha ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "element"}`;
          return `For stor(t): forventa ${issue2.origin ?? "value"} til å ha ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `For lite(n): forventa ${issue2.origin} til å ha ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `For lite(n): forventa ${issue2.origin} til å ha ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Ugyldig streng: må starte med "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `Ugyldig streng: må slutte med "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Ugyldig streng: må innehalde "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Ugyldig streng: må matche mønsteret ${_issue.pattern}`;
          return `Ugyldig ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Ugyldig tal: må vere eit multiplum av ${issue2.divisor}`;
        case "unrecognized_keys":
          return `${issue2.keys.length > 1 ? "Ukjende nøklar" : "Ukjend nøkkel"}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Ugyldig nøkkel i ${issue2.origin}`;
        case "invalid_union":
          return "Ugyldig input";
        case "invalid_element":
          return `Ugyldig verdi i ${issue2.origin}`;
        default:
          return `Ugyldig input`;
      }
    };
  };
  var init_nn = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/no.js
  function no_default() {
    return {
      localeError: error39()
    };
  }
  var error39 = () => {
    const Sizable = {
      string: { unit: "tegn", verb: "å ha" },
      file: { unit: "bytes", verb: "å ha" },
      array: { unit: "elementer", verb: "å inneholde" },
      set: { unit: "elementer", verb: "å inneholde" },
      map: { unit: "elementer", verb: "å inneholde" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "input",
      email: "e-postadresse",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO dato- og klokkeslett",
      date: "ISO-dato",
      time: "ISO-klokkeslett",
      duration: "ISO-varighet",
      ipv4: "IPv4-adresse",
      ipv6: "IPv6-adresse",
      mac: "MAC-adresse",
      cidrv4: "IPv4-spekter",
      cidrv6: "IPv6-spekter",
      base64: "base64-enkodet streng",
      base64url: "base64url-enkodet streng",
      json_string: "JSON-streng",
      e164: "E.164-nummer",
      credit_card: "kredittkortnummer",
      currency_code: "valutakode",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "input"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "tall",
      array: "liste"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Ugyldig input: forventet instanceof ${issue2.expected}, fikk ${received}`;
          }
          return `Ugyldig input: forventet ${expected}, fikk ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Ugyldig verdi: forventet ${stringifyPrimitive(issue2.values[0])}`;
          return `Ugyldig valg: forventet en av ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `For stor(t): forventet ${issue2.origin ?? "value"} til å ha ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elementer"}`;
          return `For stor(t): forventet ${issue2.origin ?? "value"} til å ha ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `For lite(n): forventet ${issue2.origin} til å ha ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `For lite(n): forventet ${issue2.origin} til å ha ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Ugyldig streng: må starte med "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `Ugyldig streng: må ende med "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Ugyldig streng: må inneholde "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Ugyldig streng: må matche mønsteret ${_issue.pattern}`;
          return `Ugyldig ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Ugyldig tall: må være et multiplum av ${issue2.divisor}`;
        case "unrecognized_keys":
          return `${issue2.keys.length > 1 ? "Ukjente nøkler" : "Ukjent nøkkel"}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Ugyldig nøkkel i ${issue2.origin}`;
        case "invalid_union":
          return "Ugyldig input";
        case "invalid_element":
          return `Ugyldig verdi i ${issue2.origin}`;
        default:
          return `Ugyldig input`;
      }
    };
  };
  var init_no = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/ota.js
  function ota_default() {
    return {
      localeError: error40()
    };
  }
  var error40 = () => {
    const Sizable = {
      string: { unit: "harf", verb: "olmalıdır" },
      file: { unit: "bayt", verb: "olmalıdır" },
      array: { unit: "unsur", verb: "olmalıdır" },
      set: { unit: "unsur", verb: "olmalıdır" },
      map: { unit: "unsur", verb: "olmalıdır" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "giren",
      email: "epostagâh",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO hengâmı",
      date: "ISO tarihi",
      time: "ISO zamanı",
      duration: "ISO müddeti",
      ipv4: "IPv4 nişânı",
      ipv6: "IPv6 nişânı",
      mac: "MAC nişânı",
      cidrv4: "IPv4 menzili",
      cidrv6: "IPv6 menzili",
      base64: "base64-şifreli metin",
      base64url: "base64url-şifreli metin",
      json_string: "JSON metin",
      e164: "E.164 sayısı",
      credit_card: "i'tibâr kartı numarası",
      currency_code: "para birimi kodu",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "giren"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "numara",
      array: "saf",
      null: "gayb"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Fâsit giren: umulan instanceof ${issue2.expected}, alınan ${received}`;
          }
          return `Fâsit giren: umulan ${expected}, alınan ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Fâsit giren: umulan ${stringifyPrimitive(issue2.values[0])}`;
          return `Fâsit tercih: mûteberler ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Fazla büyük: ${issue2.origin ?? "value"}, ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elements"} sahip olmalıydı.`;
          return `Fazla büyük: ${issue2.origin ?? "value"}, ${adj}${issue2.maximum.toString()} olmalıydı.`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Fazla küçük: ${issue2.origin}, ${adj}${issue2.minimum.toString()} ${sizing.unit} sahip olmalıydı.`;
          }
          return `Fazla küçük: ${issue2.origin}, ${adj}${issue2.minimum.toString()} olmalıydı.`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Fâsit metin: "${_issue.prefix}" ile başlamalı.`;
          if (_issue.format === "ends_with")
            return `Fâsit metin: "${_issue.suffix}" ile bitmeli.`;
          if (_issue.format === "includes")
            return `Fâsit metin: "${_issue.includes}" ihtivâ etmeli.`;
          if (_issue.format === "regex")
            return `Fâsit metin: ${_issue.pattern} nakşına uymalı.`;
          return `Fâsit ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Fâsit sayı: ${issue2.divisor} katı olmalıydı.`;
        case "unrecognized_keys":
          return `Tanınmayan anahtar ${issue2.keys.length > 1 ? "s" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `${issue2.origin} için tanınmayan anahtar var.`;
        case "invalid_union":
          return "Giren tanınamadı.";
        case "invalid_element":
          return `${issue2.origin} için tanınmayan kıymet var.`;
        default:
          return `Kıymet tanınamadı.`;
      }
    };
  };
  var init_ota = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/ps.js
  function ps_default() {
    return {
      localeError: error41()
    };
  }
  var error41 = () => {
    const Sizable = {
      string: { unit: "توکي", verb: "ولري" },
      file: { unit: "بایټس", verb: "ولري" },
      array: { unit: "توکي", verb: "ولري" },
      set: { unit: "توکي", verb: "ولري" },
      map: { unit: "توکي", verb: "ولري" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "ورودي",
      email: "بریښنالیک",
      url: "یو آر ال",
      emoji: "ایموجي",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "نیټه او وخت",
      date: "نېټه",
      time: "وخت",
      duration: "موده",
      ipv4: "د IPv4 پته",
      ipv6: "د IPv6 پته",
      mac: "د MAC پته",
      cidrv4: "د IPv4 ساحه",
      cidrv6: "د IPv6 ساحه",
      base64: "base64-encoded متن",
      base64url: "base64url-encoded متن",
      json_string: "JSON متن",
      e164: "د E.164 شمېره",
      credit_card: "د کریډیټ کارت شمیره",
      currency_code: "د اسعارو کوډ",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "ورودي"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "عدد",
      array: "ارې"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `ناسم ورودي: باید instanceof ${issue2.expected} وای, مګر ${received} ترلاسه شو`;
          }
          return `ناسم ورودي: باید ${expected} وای, مګر ${received} ترلاسه شو`;
        }
        case "invalid_value":
          if (issue2.values.length === 1) {
            return `ناسم ورودي: باید ${stringifyPrimitive(issue2.values[0])} وای`;
          }
          return `ناسم انتخاب: باید یو له ${joinValues(issue2.values, "|")} څخه وای`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `ډیر لوی: ${issue2.origin ?? "ارزښت"} باید ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "عنصرونه"} ولري`;
          }
          return `ډیر لوی: ${issue2.origin ?? "ارزښت"} باید ${adj}${issue2.maximum.toString()} وي`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `ډیر کوچنی: ${issue2.origin} باید ${adj}${issue2.minimum.toString()} ${sizing.unit} ولري`;
          }
          return `ډیر کوچنی: ${issue2.origin} باید ${adj}${issue2.minimum.toString()} وي`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `ناسم متن: باید د "${_issue.prefix}" سره پیل شي`;
          }
          if (_issue.format === "ends_with") {
            return `ناسم متن: باید د "${_issue.suffix}" سره پای ته ورسيږي`;
          }
          if (_issue.format === "includes") {
            return `ناسم متن: باید "${_issue.includes}" ولري`;
          }
          if (_issue.format === "regex") {
            return `ناسم متن: باید د ${_issue.pattern} سره مطابقت ولري`;
          }
          return `${FormatDictionary[_issue.format] ?? issue2.format} ناسم دی`;
        }
        case "not_multiple_of":
          return `ناسم عدد: باید د ${issue2.divisor} مضرب وي`;
        case "unrecognized_keys":
          return `ناسم ${issue2.keys.length > 1 ? "کلیډونه" : "کلیډ"}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `ناسم کلیډ په ${issue2.origin} کې`;
        case "invalid_union":
          return `ناسمه ورودي`;
        case "invalid_element":
          return `ناسم عنصر په ${issue2.origin} کې`;
        default:
          return `ناسمه ورودي`;
      }
    };
  };
  var init_ps = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/pl.js
  function pl_default() {
    return {
      localeError: error42()
    };
  }
  var error42 = () => {
    const Sizable = {
      string: { unit: "znaków", verb: "mieć" },
      file: { unit: "bajtów", verb: "mieć" },
      array: { unit: "elementów", verb: "mieć" },
      set: { unit: "elementów", verb: "mieć" },
      map: { unit: "elementów", verb: "mieć" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "wyrażenie",
      email: "adres email",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "data i godzina w formacie ISO",
      date: "data w formacie ISO",
      time: "godzina w formacie ISO",
      duration: "czas trwania ISO",
      ipv4: "adres IPv4",
      ipv6: "adres IPv6",
      mac: "adres MAC",
      cidrv4: "zakres IPv4",
      cidrv6: "zakres IPv6",
      base64: "ciąg znaków zakodowany w formacie base64",
      base64url: "ciąg znaków zakodowany w formacie base64url",
      json_string: "ciąg znaków w formacie JSON",
      e164: "liczba E.164",
      credit_card: "numer karty kredytowej",
      currency_code: "kod waluty",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "wejście"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "liczba",
      array: "tablica"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Nieprawidłowe dane wejściowe: oczekiwano instanceof ${issue2.expected}, otrzymano ${received}`;
          }
          return `Nieprawidłowe dane wejściowe: oczekiwano ${expected}, otrzymano ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Nieprawidłowe dane wejściowe: oczekiwano ${stringifyPrimitive(issue2.values[0])}`;
          return `Nieprawidłowa opcja: oczekiwano jednej z wartości ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Za duża wartość: oczekiwano, że ${issue2.origin ?? "wartość"} będzie mieć ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elementów"}`;
          }
          return `Zbyt duż(y/a/e): oczekiwano, że ${issue2.origin ?? "wartość"} będzie wynosić ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Za mała wartość: oczekiwano, że ${issue2.origin ?? "wartość"} będzie mieć ${adj}${issue2.minimum.toString()} ${sizing.unit ?? "elementów"}`;
          }
          return `Zbyt mał(y/a/e): oczekiwano, że ${issue2.origin ?? "wartość"} będzie wynosić ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Nieprawidłowy ciąg znaków: musi zaczynać się od "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `Nieprawidłowy ciąg znaków: musi kończyć się na "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Nieprawidłowy ciąg znaków: musi zawierać "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Nieprawidłowy ciąg znaków: musi odpowiadać wzorcowi ${_issue.pattern}`;
          return `Nieprawidłow(y/a/e) ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Nieprawidłowa liczba: musi być wielokrotnością ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Nierozpoznane klucze${issue2.keys.length > 1 ? "s" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Nieprawidłowy klucz w ${issue2.origin}`;
        case "invalid_union":
          return "Nieprawidłowe dane wejściowe";
        case "invalid_element":
          return `Nieprawidłowa wartość w ${issue2.origin}`;
        default:
          return `Nieprawidłowe dane wejściowe`;
      }
    };
  };
  var init_pl = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/pt.js
  function pt_default() {
    return {
      localeError: error43()
    };
  }
  var error43 = () => {
    const Sizable = {
      string: { unit: "caracteres" },
      file: { unit: "bytes" },
      array: { unit: "elementos" },
      set: { unit: "elementos" },
      map: { unit: "entradas" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "a entrada",
      email: "o endereço de e-mail",
      url: "o URL",
      emoji: "o emoji",
      uuid: "o UUID",
      uuidv4: "o UUIDv4",
      uuidv6: "o UUIDv6",
      nanoid: "o nanoid",
      guid: "o GUID",
      cuid: "o cuid",
      cuid2: "o cuid2",
      ulid: "o ULID",
      xid: "o XID",
      ksuid: "o KSUID",
      datetime: "a data e hora ISO",
      date: "a data ISO",
      time: "a hora ISO",
      duration: "a duração ISO",
      ipv4: "o endereço IPv4",
      ipv6: "o endereço IPv6",
      mac: "o endereço MAC",
      cidrv4: "o intervalo de endereços IPv4",
      cidrv6: "o intervalo de endereços IPv6",
      base64: "o texto codificado em base64",
      base64url: "o texto codificado em base64url",
      json_string: "o texto JSON",
      e164: "o número E.164",
      credit_card: "o número de cartão de crédito",
      currency_code: "o código de moeda",
      iban: "o IBAN",
      jwt: "o JWT",
      template_literal: "a entrada"
    };
    const Gender = {
      masculine: { definite: "o", indefinite: "um" },
      feminine: { definite: "a", indefinite: "uma" }
    };
    const TypeDictionary = {
      string: { name: "texto", articles: Gender.masculine },
      number: { name: "número", articles: Gender.masculine },
      int: { name: "número inteiro", articles: Gender.masculine },
      boolean: { name: "valor booleano", articles: Gender.masculine },
      bigint: { name: "número bigint", articles: Gender.masculine },
      symbol: { name: "símbolo", articles: Gender.masculine },
      undefined: { name: 'valor "undefined"', articles: Gender.masculine },
      null: { name: 'valor "nulo"', articles: Gender.masculine },
      never: { name: 'valor "never"', articles: Gender.masculine },
      void: { name: 'valor "void"', articles: Gender.masculine },
      date: { name: "data", articles: Gender.feminine },
      array: { name: "vetor", articles: Gender.masculine },
      object: { name: "objeto", articles: Gender.masculine },
      tuple: { name: "tuplo", articles: Gender.masculine },
      record: { name: "registo", articles: Gender.masculine },
      map: { name: "mapa", articles: Gender.masculine },
      set: { name: "conjunto", articles: Gender.masculine },
      file: { name: "ficheiro", articles: Gender.masculine },
      nonoptional: { name: "valor não opcional", articles: Gender.masculine },
      nan: { name: 'valor "NaN"', articles: Gender.masculine },
      function: { name: "função", articles: Gender.feminine }
    };
    function translateOriginWithArticle(type, articleType) {
      const translatedValue = TypeDictionary[type] ?? { name: `valor "${type}"`, articles: Gender.masculine };
      return `${translatedValue.articles[articleType]} ${translatedValue.name}`;
    }
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = translateOriginWithArticle(issue2.expected, "indefinite");
          const receivedType = parsedType(issue2.input);
          const received = translateOriginWithArticle(receivedType, "indefinite");
          return `Entrada inválida: esperava ${expected}, recebeu ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Entrada inválida: esperava ${stringifyPrimitive(issue2.values[0])}`;
          return `Opção inválida: esperava uma das seguintes opções: ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Demasiado grande: esperava que ${translateOriginWithArticle(issue2.origin, "definite")} tivesse ${adj} ${issue2.maximum.toString()} ${sizing.unit ?? "elementos"}`;
          return `Demasiado grande: esperava que ${translateOriginWithArticle(issue2.origin, "definite")} fosse ${adj} ${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Demasiado pequeno: esperava que ${translateOriginWithArticle(issue2.origin, "definite")} tivesse ${adj} ${issue2.minimum.toString()} ${sizing.unit ?? "elementos"}`;
          }
          return `Demasiado pequeno: esperava que ${translateOriginWithArticle(issue2.origin, "definite")} fosse ${adj} ${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Texto inválido: deve começar por "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `Texto inválido: deve terminar em "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Texto inválido: deve incluir "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Texto inválido: deve corresponder ao padrão ${_issue.pattern}`;
          return `Formato d${FormatDictionary[_issue.format] ?? issue2.format} inválido`;
        }
        case "not_multiple_of":
          return `Número inválido: deve ser múltiplo de ${issue2.divisor}`;
        case "unrecognized_keys": {
          const plural = issue2.keys.length > 1 ? "s" : "";
          return `Chave${plural} inválida${plural}: ${joinValues(issue2.keys, ", ")}`;
        }
        case "invalid_key":
          return `Entrada inválida n${translateOriginWithArticle(issue2.origin, "definite")}`;
        case "invalid_union":
          if (issue2.options && Array.isArray(issue2.options) && issue2.options.length > 0) {
            const opts = issue2.options.map((o) => `'${o}'`).join(" | ");
            return `Valor de discriminação inválido. Esperava ${opts}`;
          }
          return "Entrada inválida";
        case "invalid_element":
          return `Entrada inválida n${translateOriginWithArticle(issue2.origin, "definite")}`;
        default:
          return `Entrada inválida`;
      }
    };
  };
  var init_pt = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/pt-BR.js
  function pt_BR_default() {
    return {
      localeError: error44()
    };
  }
  var error44 = () => {
    const Sizable = {
      string: { unit: "caracteres" },
      file: { unit: "bytes" },
      array: { unit: "elementos" },
      set: { unit: "elementos" },
      map: { unit: "entradas" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "a entrada",
      email: "o endereço de e-mail",
      url: "o URL",
      emoji: "o emoji",
      uuid: "o UUID",
      uuidv4: "o UUIDv4",
      uuidv6: "o UUIDv6",
      nanoid: "o nanoid",
      guid: "o GUID",
      cuid: "o cuid",
      cuid2: "o cuid2",
      ulid: "o ULID",
      xid: "o XID",
      ksuid: "o KSUID",
      datetime: "a data e hora ISO",
      date: "a data ISO",
      time: "a hora ISO",
      duration: "a duração ISO",
      ipv4: "o endereço IPv4",
      ipv6: "o endereço IPv6",
      mac: "o endereço MAC",
      cidrv4: "a faixa de endereços IPv4",
      cidrv6: "a faixa de endereços IPv6",
      base64: "o texto codificado em base64",
      base64url: "o texto codificado em base64url",
      json_string: "o texto JSON",
      e164: "o número E.164",
      credit_card: "o número de cartão de crédito",
      currency_code: "o código de moeda",
      iban: "o IBAN",
      jwt: "o JWT",
      template_literal: "a entrada"
    };
    const Gender = {
      masculine: { definite: "o", indefinite: "um" },
      feminine: { definite: "a", indefinite: "uma" }
    };
    const TypeDictionary = {
      string: { name: "texto", articles: Gender.masculine },
      number: { name: "número", articles: Gender.masculine },
      int: { name: "número inteiro", articles: Gender.masculine },
      boolean: { name: "valor booleano", articles: Gender.masculine },
      bigint: { name: "número bigint", articles: Gender.masculine },
      symbol: { name: "símbolo", articles: Gender.masculine },
      undefined: { name: 'valor "undefined"', articles: Gender.masculine },
      null: { name: 'valor "nulo"', articles: Gender.masculine },
      never: { name: 'valor "never"', articles: Gender.masculine },
      void: { name: 'valor "void"', articles: Gender.masculine },
      date: { name: "data", articles: Gender.feminine },
      array: { name: "vetor", articles: Gender.masculine },
      object: { name: "objeto", articles: Gender.masculine },
      tuple: { name: "tupla", articles: Gender.feminine },
      record: { name: "registro", articles: Gender.masculine },
      map: { name: "mapa", articles: Gender.masculine },
      set: { name: "conjunto", articles: Gender.masculine },
      file: { name: "arquivo", articles: Gender.masculine },
      nonoptional: { name: "valor não opcional", articles: Gender.masculine },
      nan: { name: 'valor "NaN"', articles: Gender.masculine },
      function: { name: "função", articles: Gender.feminine }
    };
    function translateOriginWithArticle(type, articleType) {
      const translatedValue = TypeDictionary[type] ?? { name: `valor "${type}"`, articles: Gender.masculine };
      return `${translatedValue.articles[articleType]} ${translatedValue.name}`;
    }
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = translateOriginWithArticle(issue2.expected, "indefinite");
          const receivedType = parsedType(issue2.input);
          const received = translateOriginWithArticle(receivedType, "indefinite");
          return `Entrada inválida: esperava ${expected}, recebeu ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Entrada inválida: esperava ${stringifyPrimitive(issue2.values[0])}`;
          return `Opção inválida: esperava uma das seguintes opções: ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Grande demais: esperava que ${translateOriginWithArticle(issue2.origin, "definite")} tivesse ${adj} ${issue2.maximum.toString()} ${sizing.unit ?? "elementos"}`;
          return `Grande demais: esperava que ${translateOriginWithArticle(issue2.origin, "definite")} fosse ${adj} ${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Pequeno demais: esperava que ${translateOriginWithArticle(issue2.origin, "definite")} tivesse ${adj} ${issue2.minimum.toString()} ${sizing.unit ?? "elementos"}`;
          }
          return `Pequeno demais: esperava que ${translateOriginWithArticle(issue2.origin, "definite")} fosse ${adj} ${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `Texto inválido: deve começar com "${_issue.prefix}"`;
          }
          if (_issue.format === "ends_with")
            return `Texto inválido: deve terminar com "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Texto inválido: deve incluir "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Texto inválido: deve corresponder ao padrão ${_issue.pattern}`;
          return `Formato d${FormatDictionary[_issue.format] ?? issue2.format} inválido`;
        }
        case "not_multiple_of":
          return `Número inválido: deve ser múltiplo de ${issue2.divisor}`;
        case "unrecognized_keys": {
          const plural = issue2.keys.length > 1 ? "s" : "";
          return `Chave${plural} inválida${plural}: ${joinValues(issue2.keys, ", ")}`;
        }
        case "invalid_key":
          return `Entrada inválida n${translateOriginWithArticle(issue2.origin, "definite")}`;
        case "invalid_union":
          if (issue2.options && Array.isArray(issue2.options) && issue2.options.length > 0) {
            const opts = issue2.options.map((o) => `'${o}'`).join(" | ");
            return `Valor de discriminação inválido. Esperava ${opts}`;
          }
          return "Entrada inválida";
        case "invalid_element":
          return `Entrada inválida n${translateOriginWithArticle(issue2.origin, "definite")}`;
        default:
          return `Entrada inválida`;
      }
    };
  };
  var init_pt_BR = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/ro.js
  function ro_default() {
    return {
      localeError: error45()
    };
  }
  var error45 = () => {
    const Sizable = {
      string: { unit: "caractere", verb: "să aibă" },
      file: { unit: "octeți", verb: "să aibă" },
      array: { unit: "elemente", verb: "să aibă" },
      set: { unit: "elemente", verb: "să aibă" },
      map: { unit: "intrări", verb: "să aibă" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "intrare",
      email: "adresă de email",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "dată și oră ISO",
      date: "dată ISO",
      time: "oră ISO",
      duration: "durată ISO",
      ipv4: "adresă IPv4",
      ipv6: "adresă IPv6",
      mac: "adresă MAC",
      cidrv4: "interval IPv4",
      cidrv6: "interval IPv6",
      base64: "șir codat base64",
      base64url: "șir codat base64url",
      json_string: "șir JSON",
      e164: "număr E.164",
      credit_card: "număr de card de credit",
      currency_code: "cod valutar",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "intrare"
    };
    const TypeDictionary = {
      nan: "NaN",
      string: "șir",
      number: "număr",
      boolean: "boolean",
      function: "funcție",
      array: "matrice",
      object: "obiect",
      undefined: "nedefinit",
      symbol: "simbol",
      bigint: "număr mare",
      void: "void",
      never: "never",
      map: "hartă",
      set: "set"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          return `Intrare invalidă: așteptat ${expected}, primit ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Intrare invalidă: așteptat ${stringifyPrimitive(issue2.values[0])}`;
          return `Opțiune invalidă: așteptat una dintre ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Prea mare: așteptat ca ${issue2.origin ?? "valoarea"} ${sizing.verb} ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elemente"}`;
          return `Prea mare: așteptat ca ${issue2.origin ?? "valoarea"} să fie ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Prea mic: așteptat ca ${issue2.origin} ${sizing.verb} ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `Prea mic: așteptat ca ${issue2.origin} să fie ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `Șir invalid: trebuie să înceapă cu "${_issue.prefix}"`;
          }
          if (_issue.format === "ends_with")
            return `Șir invalid: trebuie să se termine cu "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Șir invalid: trebuie să includă "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Șir invalid: trebuie să se potrivească cu modelul ${_issue.pattern}`;
          return `Format invalid: ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Număr invalid: trebuie să fie multiplu de ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Chei nerecunoscute: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Cheie invalidă în ${issue2.origin}`;
        case "invalid_union":
          return "Intrare invalidă";
        case "invalid_element":
          return `Valoare invalidă în ${issue2.origin}`;
        default:
          return `Intrare invalidă`;
      }
    };
  };
  var init_ro = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/ru.js
  function getRussianPlural(count, one, few, many) {
    const absCount = Math.abs(count);
    const lastDigit = absCount % 10;
    const lastTwoDigits = absCount % 100;
    if (lastTwoDigits >= 11 && lastTwoDigits <= 19) {
      return many;
    }
    if (lastDigit === 1) {
      return one;
    }
    if (lastDigit >= 2 && lastDigit <= 4) {
      return few;
    }
    return many;
  }
  function ru_default() {
    return {
      localeError: error46()
    };
  }
  var error46 = () => {
    const Sizable = {
      string: {
        unit: {
          one: "символ",
          few: "символа",
          many: "символов"
        },
        verb: "иметь"
      },
      file: {
        unit: {
          one: "байт",
          few: "байта",
          many: "байт"
        },
        verb: "иметь"
      },
      array: {
        unit: {
          one: "элемент",
          few: "элемента",
          many: "элементов"
        },
        verb: "иметь"
      },
      set: {
        unit: {
          one: "элемент",
          few: "элемента",
          many: "элементов"
        },
        verb: "иметь"
      },
      map: {
        unit: {
          one: "элемент",
          few: "элемента",
          many: "элементов"
        },
        verb: "иметь"
      }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "ввод",
      email: "email адрес",
      url: "URL",
      emoji: "эмодзи",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO дата и время",
      date: "ISO дата",
      time: "ISO время",
      duration: "ISO длительность",
      ipv4: "IPv4 адрес",
      ipv6: "IPv6 адрес",
      mac: "MAC адрес",
      cidrv4: "IPv4 диапазон",
      cidrv6: "IPv6 диапазон",
      base64: "строка в формате base64",
      base64url: "строка в формате base64url",
      json_string: "JSON строка",
      e164: "номер E.164",
      credit_card: "номер кредитной карты",
      currency_code: "код валюты",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "ввод"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "число",
      array: "массив"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Неверный ввод: ожидалось instanceof ${issue2.expected}, получено ${received}`;
          }
          return `Неверный ввод: ожидалось ${expected}, получено ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Неверный ввод: ожидалось ${stringifyPrimitive(issue2.values[0])}`;
          return `Неверный вариант: ожидалось одно из ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            const maxValue = Number(issue2.maximum);
            const unit = getRussianPlural(maxValue, sizing.unit.one, sizing.unit.few, sizing.unit.many);
            return `Слишком большое значение: ожидалось, что ${issue2.origin ?? "значение"} будет иметь ${adj}${issue2.maximum.toString()} ${unit}`;
          }
          return `Слишком большое значение: ожидалось, что ${issue2.origin ?? "значение"} будет ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            const minValue = Number(issue2.minimum);
            const unit = getRussianPlural(minValue, sizing.unit.one, sizing.unit.few, sizing.unit.many);
            return `Слишком маленькое значение: ожидалось, что ${issue2.origin} будет иметь ${adj}${issue2.minimum.toString()} ${unit}`;
          }
          return `Слишком маленькое значение: ожидалось, что ${issue2.origin} будет ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Неверная строка: должна начинаться с "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `Неверная строка: должна заканчиваться на "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Неверная строка: должна содержать "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Неверная строка: должна соответствовать шаблону ${_issue.pattern}`;
          return `Неверный ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Неверное число: должно быть кратным ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Нераспознанн${issue2.keys.length > 1 ? "ые" : "ый"} ключ${issue2.keys.length > 1 ? "и" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Неверный ключ в ${issue2.origin}`;
        case "invalid_union":
          return "Неверные входные данные";
        case "invalid_element":
          return `Неверное значение в ${issue2.origin}`;
        default:
          return `Неверные входные данные`;
      }
    };
  };
  var init_ru = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/sk.js
  function sk_default() {
    return {
      localeError: error47()
    };
  }
  var error47 = () => {
    const Sizable = {
      string: { unit: "znakov", verb: "mať" },
      file: { unit: "bajtov", verb: "mať" },
      array: { unit: "prvkov", verb: "mať" },
      set: { unit: "prvkov", verb: "mať" },
      map: { unit: "položiek", verb: "mať" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "regulárny výraz",
      email: "e-mailová adresa",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "dátum a čas vo formáte ISO",
      date: "dátum vo formáte ISO",
      time: "čas vo formáte ISO",
      duration: "doba trvania ISO",
      ipv4: "IPv4 adresa",
      ipv6: "IPv6 adresa",
      mac: "MAC adresa",
      cidrv4: "rozsah IPv4",
      cidrv6: "rozsah IPv6",
      base64: "reťazec zakódovaný vo formáte base64",
      base64url: "reťazec zakódovaný vo formáte base64url",
      json_string: "reťazec vo formáte JSON",
      e164: "číslo E.164",
      credit_card: "číslo kreditnej karty",
      currency_code: "kód meny",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "vstup"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "číslo",
      string: "reťazec",
      function: "funkcia",
      array: "pole"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Neplatný vstup: očakávané instanceof ${issue2.expected}, obdržané ${received}`;
          }
          return `Neplatný vstup: očakávané ${expected}, obdržané ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Neplatný vstup: očakávané ${stringifyPrimitive(issue2.values[0])}`;
          return `Neplatný vstup: očakávaná jedna z hodnôt ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Hodnota je príliš veľká: ${issue2.origin ?? "hodnota"} musí mať ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "prvkov"}`;
          }
          return `Hodnota je príliš veľká: ${issue2.origin ?? "hodnota"} musí byť ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Hodnota je príliš malá: ${issue2.origin ?? "hodnota"} musí mať ${adj}${issue2.minimum.toString()} ${sizing.unit ?? "prvkov"}`;
          }
          return `Hodnota je príliš malá: ${issue2.origin ?? "hodnota"} musí byť ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Neplatný reťazec: musí začínať na "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `Neplatný reťazec: musí končiť na "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Neplatný reťazec: musí obsahovať "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Neplatný reťazec: musí zodpovedať vzoru ${_issue.pattern}`;
          return `Neplatný formát ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Neplatné číslo: musí byť násobkom ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Neznáme klúče: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Neplatný klúč v ${issue2.origin}`;
        case "invalid_union":
          return "Neplatný vstup";
        case "invalid_element":
          return `Neplatná hodnota v ${issue2.origin}`;
        default:
          return `Neplatný vstup`;
      }
    };
  };
  var init_sk = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/sl.js
  function sl_default() {
    return {
      localeError: error48()
    };
  }
  var error48 = () => {
    const Sizable = {
      string: { unit: "znakov", verb: "imeti" },
      file: { unit: "bajtov", verb: "imeti" },
      array: { unit: "elementov", verb: "imeti" },
      set: { unit: "elementov", verb: "imeti" },
      map: { unit: "elementov", verb: "imeti" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "vnos",
      email: "e-poštni naslov",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO datum in čas",
      date: "ISO datum",
      time: "ISO čas",
      duration: "ISO trajanje",
      ipv4: "IPv4 naslov",
      ipv6: "IPv6 naslov",
      mac: "MAC naslov",
      cidrv4: "obseg IPv4",
      cidrv6: "obseg IPv6",
      base64: "base64 kodiran niz",
      base64url: "base64url kodiran niz",
      json_string: "JSON niz",
      e164: "E.164 številka",
      credit_card: "številka kreditne kartice",
      currency_code: "koda valute",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "vnos"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "število",
      array: "tabela"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Neveljaven vnos: pričakovano instanceof ${issue2.expected}, prejeto ${received}`;
          }
          return `Neveljaven vnos: pričakovano ${expected}, prejeto ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Neveljaven vnos: pričakovano ${stringifyPrimitive(issue2.values[0])}`;
          return `Neveljavna možnost: pričakovano eno izmed ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Preveliko: pričakovano, da bo ${issue2.origin ?? "vrednost"} imelo ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elementov"}`;
          return `Preveliko: pričakovano, da bo ${issue2.origin ?? "vrednost"} ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Premajhno: pričakovano, da bo ${issue2.origin} imelo ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `Premajhno: pričakovano, da bo ${issue2.origin} ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `Neveljaven niz: mora se začeti z "${_issue.prefix}"`;
          }
          if (_issue.format === "ends_with")
            return `Neveljaven niz: mora se končati z "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Neveljaven niz: mora vsebovati "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Neveljaven niz: mora ustrezati vzorcu ${_issue.pattern}`;
          return `Neveljaven ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Neveljavno število: mora biti večkratnik ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Neprepoznan${issue2.keys.length > 1 ? "i ključi" : " ključ"}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Neveljaven ključ v ${issue2.origin}`;
        case "invalid_union":
          return "Neveljaven vnos";
        case "invalid_element":
          return `Neveljavna vrednost v ${issue2.origin}`;
        default:
          return "Neveljaven vnos";
      }
    };
  };
  var init_sl = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/sv.js
  function sv_default() {
    return {
      localeError: error49()
    };
  }
  var error49 = () => {
    const Sizable = {
      string: { unit: "tecken", verb: "att ha" },
      file: { unit: "bytes", verb: "att ha" },
      array: { unit: "objekt", verb: "att innehålla" },
      set: { unit: "objekt", verb: "att innehålla" },
      map: { unit: "objekt", verb: "att innehålla" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "reguljärt uttryck",
      email: "e-postadress",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO-datum och tid",
      date: "ISO-datum",
      time: "ISO-tid",
      duration: "ISO-varaktighet",
      ipv4: "IPv4-adress",
      ipv6: "IPv6-adress",
      mac: "MAC-adress",
      cidrv4: "IPv4-spektrum",
      cidrv6: "IPv6-spektrum",
      base64: "base64-kodad sträng",
      base64url: "base64url-kodad sträng",
      json_string: "JSON-sträng",
      e164: "E.164-nummer",
      credit_card: "kreditkortsnummer",
      currency_code: "valutakod",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "mall-literal"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "antal",
      array: "lista"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Ogiltig inmatning: förväntat instanceof ${issue2.expected}, fick ${received}`;
          }
          return `Ogiltig inmatning: förväntat ${expected}, fick ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Ogiltig inmatning: förväntat ${stringifyPrimitive(issue2.values[0])}`;
          return `Ogiltigt val: förväntade en av ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `För stor(t): förväntade ${issue2.origin ?? "värdet"} att ha ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "element"}`;
          }
          return `För stor(t): förväntat ${issue2.origin ?? "värdet"} att ha ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `För lite(t): förväntade ${issue2.origin ?? "värdet"} att ha ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `För lite(t): förväntade ${issue2.origin ?? "värdet"} att ha ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `Ogiltig sträng: måste börja med "${_issue.prefix}"`;
          }
          if (_issue.format === "ends_with")
            return `Ogiltig sträng: måste sluta med "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Ogiltig sträng: måste innehålla "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Ogiltig sträng: måste matcha mönstret "${_issue.pattern}"`;
          return `Ogiltig(t) ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Ogiltigt tal: måste vara en multipel av ${issue2.divisor}`;
        case "unrecognized_keys":
          return `${issue2.keys.length > 1 ? "Okända nycklar" : "Okänd nyckel"}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Ogiltig nyckel i ${issue2.origin ?? "värdet"}`;
        case "invalid_union":
          return "Ogiltig input";
        case "invalid_element":
          return `Ogiltigt värde i ${issue2.origin ?? "värdet"}`;
        default:
          return `Ogiltig input`;
      }
    };
  };
  var init_sv = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/ta.js
  function ta_default() {
    return {
      localeError: error50()
    };
  }
  var error50 = () => {
    const Sizable = {
      string: { unit: "எழுத்துக்கள்", verb: "கொண்டிருக்க வேண்டும்" },
      file: { unit: "பைட்டுகள்", verb: "கொண்டிருக்க வேண்டும்" },
      array: { unit: "உறுப்புகள்", verb: "கொண்டிருக்க வேண்டும்" },
      set: { unit: "உறுப்புகள்", verb: "கொண்டிருக்க வேண்டும்" },
      map: { unit: "உறுப்புகள்", verb: "கொண்டிருக்க வேண்டும்" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "உள்ளீடு",
      email: "மின்னஞ்சல் முகவரி",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO தேதி நேரம்",
      date: "ISO தேதி",
      time: "ISO நேரம்",
      duration: "ISO கால அளவு",
      ipv4: "IPv4 முகவரி",
      ipv6: "IPv6 முகவரி",
      mac: "MAC முகவரி",
      cidrv4: "IPv4 வரம்பு",
      cidrv6: "IPv6 வரம்பு",
      base64: "base64-encoded சரம்",
      base64url: "base64url-encoded சரம்",
      json_string: "JSON சரம்",
      e164: "E.164 எண்",
      credit_card: "கடன் அட்டை எண்",
      currency_code: "நாணயக் குறியீடு",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "input"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "எண்",
      array: "அணி",
      null: "வெறுமை"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `தவறான உள்ளீடு: எதிர்பார்க்கப்பட்டது instanceof ${issue2.expected}, பெறப்பட்டது ${received}`;
          }
          return `தவறான உள்ளீடு: எதிர்பார்க்கப்பட்டது ${expected}, பெறப்பட்டது ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `தவறான உள்ளீடு: எதிர்பார்க்கப்பட்டது ${stringifyPrimitive(issue2.values[0])}`;
          return `தவறான விருப்பம்: எதிர்பார்க்கப்பட்டது ${joinValues(issue2.values, "|")} இல் ஒன்று`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `மிக பெரியது: எதிர்பார்க்கப்பட்டது ${issue2.origin ?? "மதிப்பு"} ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "உறுப்புகள்"} ஆக இருக்க வேண்டும்`;
          }
          return `மிக பெரியது: எதிர்பார்க்கப்பட்டது ${issue2.origin ?? "மதிப்பு"} ${adj}${issue2.maximum.toString()} ஆக இருக்க வேண்டும்`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `மிகச் சிறியது: எதிர்பார்க்கப்பட்டது ${issue2.origin} ${adj}${issue2.minimum.toString()} ${sizing.unit} ஆக இருக்க வேண்டும்`;
          }
          return `மிகச் சிறியது: எதிர்பார்க்கப்பட்டது ${issue2.origin} ${adj}${issue2.minimum.toString()} ஆக இருக்க வேண்டும்`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `தவறான சரம்: "${_issue.prefix}" இல் தொடங்க வேண்டும்`;
          if (_issue.format === "ends_with")
            return `தவறான சரம்: "${_issue.suffix}" இல் முடிவடைய வேண்டும்`;
          if (_issue.format === "includes")
            return `தவறான சரம்: "${_issue.includes}" ஐ உள்ளடக்க வேண்டும்`;
          if (_issue.format === "regex")
            return `தவறான சரம்: ${_issue.pattern} முறைபாட்டுடன் பொருந்த வேண்டும்`;
          return `தவறான ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `தவறான எண்: ${issue2.divisor} இன் பலமாக இருக்க வேண்டும்`;
        case "unrecognized_keys":
          return `அடையாளம் தெரியாத விசை${issue2.keys.length > 1 ? "கள்" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `${issue2.origin} இல் தவறான விசை`;
        case "invalid_union":
          return "தவறான உள்ளீடு";
        case "invalid_element":
          return `${issue2.origin} இல் தவறான மதிப்பு`;
        default:
          return `தவறான உள்ளீடு`;
      }
    };
  };
  var init_ta = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/tg.js
  function tg_default() {
    return {
      localeError: error51()
    };
  }
  var error51 = () => {
    const Sizable = {
      string: { unit: "аломат", verb: "дошта бошад" },
      file: { unit: "байт", verb: "дошта бошад" },
      array: { unit: "унсур", verb: "дошта бошад" },
      set: { unit: "унсур", verb: "дошта бошад" },
      map: { unit: "сабт", verb: "дошта бошад" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "вуруд",
      email: "суроғаи email",
      url: "URL",
      emoji: "эмоҷи",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "санаву вақти ISO",
      date: "санаи ISO",
      time: "вақти ISO",
      duration: "давомнокии ISO",
      ipv4: "суроғаи IPv4",
      ipv6: "суроғаи IPv6",
      mac: "суроғаи MAC",
      cidrv4: "маҳдудаи IPv4",
      cidrv6: "маҳдудаи IPv6",
      base64: "сатри дар формати base64",
      base64url: "сатри дар формати base64url",
      json_string: "сатри JSON",
      e164: "рақами E.164",
      credit_card: "рақами корти кредитӣ",
      currency_code: "рамзи асъор",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "вуруд"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "рақам",
      string: "сатр",
      array: "массив",
      object: "объект",
      date: "сана"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          return `Вуруди нодуруст: ${expected} интизор мерафт, ${received} гирифта шуд`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Вуруди нодуруст: ${stringifyPrimitive(issue2.values[0])} интизор мерафт`;
          return `Интихоби нодуруст: яке аз ${joinValues(issue2.values, "|")} интизор мерафт`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Хеле калон: ${issue2.origin ?? "қимат"} бояд ${adj}${issue2.maximum.toString()} ${sizing.unit} ${sizing.verb}`;
          return `Хеле калон: ${issue2.origin ?? "қимат"} бояд ${adj}${issue2.maximum.toString()} бошад`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Хеле хурд: ${issue2.origin} бояд ${adj}${issue2.minimum.toString()} ${sizing.unit} ${sizing.verb}`;
          return `Хеле хурд: ${issue2.origin} бояд ${adj}${issue2.minimum.toString()} бошад`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Сатри нодуруст: бояд бо "${_issue.prefix}" оғоз шавад`;
          if (_issue.format === "ends_with")
            return `Сатри нодуруст: бояд бо "${_issue.suffix}" анҷом ёбад`;
          if (_issue.format === "includes")
            return `Сатри нодуруст: бояд "${_issue.includes}"-ро дар бар гирад`;
          if (_issue.format === "regex")
            return `Сатри нодуруст: бояд ба намунаи ${_issue.pattern} мувофиқат кунад`;
          return `${FormatDictionary[_issue.format] ?? issue2.format}-и нодуруст`;
        }
        case "not_multiple_of":
          return `Рақами нодуруст: бояд ба ${issue2.divisor} бе бақия тақсим шавад`;
        case "unrecognized_keys":
          return `Калид${issue2.keys.length > 1 ? "ҳои" : "и"} номаълум: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Калиди нодуруст дар ${issue2.origin}`;
        case "invalid_union":
          if (issue2.options && Array.isArray(issue2.options) && issue2.options.length > 0) {
            const opts = issue2.options.map((o) => `'${o}'`).join(" | ");
            return `Қимати нодурусти дискриминатор: ${opts} интизор мерафт`;
          }
          return "Вуруди нодуруст";
        case "invalid_element":
          return `Қимати нодуруст дар ${issue2.origin}`;
        default:
          return `Вуруди нодуруст`;
      }
    };
  };
  var init_tg = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/th.js
  function th_default() {
    return {
      localeError: error52()
    };
  }
  var error52 = () => {
    const Sizable = {
      string: { unit: "ตัวอักษร", verb: "ควรมี" },
      file: { unit: "ไบต์", verb: "ควรมี" },
      array: { unit: "รายการ", verb: "ควรมี" },
      set: { unit: "รายการ", verb: "ควรมี" },
      map: { unit: "รายการ", verb: "ควรมี" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "ข้อมูลที่ป้อน",
      email: "ที่อยู่อีเมล",
      url: "URL",
      emoji: "อิโมจิ",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "วันที่เวลาแบบ ISO",
      date: "วันที่แบบ ISO",
      time: "เวลาแบบ ISO",
      duration: "ช่วงเวลาแบบ ISO",
      ipv4: "ที่อยู่ IPv4",
      ipv6: "ที่อยู่ IPv6",
      mac: "ที่อยู่ MAC",
      cidrv4: "ช่วง IP แบบ IPv4",
      cidrv6: "ช่วง IP แบบ IPv6",
      base64: "ข้อความแบบ Base64",
      base64url: "ข้อความแบบ Base64 สำหรับ URL",
      json_string: "ข้อความแบบ JSON",
      e164: "เบอร์โทรศัพท์ระหว่างประเทศ (E.164)",
      credit_card: "หมายเลขบัตรเครดิต",
      currency_code: "รหัสสกุลเงิน",
      iban: "IBAN",
      jwt: "โทเคน JWT",
      template_literal: "ข้อมูลที่ป้อน"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "ตัวเลข",
      array: "อาร์เรย์ (Array)",
      null: "ไม่มีค่า (null)"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `ประเภทข้อมูลไม่ถูกต้อง: ควรเป็น instanceof ${issue2.expected} แต่ได้รับ ${received}`;
          }
          return `ประเภทข้อมูลไม่ถูกต้อง: ควรเป็น ${expected} แต่ได้รับ ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `ค่าไม่ถูกต้อง: ควรเป็น ${stringifyPrimitive(issue2.values[0])}`;
          return `ตัวเลือกไม่ถูกต้อง: ควรเป็นหนึ่งใน ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "ไม่เกิน" : "น้อยกว่า";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `เกินกำหนด: ${issue2.origin ?? "ค่า"} ควรมี${adj} ${issue2.maximum.toString()} ${sizing.unit ?? "รายการ"}`;
          return `เกินกำหนด: ${issue2.origin ?? "ค่า"} ควรมี${adj} ${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? "อย่างน้อย" : "มากกว่า";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `น้อยกว่ากำหนด: ${issue2.origin} ควรมี${adj} ${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `น้อยกว่ากำหนด: ${issue2.origin} ควรมี${adj} ${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `รูปแบบไม่ถูกต้อง: ข้อความต้องขึ้นต้นด้วย "${_issue.prefix}"`;
          }
          if (_issue.format === "ends_with")
            return `รูปแบบไม่ถูกต้อง: ข้อความต้องลงท้ายด้วย "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `รูปแบบไม่ถูกต้อง: ข้อความต้องมี "${_issue.includes}" อยู่ในข้อความ`;
          if (_issue.format === "regex")
            return `รูปแบบไม่ถูกต้อง: ต้องตรงกับรูปแบบที่กำหนด ${_issue.pattern}`;
          return `รูปแบบไม่ถูกต้อง: ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `ตัวเลขไม่ถูกต้อง: ต้องเป็นจำนวนที่หารด้วย ${issue2.divisor} ได้ลงตัว`;
        case "unrecognized_keys":
          return `พบคีย์ที่ไม่รู้จัก: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `คีย์ไม่ถูกต้องใน ${issue2.origin}`;
        case "invalid_union":
          return "ข้อมูลไม่ถูกต้อง: ไม่ตรงกับรูปแบบยูเนียนที่กำหนดไว้";
        case "invalid_element":
          return `ข้อมูลไม่ถูกต้องใน ${issue2.origin}`;
        default:
          return `ข้อมูลไม่ถูกต้อง`;
      }
    };
  };
  var init_th = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/tk.js
  function tk_default() {
    return {
      localeError: error53()
    };
  }
  var error53 = () => {
    const Sizable = {
      string: { unit: "simwol", verb: "bolmaly" },
      file: { unit: "baýt", verb: "bolmaly" },
      array: { unit: "elementler", verb: "bolmaly" },
      set: { unit: "elementler", verb: "bolmaly" },
      map: { unit: "elementler", verb: "bolmaly" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "giriş",
      email: "e-poçta salgysy",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO sene we wagt",
      date: "ISO sene",
      time: "ISO wagt",
      duration: "ISO wagt aralygy",
      ipv4: "IPv4 salgysy",
      ipv6: "IPv6 salgysy",
      mac: "MAC salgysy",
      cidrv4: "IPv4 aralygy",
      cidrv6: "IPv6 aralygy",
      base64: "base64 bilen şifrlenen setir",
      base64url: "base64url bilen şifrlenen setir",
      json_string: "JSON setiri",
      e164: "E.164 nomeri",
      credit_card: "kredit kartynyň nomeri",
      currency_code: "walýuta kody",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "şablon"
    };
    const TypeDictionary = {
      nan: "NaN"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          return `Nädogry baha: garaşylan ${expected} ýerine ${received} alyndy`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Nädogry baha: ${stringifyPrimitive(issue2.values[0])} bolmaly`;
          return `Nädogry saýlaw: aşakdakylardan biri bolmaly: ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Has uly: garaşylýan ${issue2.origin ?? "baha"} ${adj} ${issue2.maximum.toString()} ${sizing.unit ?? "element"}`;
          return `Has uly: garaşylýan ${issue2.origin ?? "baha"} ${adj} ${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Has kiçi: garaşylýan ${issue2.origin} ${adj} ${issue2.minimum.toString()} ${sizing.unit}`;
          return `Has kiçi: garaşylýan ${issue2.origin} ${adj} ${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Nädogry setir: "${_issue.prefix}" bilen başlamaly`;
          if (_issue.format === "ends_with")
            return `Nädogry setir: "${_issue.suffix}" bilen gutarmaly`;
          if (_issue.format === "includes")
            return `Nädogry setir: "${_issue.includes}" saklamaly`;
          if (_issue.format === "regex")
            return `Nädogry setir: ${_issue.pattern} nusga laýyk bolmaly`;
          return `Nädogry ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Nädogry san: ${issue2.divisor} bilen galyndysyz bölünmeli`;
        case "unrecognized_keys":
          return `Tanalmaýan açar${issue2.keys.length > 1 ? "lar" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `${issue2.origin} içinde nädogry açar`;
        case "invalid_union":
          return "Nädogry baha";
        case "invalid_element":
          return `${issue2.origin} içinde nädogry baha`;
        default:
          return `Nädogry baha`;
      }
    };
  };
  var init_tk = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/tr.js
  function tr_default() {
    return {
      localeError: error54()
    };
  }
  var error54 = () => {
    const Sizable = {
      string: { unit: "karakter", verb: "olmalı" },
      file: { unit: "bayt", verb: "olmalı" },
      array: { unit: "öğe", verb: "olmalı" },
      set: { unit: "öğe", verb: "olmalı" },
      map: { unit: "öğe", verb: "olmalı" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "girdi",
      email: "e-posta adresi",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO tarih ve saat",
      date: "ISO tarih",
      time: "ISO saat",
      duration: "ISO süre",
      ipv4: "IPv4 adresi",
      ipv6: "IPv6 adresi",
      mac: "MAC adresi",
      cidrv4: "IPv4 aralığı",
      cidrv6: "IPv6 aralığı",
      base64: "base64 ile şifrelenmiş metin",
      base64url: "base64url ile şifrelenmiş metin",
      json_string: "JSON dizesi",
      e164: "E.164 sayısı",
      credit_card: "kredi kartı numarası",
      currency_code: "para birimi kodu",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "Şablon dizesi"
    };
    const TypeDictionary = {
      nan: "NaN"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Geçersiz değer: beklenen instanceof ${issue2.expected}, alınan ${received}`;
          }
          return `Geçersiz değer: beklenen ${expected}, alınan ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Geçersiz değer: beklenen ${stringifyPrimitive(issue2.values[0])}`;
          return `Geçersiz seçenek: aşağıdakilerden biri olmalı: ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Çok büyük: beklenen ${issue2.origin ?? "değer"} ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "öğe"}`;
          return `Çok büyük: beklenen ${issue2.origin ?? "değer"} ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Çok küçük: beklenen ${issue2.origin} ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          return `Çok küçük: beklenen ${issue2.origin} ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Geçersiz metin: "${_issue.prefix}" ile başlamalı`;
          if (_issue.format === "ends_with")
            return `Geçersiz metin: "${_issue.suffix}" ile bitmeli`;
          if (_issue.format === "includes")
            return `Geçersiz metin: "${_issue.includes}" içermeli`;
          if (_issue.format === "regex")
            return `Geçersiz metin: ${_issue.pattern} desenine uymalı`;
          return `Geçersiz ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Geçersiz sayı: ${issue2.divisor} ile tam bölünebilmeli`;
        case "unrecognized_keys":
          return `Tanınmayan anahtar${issue2.keys.length > 1 ? "lar" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `${issue2.origin} içinde geçersiz anahtar`;
        case "invalid_union":
          return "Geçersiz değer";
        case "invalid_element":
          return `${issue2.origin} içinde geçersiz değer`;
        default:
          return `Geçersiz değer`;
      }
    };
  };
  var init_tr = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/uk.js
  function uk_default() {
    return {
      localeError: error55()
    };
  }
  var error55 = () => {
    const Sizable = {
      string: { unit: "символів", verb: "матиме" },
      file: { unit: "байтів", verb: "матиме" },
      array: { unit: "елементів", verb: "матиме" },
      set: { unit: "елементів", verb: "матиме" },
      map: { unit: "елементів", verb: "матиме" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "вхідні дані",
      email: "адреса електронної пошти",
      url: "URL",
      emoji: "емодзі",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "дата та час ISO",
      date: "дата ISO",
      time: "час ISO",
      duration: "тривалість ISO",
      ipv4: "адреса IPv4",
      ipv6: "адреса IPv6",
      mac: "адреса MAC",
      cidrv4: "діапазон IPv4",
      cidrv6: "діапазон IPv6",
      base64: "рядок у кодуванні base64",
      base64url: "рядок у кодуванні base64url",
      json_string: "рядок JSON",
      e164: "номер E.164",
      credit_card: "номер кредитної картки",
      currency_code: "код валюти",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "вхідні дані"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "число",
      array: "масив"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Неправильні вхідні дані: очікується instanceof ${issue2.expected}, отримано ${received}`;
          }
          return `Неправильні вхідні дані: очікується ${expected}, отримано ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Неправильні вхідні дані: очікується ${stringifyPrimitive(issue2.values[0])}`;
          return `Неправильна опція: очікується одне з ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Занадто велике: очікується, що ${issue2.origin ?? "значення"} ${sizing.verb} ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "елементів"}`;
          return `Занадто велике: очікується, що ${issue2.origin ?? "значення"} буде ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Занадто мале: очікується, що ${issue2.origin} ${sizing.verb} ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `Занадто мале: очікується, що ${issue2.origin} буде ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Неправильний рядок: повинен починатися з "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `Неправильний рядок: повинен закінчуватися на "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Неправильний рядок: повинен містити "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Неправильний рядок: повинен відповідати шаблону ${_issue.pattern}`;
          return `Неправильний ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Неправильне число: повинно бути кратним ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Нерозпізнаний ключ${issue2.keys.length > 1 ? "і" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Неправильний ключ у ${issue2.origin}`;
        case "invalid_union":
          return "Неправильні вхідні дані";
        case "invalid_element":
          return `Неправильне значення у ${issue2.origin}`;
        default:
          return `Неправильні вхідні дані`;
      }
    };
  };
  var init_uk = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/ua.js
  function ua_default() {
    return uk_default();
  }
  var init_ua = __esm(() => {
    init_uk();
  });

  // node_modules/zod/v4/locales/ur.js
  function ur_default() {
    return {
      localeError: error56()
    };
  }
  var error56 = () => {
    const Sizable = {
      string: { unit: "حروف", verb: "ہونا" },
      file: { unit: "بائٹس", verb: "ہونا" },
      array: { unit: "آئٹمز", verb: "ہونا" },
      set: { unit: "آئٹمز", verb: "ہونا" },
      map: { unit: "آئٹمز", verb: "ہونا" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "ان پٹ",
      email: "ای میل ایڈریس",
      url: "یو آر ایل",
      emoji: "ایموجی",
      uuid: "یو یو آئی ڈی",
      uuidv4: "یو یو آئی ڈی وی 4",
      uuidv6: "یو یو آئی ڈی وی 6",
      nanoid: "نینو آئی ڈی",
      guid: "جی یو آئی ڈی",
      cuid: "سی یو آئی ڈی",
      cuid2: "سی یو آئی ڈی 2",
      ulid: "یو ایل آئی ڈی",
      xid: "ایکس آئی ڈی",
      ksuid: "کے ایس یو آئی ڈی",
      datetime: "آئی ایس او ڈیٹ ٹائم",
      date: "آئی ایس او تاریخ",
      time: "آئی ایس او وقت",
      duration: "آئی ایس او مدت",
      ipv4: "آئی پی وی 4 ایڈریس",
      ipv6: "آئی پی وی 6 ایڈریس",
      mac: "ایم اے سی ایڈریس",
      cidrv4: "آئی پی وی 4 رینج",
      cidrv6: "آئی پی وی 6 رینج",
      base64: "بیس 64 ان کوڈڈ سٹرنگ",
      base64url: "بیس 64 یو آر ایل ان کوڈڈ سٹرنگ",
      json_string: "جے ایس او این سٹرنگ",
      e164: "ای 164 نمبر",
      credit_card: "کریڈٹ کارڈ نمبر",
      currency_code: "کرنسی کوڈ",
      iban: "IBAN",
      jwt: "جے ڈبلیو ٹی",
      template_literal: "ان پٹ"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "نمبر",
      array: "آرے",
      null: "نل"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `غلط ان پٹ: instanceof ${issue2.expected} متوقع تھا، ${received} موصول ہوا`;
          }
          return `غلط ان پٹ: ${expected} متوقع تھا، ${received} موصول ہوا`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `غلط ان پٹ: ${stringifyPrimitive(issue2.values[0])} متوقع تھا`;
          return `غلط آپشن: ${joinValues(issue2.values, "|")} میں سے ایک متوقع تھا`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `بہت بڑا: ${issue2.origin ?? "ویلیو"} کے ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "عناصر"} ہونے متوقع تھے`;
          return `بہت بڑا: ${issue2.origin ?? "ویلیو"} کا ${adj}${issue2.maximum.toString()} ہونا متوقع تھا`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `بہت چھوٹا: ${issue2.origin} کے ${adj}${issue2.minimum.toString()} ${sizing.unit} ہونے متوقع تھے`;
          }
          return `بہت چھوٹا: ${issue2.origin} کا ${adj}${issue2.minimum.toString()} ہونا متوقع تھا`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `غلط سٹرنگ: "${_issue.prefix}" سے شروع ہونا چاہیے`;
          }
          if (_issue.format === "ends_with")
            return `غلط سٹرنگ: "${_issue.suffix}" پر ختم ہونا چاہیے`;
          if (_issue.format === "includes")
            return `غلط سٹرنگ: "${_issue.includes}" شامل ہونا چاہیے`;
          if (_issue.format === "regex")
            return `غلط سٹرنگ: پیٹرن ${_issue.pattern} سے میچ ہونا چاہیے`;
          return `غلط ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `غلط نمبر: ${issue2.divisor} کا مضاعف ہونا چاہیے`;
        case "unrecognized_keys":
          return `غیر تسلیم شدہ کی${issue2.keys.length > 1 ? "ز" : ""}: ${joinValues(issue2.keys, "، ")}`;
        case "invalid_key":
          return `${issue2.origin} میں غلط کی`;
        case "invalid_union":
          return "غلط ان پٹ";
        case "invalid_element":
          return `${issue2.origin} میں غلط ویلیو`;
        default:
          return `غلط ان پٹ`;
      }
    };
  };
  var init_ur = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/uz.js
  function uz_default() {
    return {
      localeError: error57()
    };
  }
  var error57 = () => {
    const Sizable = {
      string: { unit: "belgi", verb: "bo‘lishi kerak" },
      file: { unit: "bayt", verb: "bo‘lishi kerak" },
      array: { unit: "element", verb: "bo‘lishi kerak" },
      set: { unit: "element", verb: "bo‘lishi kerak" },
      map: { unit: "yozuv", verb: "bo‘lishi kerak" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "kirish",
      email: "elektron pochta manzili",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO sana va vaqti",
      date: "ISO sana",
      time: "ISO vaqt",
      duration: "ISO davomiylik",
      ipv4: "IPv4 manzil",
      ipv6: "IPv6 manzil",
      mac: "MAC manzil",
      cidrv4: "IPv4 diapazon",
      cidrv6: "IPv6 diapazon",
      base64: "base64 kodlangan satr",
      base64url: "base64url kodlangan satr",
      json_string: "JSON satr",
      e164: "E.164 raqam",
      credit_card: "kredit karta raqami",
      currency_code: "valyuta kodi",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "kirish"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "raqam",
      array: "massiv"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Noto‘g‘ri kirish: kutilgan instanceof ${issue2.expected}, qabul qilingan ${received}`;
          }
          return `Noto‘g‘ri kirish: kutilgan ${expected}, qabul qilingan ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Noto‘g‘ri kirish: kutilgan ${stringifyPrimitive(issue2.values[0])}`;
          return `Noto‘g‘ri variant: quyidagilardan biri kutilgan ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Juda katta: kutilgan ${issue2.origin ?? "qiymat"} ${adj}${issue2.maximum.toString()} ${sizing.unit} ${sizing.verb}`;
          return `Juda katta: kutilgan ${issue2.origin ?? "qiymat"} ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Juda kichik: kutilgan ${issue2.origin} ${adj}${issue2.minimum.toString()} ${sizing.unit} ${sizing.verb}`;
          }
          return `Juda kichik: kutilgan ${issue2.origin} ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Noto‘g‘ri satr: "${_issue.prefix}" bilan boshlanishi kerak`;
          if (_issue.format === "ends_with")
            return `Noto‘g‘ri satr: "${_issue.suffix}" bilan tugashi kerak`;
          if (_issue.format === "includes")
            return `Noto‘g‘ri satr: "${_issue.includes}" ni o‘z ichiga olishi kerak`;
          if (_issue.format === "regex")
            return `Noto‘g‘ri satr: ${_issue.pattern} shabloniga mos kelishi kerak`;
          return `Noto‘g‘ri ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Noto‘g‘ri raqam: ${issue2.divisor} ning karralisi bo‘lishi kerak`;
        case "unrecognized_keys":
          return `Noma’lum kalit${issue2.keys.length > 1 ? "lar" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `${issue2.origin} dagi kalit noto‘g‘ri`;
        case "invalid_union":
          return "Noto‘g‘ri kirish";
        case "invalid_element":
          return `${issue2.origin} da noto‘g‘ri qiymat`;
        default:
          return `Noto‘g‘ri kirish`;
      }
    };
  };
  var init_uz = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/vi.js
  function vi_default() {
    return {
      localeError: error58()
    };
  }
  var error58 = () => {
    const Sizable = {
      string: { unit: "ký tự", verb: "có" },
      file: { unit: "byte", verb: "có" },
      array: { unit: "phần tử", verb: "có" },
      set: { unit: "phần tử", verb: "có" },
      map: { unit: "phần tử", verb: "có" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "đầu vào",
      email: "địa chỉ email",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ngày giờ ISO",
      date: "ngày ISO",
      time: "giờ ISO",
      duration: "khoảng thời gian ISO",
      ipv4: "địa chỉ IPv4",
      ipv6: "địa chỉ IPv6",
      mac: "địa chỉ MAC",
      cidrv4: "dải IPv4",
      cidrv6: "dải IPv6",
      base64: "chuỗi mã hóa base64",
      base64url: "chuỗi mã hóa base64url",
      json_string: "chuỗi JSON",
      e164: "số E.164",
      credit_card: "số thẻ tín dụng",
      currency_code: "mã tiền tệ",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "đầu vào"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "số",
      array: "mảng"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Đầu vào không hợp lệ: mong đợi instanceof ${issue2.expected}, nhận được ${received}`;
          }
          return `Đầu vào không hợp lệ: mong đợi ${expected}, nhận được ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Đầu vào không hợp lệ: mong đợi ${stringifyPrimitive(issue2.values[0])}`;
          return `Tùy chọn không hợp lệ: mong đợi một trong các giá trị ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Quá lớn: mong đợi ${issue2.origin ?? "giá trị"} ${sizing.verb} ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "phần tử"}`;
          return `Quá lớn: mong đợi ${issue2.origin ?? "giá trị"} ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Quá nhỏ: mong đợi ${issue2.origin} ${sizing.verb} ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `Quá nhỏ: mong đợi ${issue2.origin} ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Chuỗi không hợp lệ: phải bắt đầu bằng "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `Chuỗi không hợp lệ: phải kết thúc bằng "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Chuỗi không hợp lệ: phải bao gồm "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Chuỗi không hợp lệ: phải khớp với mẫu ${_issue.pattern}`;
          return `${FormatDictionary[_issue.format] ?? issue2.format} không hợp lệ`;
        }
        case "not_multiple_of":
          return `Số không hợp lệ: phải là bội số của ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Khóa không được nhận dạng: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Khóa không hợp lệ trong ${issue2.origin}`;
        case "invalid_union":
          return "Đầu vào không hợp lệ";
        case "invalid_element":
          return `Giá trị không hợp lệ trong ${issue2.origin}`;
        default:
          return `Đầu vào không hợp lệ`;
      }
    };
  };
  var init_vi = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/zh-CN.js
  function zh_CN_default() {
    return {
      localeError: error59()
    };
  }
  var error59 = () => {
    const Sizable = {
      string: { unit: "字符", verb: "包含" },
      file: { unit: "字节", verb: "包含" },
      array: { unit: "项", verb: "包含" },
      set: { unit: "项", verb: "包含" },
      map: { unit: "项", verb: "包含" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "输入",
      email: "电子邮件",
      url: "URL",
      emoji: "表情符号",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO日期时间",
      date: "ISO日期",
      time: "ISO时间",
      duration: "ISO时长",
      ipv4: "IPv4地址",
      ipv6: "IPv6地址",
      mac: "MAC地址",
      cidrv4: "IPv4网段",
      cidrv6: "IPv6网段",
      base64: "base64编码字符串",
      base64url: "base64url编码字符串",
      json_string: "JSON字符串",
      e164: "E.164号码",
      credit_card: "信用卡号",
      currency_code: "货币代码",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "输入"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "数字",
      array: "数组",
      null: "空值(null)"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `无效输入：期望 instanceof ${issue2.expected}，实际接收 ${received}`;
          }
          return `无效输入：期望 ${expected}，实际接收 ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `无效输入：期望 ${stringifyPrimitive(issue2.values[0])}`;
          return `无效选项：期望以下之一 ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `数值过大：期望 ${issue2.origin ?? "值"} ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "个元素"}`;
          return `数值过大：期望 ${issue2.origin ?? "值"} ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `数值过小：期望 ${issue2.origin} ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `数值过小：期望 ${issue2.origin} ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `无效字符串：必须以 "${_issue.prefix}" 开头`;
          if (_issue.format === "ends_with")
            return `无效字符串：必须以 "${_issue.suffix}" 结尾`;
          if (_issue.format === "includes")
            return `无效字符串：必须包含 "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `无效字符串：必须满足正则表达式 ${_issue.pattern}`;
          return `无效${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `无效数字：必须是 ${issue2.divisor} 的倍数`;
        case "unrecognized_keys":
          return `出现未知的键(key): ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `${issue2.origin} 中的键(key)无效`;
        case "invalid_union":
          return "无效输入";
        case "invalid_element":
          return `${issue2.origin} 中包含无效值(value)`;
        default:
          return `无效输入`;
      }
    };
  };
  var init_zh_CN = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/zh-TW.js
  function zh_TW_default() {
    return {
      localeError: error60()
    };
  }
  var error60 = () => {
    const Sizable = {
      string: { unit: "字元", verb: "擁有" },
      file: { unit: "位元組", verb: "擁有" },
      array: { unit: "項目", verb: "擁有" },
      set: { unit: "項目", verb: "擁有" },
      map: { unit: "項目", verb: "擁有" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "輸入",
      email: "郵件地址",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO 日期時間",
      date: "ISO 日期",
      time: "ISO 時間",
      duration: "ISO 期間",
      ipv4: "IPv4 位址",
      ipv6: "IPv6 位址",
      mac: "MAC 位址",
      cidrv4: "IPv4 範圍",
      cidrv6: "IPv6 範圍",
      base64: "base64 編碼字串",
      base64url: "base64url 編碼字串",
      json_string: "JSON 字串",
      e164: "E.164 數值",
      credit_card: "信用卡號",
      currency_code: "貨幣代碼",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "輸入"
    };
    const TypeDictionary = {
      nan: "NaN"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `無效的輸入值：預期為 instanceof ${issue2.expected}，但收到 ${received}`;
          }
          return `無效的輸入值：預期為 ${expected}，但收到 ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `無效的輸入值：預期為 ${stringifyPrimitive(issue2.values[0])}`;
          return `無效的選項：預期為以下其中之一 ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `數值過大：預期 ${issue2.origin ?? "值"} 應為 ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "個元素"}`;
          return `數值過大：預期 ${issue2.origin ?? "值"} 應為 ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `數值過小：預期 ${issue2.origin} 應為 ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `數值過小：預期 ${issue2.origin} 應為 ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `無效的字串：必須以 "${_issue.prefix}" 開頭`;
          }
          if (_issue.format === "ends_with")
            return `無效的字串：必須以 "${_issue.suffix}" 結尾`;
          if (_issue.format === "includes")
            return `無效的字串：必須包含 "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `無效的字串：必須符合格式 ${_issue.pattern}`;
          return `無效的 ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `無效的數字：必須為 ${issue2.divisor} 的倍數`;
        case "unrecognized_keys":
          return `無法識別的鍵值${issue2.keys.length > 1 ? "們" : ""}：${joinValues(issue2.keys, "、")}`;
        case "invalid_key":
          return `${issue2.origin} 中有無效的鍵值`;
        case "invalid_union":
          return "無效的輸入值";
        case "invalid_element":
          return `${issue2.origin} 中有無效的值`;
        default:
          return `無效的輸入值`;
      }
    };
  };
  var init_zh_TW = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/yo.js
  function yo_default() {
    return {
      localeError: error61()
    };
  }
  var error61 = () => {
    const Sizable = {
      string: { unit: "àmi", verb: "ní" },
      file: { unit: "bytes", verb: "ní" },
      array: { unit: "nkan", verb: "ní" },
      set: { unit: "nkan", verb: "ní" },
      map: { unit: "nkan", verb: "ní" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "ẹ̀rọ ìbáwọlé",
      email: "àdírẹ́sì ìmẹ́lì",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "àkókò ISO",
      date: "ọjọ́ ISO",
      time: "àkókò ISO",
      duration: "àkókò tó pé ISO",
      ipv4: "àdírẹ́sì IPv4",
      ipv6: "àdírẹ́sì IPv6",
      mac: "àdírẹ́sì MAC",
      cidrv4: "àgbègbè IPv4",
      cidrv6: "àgbègbè IPv6",
      base64: "ọ̀rọ̀ tí a kọ́ ní base64",
      base64url: "ọ̀rọ̀ base64url",
      json_string: "ọ̀rọ̀ JSON",
      e164: "nọ́mbà E.164",
      credit_card: "nọmba kaadi gbese",
      currency_code: "koodu owó",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "ẹ̀rọ ìbáwọlé"
    };
    const TypeDictionary = {
      nan: "NaN",
      number: "nọ́mbà",
      array: "akopọ"
    };
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
          const receivedType = parsedType(issue2.input);
          const received = TypeDictionary[receivedType] ?? receivedType;
          if (/^[A-Z]/.test(issue2.expected)) {
            return `Ìbáwọlé aṣìṣe: a ní láti fi instanceof ${issue2.expected}, àmọ̀ a rí ${received}`;
          }
          return `Ìbáwọlé aṣìṣe: a ní láti fi ${expected}, àmọ̀ a rí ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Ìbáwọlé aṣìṣe: a ní láti fi ${stringifyPrimitive(issue2.values[0])}`;
          return `Àṣàyàn aṣìṣe: yan ọ̀kan lára ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Tó pọ̀ jù: a ní láti jẹ́ pé ${issue2.origin ?? "iye"} ${sizing.verb} ${adj}${issue2.maximum} ${sizing.unit}`;
          return `Tó pọ̀ jù: a ní láti jẹ́ ${adj}${issue2.maximum}`;
        }
        case "too_small": {
          const adj = issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Kéré ju: a ní láti jẹ́ pé ${issue2.origin} ${sizing.verb} ${adj}${issue2.minimum} ${sizing.unit}`;
          return `Kéré ju: a ní láti jẹ́ ${adj}${issue2.minimum}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with")
            return `Ọ̀rọ̀ aṣìṣe: gbọ́dọ̀ bẹ̀rẹ̀ pẹ̀lú "${_issue.prefix}"`;
          if (_issue.format === "ends_with")
            return `Ọ̀rọ̀ aṣìṣe: gbọ́dọ̀ parí pẹ̀lú "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Ọ̀rọ̀ aṣìṣe: gbọ́dọ̀ ní "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Ọ̀rọ̀ aṣìṣe: gbọ́dọ̀ bá àpẹẹrẹ mu ${_issue.pattern}`;
          return `Aṣìṣe: ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Nọ́mbà aṣìṣe: gbọ́dọ̀ jẹ́ èyà pípín ti ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Bọtìnì àìmọ̀: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Bọtìnì aṣìṣe nínú ${issue2.origin}`;
        case "invalid_union":
          return "Ìbáwọlé aṣìṣe";
        case "invalid_element":
          return `Iye aṣìṣe nínú ${issue2.origin}`;
        default:
          return "Ìbáwọlé aṣìṣe";
      }
    };
  };
  var init_yo = __esm(() => {
    init_util();
  });

  // node_modules/zod/v4/locales/index.js
  var exports_locales = {};
  __export(exports_locales, {
    zhTW: () => zh_TW_default,
    zhCN: () => zh_CN_default,
    yo: () => yo_default,
    vi: () => vi_default,
    uz: () => uz_default,
    ur: () => ur_default,
    uk: () => uk_default,
    ua: () => ua_default,
    tr: () => tr_default,
    tk: () => tk_default,
    th: () => th_default,
    tg: () => tg_default,
    ta: () => ta_default,
    sv: () => sv_default,
    sl: () => sl_default,
    sk: () => sk_default,
    ru: () => ru_default,
    ro: () => ro_default,
    ptBR: () => pt_BR_default,
    pt: () => pt_default,
    ps: () => ps_default,
    pl: () => pl_default,
    ota: () => ota_default,
    no: () => no_default,
    nn: () => nn_default,
    nl: () => nl_default,
    ne: () => ne_default,
    ms: () => ms_default,
    mk: () => mk_default,
    lt: () => lt_default,
    ko: () => ko_default,
    kn: () => kn_default,
    km: () => km_default,
    kh: () => kh_default,
    ka: () => ka_default,
    ja: () => ja_default,
    it: () => it_default,
    is: () => is_default,
    id: () => id_default,
    hy: () => hy_default,
    hu: () => hu_default,
    hr: () => hr_default,
    hi: () => hi_default,
    he: () => he_default,
    gu: () => gu_default,
    frCA: () => fr_CA_default,
    fr: () => fr_default,
    fi: () => fi_default,
    fa: () => fa_default,
    es: () => es_default,
    eo: () => eo_default,
    en: () => en_default,
    el: () => el_default,
    de: () => de_default,
    da: () => da_default,
    cs: () => cs_default,
    ckb: () => ckb_default,
    ca: () => ca_default,
    bn: () => bn_default,
    bg: () => bg_default,
    be: () => be_default,
    az: () => az_default,
    ar: () => ar_default
  });
  var init_locales = __esm(() => {
    init_ar();
    init_az();
    init_be();
    init_bg();
    init_bn();
    init_ca();
    init_ckb();
    init_cs();
    init_da();
    init_de();
    init_el();
    init_en();
    init_eo();
    init_es();
    init_fa();
    init_fi();
    init_fr();
    init_fr_CA();
    init_gu();
    init_he();
    init_hi();
    init_hr();
    init_hu();
    init_hy();
    init_id();
    init_is();
    init_it();
    init_ja();
    init_ka();
    init_kh();
    init_km();
    init_kn();
    init_ko();
    init_lt();
    init_mk();
    init_ms();
    init_ne();
    init_nl();
    init_nn();
    init_no();
    init_ota();
    init_ps();
    init_pl();
    init_pt();
    init_pt_BR();
    init_ro();
    init_ru();
    init_sk();
    init_sl();
    init_sv();
    init_ta();
    init_tg();
    init_th();
    init_tk();
    init_tr();
    init_ua();
    init_uk();
    init_ur();
    init_uz();
    init_vi();
    init_zh_CN();
    init_zh_TW();
    init_yo();
  });

  // node_modules/zod/v4/core/registries.js
  class $ZodRegistry {
    constructor() {
      this._map = new WeakMap;
      this._idmap = new Map;
    }
    add(schema, ..._meta) {
      const meta = _meta[0];
      this._map.set(schema, meta);
      if (meta && typeof meta === "object" && "id" in meta) {
        this._idmap.set(meta.id, schema);
      }
      return this;
    }
    clear() {
      this._map = new WeakMap;
      this._idmap = new Map;
      return this;
    }
    remove(schema) {
      const meta = this._map.get(schema);
      if (meta && typeof meta === "object" && "id" in meta) {
        this._idmap.delete(meta.id);
      }
      this._map.delete(schema);
      return this;
    }
    get(schema) {
      const p = schema._zod.parent;
      if (p) {
        const pm = { ...this.get(p) ?? {} };
        delete pm.id;
        const f = { ...pm, ...this._map.get(schema) };
        return Object.keys(f).length ? f : undefined;
      }
      return this._map.get(schema);
    }
    has(schema) {
      return this._map.has(schema);
    }
  }
  function registry() {
    return new $ZodRegistry;
  }
  var _a2, $output, $input, globalRegistry;
  var init_registries = __esm(() => {
    $output = /* @__PURE__ */ Symbol("ZodOutput");
    $input = /* @__PURE__ */ Symbol("ZodInput");
    (_a2 = globalThis).__zod_globalRegistry ?? (_a2.__zod_globalRegistry = registry());
    globalRegistry = globalThis.__zod_globalRegistry;
  });

  // node_modules/zod/v4/core/compile.js
  function compileValidator(schema, parser) {
    try {
      return compileFn(schema, { assertOnly: true });
    } catch {
      return parser;
    }
  }
  function compile(schema, options) {
    try {
      const parser = compileFn(schema);
      const clone2 = withParser(schema, parser);
      clone2._zod.bag.validator = compileValidator(schema, parser);
      return clone2;
    } catch (err) {
      if (options?.strict)
        throw err;
      return schema;
    }
  }
  function withParser(schema, parser) {
    if (isRecursiveSchema(schema)) {
      throw new ZodCompileUnsupportedError("a schema whose subtree contains a reference cycle");
    }
    const clone2 = clone(schema);
    const liveRun = schema._zod.run;
    const originalRun = liveRun.__originalRun ?? liveRun;
    const wrapped = (payload, ctx) => {
      if (ctx?.async || ctx?.direction === "backward" || ctx?.skipChecks || ctx?.[FALLBACK_FLAG]) {
        return originalRun(payload, ctx);
      }
      if (ctx && isBackEdge(ctx, payload.value)) {
        return originalRun(payload, ctx);
      }
      const out = parser(payload.value);
      if (out !== INVALID) {
        payload.value = out;
        return payload;
      }
      if (ctx)
        ctx[FALLBACK_FLAG] = true;
      return originalRun(payload, ctx);
    };
    wrapped.__originalRun = originalRun;
    clone2._zod.bag.fallbackRun = originalRun;
    clone2._zod.bag.validator = parser;
    clone2._zod.run = wrapped;
    if (!liveRun.__originalRun)
      installCompiledUserMethods(clone2, schema, parser);
    return clone2;
  }
  function installCompiledUserMethods(target, source, parser) {
    const targetAny = target;
    const sourceAny = source;
    if (typeof sourceAny.safeParse === "function") {
      const originalSafeParse = sourceAny.safeParse;
      targetAny.safeParse = (data, params) => {
        const out = parser(data);
        if (out !== INVALID) {
          return { success: true, data: out };
        }
        return originalSafeParse(data, params);
      };
    }
    if (typeof sourceAny.parse === "function") {
      const originalParse = sourceAny.parse;
      targetAny.parse = (data, params) => {
        const out = parser(data);
        if (out !== INVALID) {
          return out;
        }
        return originalParse(data, params);
      };
    }
  }
  function compileFn(schema, options) {
    let recursive2 = true;
    try {
      recursive2 = isRecursiveSchema(schema);
    } catch {}
    if (recursive2) {
      throw new ZodCompileUnsupportedError("a schema whose subtree contains a reference cycle");
    }
    const ctx = {
      constants: new Map,
      constantCounter: 0,
      varCounter: 0,
      definite: true
    };
    const doc = new Doc(["input"]);
    const outputAccessor = generateCheck(doc, ctx, schema, "input", !options?.assertOnly);
    doc.write(outputAccessor === null ? `return true;` : `return ${outputAccessor};`);
    const constantNames = ["INVALID", ...ctx.constants.keys()];
    const constantValues = [INVALID, ...ctx.constants.values()];
    const code = doc.content.join(`
`);
    const fullCode = options?.debug ? constantNames.length > 0 ? `// Constants: ${constantNames.join(", ")}
${code}` : code : "";
    const F = Function;
    const factoryCode = `return (input) => {
${code}
}`;
    let fn;
    try {
      const factory = new F(...constantNames, factoryCode);
      fn = factory(...constantValues);
    } catch (err) {
      throw new ZodCompileUnsupportedError(`this schema (generated code failed to evaluate: ${err.message})`);
    }
    if (options?.debug) {
      fn.code = fullCode;
    }
    fn.definite = ctx.definite;
    return fn;
  }
  function addConstant(ctx, value) {
    for (const [name2, v] of ctx.constants) {
      if (v === value)
        return name2;
    }
    const name = `c${ctx.constantCounter++}`;
    ctx.constants.set(name, value);
    return name;
  }
  function addUserConstant(ctx, fn) {
    ctx.definite = false;
    return addConstant(ctx, fn);
  }
  function newVar(ctx) {
    return `v${ctx.varCounter++}`;
  }
  function runtimeRun(schema, value) {
    const result = schema._zod.run({ value, issues: [] }, {});
    if (result && typeof result.then === "function")
      return INVALID;
    const r = result;
    return r.issues.length === 0 ? r.value : INVALID;
  }
  function compileChild(doc, ctx, schema, accessor, needsValue = true) {
    const contentLen = doc.content.length;
    const constantCount = ctx.constants.size;
    const constantCounter = ctx.constantCounter;
    const varCounter = ctx.varCounter;
    try {
      return generateCheck(doc, ctx, schema, accessor, needsValue);
    } catch (err) {
      if (!(err instanceof ZodCompileUnsupportedError) || !err.islandable)
        throw err;
      doc.content.length = contentLen;
      if (ctx.constants.size > constantCount) {
        const trailing = Array.from(ctx.constants.keys()).slice(constantCount);
        for (const k of trailing)
          ctx.constants.delete(k);
      }
      ctx.constantCounter = constantCounter;
      ctx.varCounter = varCounter;
      return emitRuntimeIsland(doc, ctx, schema, accessor);
    }
  }
  function emitRuntimeIsland(doc, ctx, schema, accessor) {
    ctx.definite = false;
    const schemaConst = addConstant(ctx, schema);
    const runConst = addConstant(ctx, runtimeRun);
    const outVar = newVar(ctx);
    doc.write(`const ${outVar} = ${runConst}(${schemaConst}, ${accessor});`);
    doc.write(`if (${outVar} === INVALID) return INVALID;`);
    return outVar;
  }
  function generateChecks(doc, ctx, schema, accessor) {
    const schemaChecks = schema._zod.def.checks;
    if (!schemaChecks || schemaChecks.length === 0)
      return accessor;
    let currentAccessor = accessor;
    for (const check of schemaChecks) {
      const def = check._zod.def;
      if (def.when && !WHEN_DEFAULTED_CHECKS.has(def.check)) {
        throw new ZodCompileUnsupportedError(`check with a custom "when" condition`);
      }
      switch (def.check) {
        case "greater_than":
          generateGreaterThanCheck(doc, ctx, def, currentAccessor);
          break;
        case "less_than":
          generateLessThanCheck(doc, ctx, def, currentAccessor);
          break;
        case "multiple_of":
          generateMultipleOfCheck(doc, ctx, def, currentAccessor);
          break;
        case "number_format":
          generateNumberFormatCheck(doc, def, currentAccessor);
          break;
        case "min_length": {
          const min = numericOperand(def.minimum, "min_length");
          const len = codePointLengthVar(doc, ctx, currentAccessor, `${currentAccessor}.length >= ${min} && ${currentAccessor}.length < ${def.minimum * 2}`);
          doc.write(`if (${len} < ${min}) return INVALID;`);
          break;
        }
        case "max_length": {
          const max = numericOperand(def.maximum, "max_length");
          const len = codePointLengthVar(doc, ctx, currentAccessor, `${currentAccessor}.length > ${max}`);
          doc.write(`if (${len} > ${max}) return INVALID;`);
          break;
        }
        case "length_equals": {
          const exact = numericOperand(def.length, "length_equals");
          const len = codePointLengthVar(doc, ctx, currentAccessor, `${currentAccessor}.length >= ${exact} && ${currentAccessor}.length <= ${def.length * 2}`);
          doc.write(`if (${len} !== ${exact}) return INVALID;`);
          break;
        }
        case "min_size":
          doc.write(`if (${currentAccessor}.size < ${numericOperand(def.minimum, "min_size")}) return INVALID;`);
          break;
        case "max_size":
          doc.write(`if (${currentAccessor}.size > ${numericOperand(def.maximum, "max_size")}) return INVALID;`);
          break;
        case "size_equals":
          doc.write(`if (${currentAccessor}.size !== ${numericOperand(def.size, "size_equals")}) return INVALID;`);
          break;
        case "string_format":
          currentAccessor = generateStringFormatCheck(doc, ctx, def, currentAccessor);
          break;
        case "custom":
          currentAccessor = generateCustomRefineCheck(doc, ctx, check, currentAccessor);
          break;
        case "bigint_format":
          generateBigIntFormatCheck(doc, def, currentAccessor);
          break;
        case "mime_type":
          generateMimeTypeCheck(doc, ctx, def, currentAccessor);
          break;
        case "property":
          generatePropertyCheck(doc, ctx, def, currentAccessor);
          break;
        case "properties":
          generatePropertiesChecks(doc, ctx, def, currentAccessor);
          break;
        case "overwrite": {
          const newAccessor = newVar(ctx);
          generateOverwriteCheck(doc, ctx, check, currentAccessor, newAccessor);
          currentAccessor = newAccessor;
          break;
        }
        default: {
          throw new ZodCompileUnsupportedError(`check type ${def.check}`);
        }
      }
    }
    return currentAccessor;
  }
  function codePointLengthVar(doc, ctx, accessor, inDoubt) {
    const cpLen = addConstant(ctx, codePointLength);
    const v = newVar(ctx);
    doc.write(`const ${v} = typeof ${accessor} === "string" && ${inDoubt} ? ${cpLen}(${accessor}) : ${accessor}.length;`);
    return v;
  }
  function numericOperand(value, label) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new ZodCompileUnsupportedError(`${label} bound of type ${typeof value}`);
    }
    return `${value}`;
  }
  function comparisonOperand(ctx, value) {
    if (typeof value === "bigint")
      return `${value}n`;
    if (typeof value === "number") {
      if (Number.isNaN(value))
        throw new ZodCompileUnsupportedError("comparison check with NaN bound");
      return `${value}`;
    }
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) {
        throw new ZodCompileUnsupportedError("comparison check with Invalid Date bound");
      }
      return addConstant(ctx, value);
    }
    throw new ZodCompileUnsupportedError(`comparison check bound of type ${typeof value}`);
  }
  function generateGreaterThanCheck(doc, ctx, def, accessor) {
    const op = def.inclusive ? "<" : "<=";
    doc.write(`if (${accessor} ${op} ${comparisonOperand(ctx, def.value)}) return INVALID;`);
  }
  function generateLessThanCheck(doc, ctx, def, accessor) {
    const op = def.inclusive ? ">" : ">=";
    doc.write(`if (${accessor} ${op} ${comparisonOperand(ctx, def.value)}) return INVALID;`);
  }
  function generateMultipleOfCheck(doc, ctx, def, accessor) {
    if (typeof def.value === "bigint") {
      if (def.value === BigInt(0))
        throw new ZodCompileUnsupportedError("multiple_of check with a zero divisor");
      doc.write(`if (${accessor} % ${def.value}n !== 0n) return INVALID;`);
    } else {
      const remainder = addConstant(ctx, floatSafeRemainder);
      doc.write(`if (${remainder}(${accessor}, ${numericOperand(def.value, "multiple_of")}) !== 0) return INVALID;`);
    }
  }
  function generateNumberFormatCheck(doc, def, accessor) {
    const format = def.format;
    switch (format) {
      case "safeint":
        doc.write(`if (!Number.isSafeInteger(${accessor})) return INVALID;`);
        break;
      case "int32":
        doc.write(`if (!Number.isInteger(${accessor}) || ${accessor} < -2147483648 || ${accessor} > 2147483647) return INVALID;`);
        break;
      case "uint32":
        doc.write(`if (!Number.isInteger(${accessor}) || ${accessor} < 0 || ${accessor} > 4294967295) return INVALID;`);
        break;
      case "float32":
        doc.write(`if (!Number.isFinite(${accessor}) || ${accessor} < -3.4028234663852886e38 || ${accessor} > 3.4028234663852886e38) return INVALID;`);
        break;
      case "float64":
        doc.write(`if (!Number.isFinite(${accessor})) return INVALID;`);
        break;
      default: {
        throw new ZodCompileUnsupportedError(`number format ${format}`);
      }
    }
  }
  function generateBigIntFormatCheck(doc, def, accessor) {
    const format = def.format;
    if (!format)
      return;
    switch (format) {
      case "int64":
        doc.write(`if (${accessor} < -9223372036854775808n || ${accessor} > 9223372036854775807n) return INVALID;`);
        break;
      case "uint64":
        doc.write(`if (${accessor} < 0n || ${accessor} > 18446744073709551615n) return INVALID;`);
        break;
      default: {
        throw new ZodCompileUnsupportedError(`bigint format ${format}`);
      }
    }
  }
  function generateMimeTypeCheck(doc, ctx, def, accessor) {
    const mimeTypes = def.mime;
    if (mimeTypes && mimeTypes.length > 0) {
      const mimeSet = addConstant(ctx, new Set(mimeTypes));
      doc.write(`if (!${mimeSet}.has(${accessor}.type)) return INVALID;`);
    }
  }
  function generatePropertiesChecks(doc, ctx, def, accessor) {
    if (def.when) {
      throw new ZodCompileUnsupportedError(`check with a custom "when" condition`);
    }
    doc.write(`if (${accessor} == null) return INVALID;`);
    const shape = def.shape;
    for (const key of Reflect.ownKeys(shape)) {
      const keyExpr = typeof key === "symbol" ? addConstant(ctx, key) : esc(key);
      const inputVar = newVar(ctx);
      doc.write(`const ${inputVar} = ${accessor}[${keyExpr}];`);
      compileChild(doc, ctx, shape[key], inputVar, false);
    }
  }
  function generatePropertyCheck(doc, ctx, def, accessor) {
    const propAccessor = `${accessor}[${JSON.stringify(def.property)}]`;
    generateCheck(doc, ctx, def.schema, propAccessor);
  }
  function generateOverwriteCheck(doc, ctx, check, currentAccessor, newAccessor) {
    const tx = check._zod.def.tx;
    if (!tx) {
      throw new ZodCompileUnsupportedError("overwrite check without a transform function");
    }
    if (isAsyncFunction(tx)) {
      throw new ZodCompileAsyncError("z.compile: async overwrite transforms are not supported");
    }
    const txConst = addConstant(ctx, tx);
    doc.write(`const ${newAccessor} = ${txConst}(${currentAccessor});`);
  }
  function throwAsync() {
    throw new $ZodAsyncError;
  }
  function pushIssue(issue2) {
    this.issues.push(issue2);
  }
  function generateCustomRefineCheck(doc, ctx, check, accessor) {
    const def = check._zod.def;
    if (def.fn) {
      if (isAsyncFunction(def.fn)) {
        throw new ZodCompileAsyncError("z.compile: async .refine() predicates are not supported");
      }
      const fnConst = addUserConstant(ctx, def.fn);
      const throwAsyncConst = addConstant(ctx, throwAsync);
      const resVar = newVar(ctx);
      doc.write(`const ${resVar} = ${fnConst}(${accessor});`);
      doc.write(`if (${resVar} instanceof Promise) ${throwAsyncConst}();`);
      doc.write(`if (!${resVar}) return INVALID;`);
      return accessor;
    }
    if (check._zod.check) {
      if (isAsyncFunction(check._zod.check)) {
        throw new ZodCompileAsyncError("z.compile: async .superRefine() / check functions are not supported");
      }
      const checkFn = check._zod.check;
      const helperFn = (value) => {
        const fakePayload = { value, issues: [], addIssue: pushIssue };
        const result = checkFn(fakePayload);
        if (result instanceof Promise)
          throwAsync();
        return fakePayload.issues.length === 0 ? fakePayload.value : INVALID;
      };
      const helperConst = addUserConstant(ctx, helperFn);
      const outVar = newVar(ctx);
      doc.write(`const ${outVar} = ${helperConst}(${accessor});`);
      doc.write(`if (${outVar} === INVALID) return INVALID;`);
      return outVar;
    }
    throw new ZodCompileUnsupportedError("custom check without a predicate or check function");
  }
  function generateStringFormatCheck(doc, ctx, def, accessor, needsValue = true) {
    const fmt = def.format;
    if (fmt === "base64") {
      const validator = addConstant(ctx, isValidBase64);
      doc.write(`if (!${validator}(${accessor})) return INVALID;`);
      return accessor;
    }
    if (fmt === "base64url") {
      const validator = addConstant(ctx, isValidBase64URL);
      doc.write(`if (!${validator}(${accessor})) return INVALID;`);
      return accessor;
    }
    if (fmt === "jwt") {
      const validator = addConstant(ctx, isValidJWT);
      const alg = addConstant(ctx, def.alg ?? null);
      doc.write(`if (!${validator}(${accessor}, ${alg})) return INVALID;`);
      return accessor;
    }
    if (fmt === "ipv6") {
      const validator = addConstant(ctx, isValidIPv6);
      doc.write(`if (!${validator}(${accessor})) return INVALID;`);
      return accessor;
    }
    if (fmt === "cidrv6") {
      const validator = addConstant(ctx, isValidCIDRv6);
      doc.write(`if (!${validator}(${accessor})) return INVALID;`);
      return accessor;
    }
    if (fmt === "credit_card") {
      const validator = addConstant(ctx, isValidCreditCard);
      doc.write(`if (!${validator}(${accessor})) return INVALID;`);
      return accessor;
    }
    if (fmt === "iban") {
      const validator = addConstant(ctx, isValidIBAN);
      doc.write(`if (!${validator}(${accessor})) return INVALID;`);
      return accessor;
    }
    const formatDef = def;
    if (fmt === "url" || fmt === "httpurl" || formatDef.normalize || formatDef.hostname !== undefined || formatDef.protocol !== undefined) {
      const parseConst = addConstant(ctx, validateURL);
      const defConst = addConstant(ctx, def);
      const trimVar = newVar(ctx);
      const urlVar = newVar(ctx);
      doc.write(`const ${trimVar} = ${accessor}.trim();`);
      doc.write(`const ${urlVar} = ${parseConst}(${trimVar}, ${defConst});`);
      doc.write(`if (typeof ${urlVar} === "number") return INVALID;`);
      if (formatDef.hostname !== undefined) {
        const hostnameConst = addConstant(ctx, urlHostnameOk);
        doc.write(`if (!${hostnameConst}(${urlVar}, ${defConst}.hostname)) return INVALID;`);
      }
      if (formatDef.protocol !== undefined) {
        const protocolConst = addConstant(ctx, urlProtocolOk);
        doc.write(`if (!${protocolConst}(${urlVar}, ${defConst}.protocol)) return INVALID;`);
      }
      if (!needsValue)
        return null;
      const outputVar = newVar(ctx);
      const outputExpr = formatDef.normalize ? `${urlVar}.href` : `${addConstant(ctx, stripTabAndNewline)}(${trimVar})`;
      doc.write(`const ${outputVar} = ${outputExpr};`);
      return outputVar;
    }
    const customFn = def.fn;
    if (customFn) {
      if (isAsyncFunction(customFn))
        throw new ZodCompileUnsupportedError(`async string format ${fmt}`);
      const fnConst = addConstant(ctx, customFn);
      doc.write(`if (!${fnConst}(${accessor})) return INVALID;`);
      return accessor;
    }
    if (PATTERN_IS_COMPLETE.has(fmt) && def.pattern) {
      const patternConst = addConstant(ctx, def.pattern);
      doc.write(`${patternConst}.lastIndex = 0;`);
      doc.write(`if (!${patternConst}.test(${accessor})) return INVALID;`);
      return accessor;
    }
    const format = def.format;
    switch (format) {
      case "regex":
        throw new ZodCompileUnsupportedError("regex format without a pattern");
      case "lowercase":
        doc.write(`if (${accessor} !== ${accessor}.toLowerCase()) return INVALID;`);
        break;
      case "uppercase":
        doc.write(`if (${accessor} !== ${accessor}.toUpperCase()) return INVALID;`);
        break;
      case "includes":
        doc.write(`if (!${accessor}.includes(${esc(def.includes)})) return INVALID;`);
        break;
      case "starts_with": {
        const prefix = def.prefix;
        doc.write(`if (${accessor}.slice(0, ${prefix.length}) !== ${esc(prefix)}) return INVALID;`);
        break;
      }
      case "ends_with": {
        const suffix = def.suffix;
        doc.write(`if (${accessor}.slice(-${suffix.length}) !== ${esc(suffix)}) return INVALID;`);
        break;
      }
      default: {
        throw new ZodCompileUnsupportedError(`string format ${format}`);
      }
    }
    return accessor;
  }
  function generateCheck(doc, ctx, schema, accessor, needsValue = true) {
    const def = schema._zod.def;
    const type = def.type;
    if (def.coerce) {
      throw new ZodCompileUnsupportedError(`coercion (z.coerce.${type}())`);
    }
    const buildsValue = needsValue || !!def.checks?.length;
    let typeAccessor;
    switch (type) {
      case "string":
        typeAccessor = generateStringCheck(doc, ctx, schema, accessor, buildsValue);
        break;
      case "number":
        typeAccessor = generateNumberCheck(doc, schema, accessor);
        break;
      case "boolean":
        typeAccessor = generateBooleanCheck(doc, accessor);
        break;
      case "bigint":
        typeAccessor = generateBigIntCheck(doc, schema, accessor);
        break;
      case "symbol":
        typeAccessor = generateSymbolCheck(doc, accessor);
        break;
      case "undefined":
        typeAccessor = generateUndefinedCheck(doc, accessor);
        break;
      case "null":
        typeAccessor = generateNullCheck(doc, accessor);
        break;
      case "any":
      case "unknown":
        typeAccessor = accessor;
        break;
      case "never":
        doc.write("return INVALID;");
        typeAccessor = accessor;
        break;
      case "void":
        typeAccessor = generateVoidCheck(doc, accessor);
        break;
      case "nan":
        typeAccessor = generateNaNCheck(doc, accessor);
        break;
      case "date":
        typeAccessor = generateDateCheck(doc, accessor);
        break;
      case "object":
        typeAccessor = generateObjectCheck(doc, ctx, schema, accessor, buildsValue);
        break;
      case "optional":
        typeAccessor = generateOptionalCheck(doc, ctx, schema, accessor, buildsValue);
        break;
      case "nullable":
        typeAccessor = generateNullableCheck(doc, ctx, schema, accessor, buildsValue);
        break;
      case "array":
        typeAccessor = generateArrayCheck(doc, ctx, schema, accessor, buildsValue);
        break;
      case "literal":
        typeAccessor = generateLiteralCheck(doc, ctx, schema, accessor);
        break;
      case "enum":
        typeAccessor = generateEnumCheck(doc, ctx, schema, accessor);
        break;
      case "readonly": {
        const innerOut = generateWrapperCheck(doc, ctx, schema, accessor);
        const frozenVar = newVar(ctx);
        doc.write(`const ${frozenVar} = Object.freeze(${innerOut});`);
        typeAccessor = frozenVar;
        break;
      }
      case "success":
        generateWrapperCheck(doc, ctx, schema, accessor);
        typeAccessor = "true";
        break;
      case "default":
      case "prefault":
        typeAccessor = generateDefaultCheck(doc, ctx, schema, accessor);
        break;
      case "nonoptional":
        typeAccessor = generateNonOptionalCheck(doc, ctx, schema, accessor);
        break;
      case "tuple":
        typeAccessor = generateTupleCheck(doc, ctx, schema, accessor);
        break;
      case "union":
        typeAccessor = generateUnionCheck(doc, ctx, schema, accessor);
        break;
      case "intersection":
        typeAccessor = generateIntersectionCheck(doc, ctx, schema, accessor);
        break;
      case "record":
        typeAccessor = generateRecordCheck(doc, ctx, schema, accessor);
        break;
      case "map":
        typeAccessor = generateMapCheck(doc, ctx, schema, accessor);
        break;
      case "set":
        typeAccessor = generateSetCheck(doc, ctx, schema, accessor);
        break;
      case "file":
        typeAccessor = generateFileCheck(doc, accessor);
        break;
      case "template_literal":
        typeAccessor = generateTemplateLiteralCheck(doc, ctx, schema, accessor);
        break;
      case "lazy":
        typeAccessor = generateLazyCheck(doc, ctx, schema, accessor);
        break;
      case "pipe":
        typeAccessor = generatePipeCheck(doc, ctx, schema, accessor);
        break;
      case "custom":
        typeAccessor = generateCustomCheck(doc, ctx, schema, accessor);
        break;
      case "transform":
        typeAccessor = generateTransformCheck(doc, ctx, schema, accessor);
        break;
      case "catch":
        typeAccessor = generateCatchCheck(doc, ctx, schema, accessor);
        break;
      default: {
        throw new ZodCompileUnsupportedError(`schema type ${type}`);
      }
    }
    if (typeAccessor === null)
      return null;
    return generateChecks(doc, ctx, schema, typeAccessor);
  }
  function generateStringCheck(doc, ctx, schema, accessor, needsValue = true) {
    doc.write(`if (typeof ${accessor} !== "string") return INVALID;`);
    const def = schema._zod.def;
    if (def.format === undefined)
      return accessor;
    return generateStringFormatCheck(doc, ctx, def, accessor, needsValue);
  }
  function generateNumberCheck(doc, schema, accessor) {
    doc.write(`if (typeof ${accessor} !== "number" || !Number.isFinite(${accessor})) return INVALID;`);
    const def = schema._zod.def;
    if (def.check === "number_format" && def.format) {
      generateNumberFormatCheck(doc, { format: def.format }, accessor);
    }
    return accessor;
  }
  function generateBooleanCheck(doc, accessor) {
    doc.write(`if (typeof ${accessor} !== "boolean") return INVALID;`);
    return accessor;
  }
  function generateBigIntCheck(doc, schema, accessor) {
    doc.write(`if (typeof ${accessor} !== "bigint") return INVALID;`);
    const def = schema._zod.def;
    if (def.format) {
      switch (def.format) {
        case "int64":
          doc.write(`if (${accessor} < -9223372036854775808n || ${accessor} > 9223372036854775807n) return INVALID;`);
          break;
        case "uint64":
          doc.write(`if (${accessor} < 0n || ${accessor} > 18446744073709551615n) return INVALID;`);
          break;
      }
    }
    return accessor;
  }
  function generateSymbolCheck(doc, accessor) {
    doc.write(`if (typeof ${accessor} !== "symbol") return INVALID;`);
    return accessor;
  }
  function generateUndefinedCheck(doc, accessor) {
    doc.write(`if (${accessor} !== undefined) return INVALID;`);
    return accessor;
  }
  function generateNullCheck(doc, accessor) {
    doc.write(`if (${accessor} !== null) return INVALID;`);
    return accessor;
  }
  function generateVoidCheck(doc, accessor) {
    doc.write(`if (${accessor} !== undefined) return INVALID;`);
    return accessor;
  }
  function generateNaNCheck(doc, accessor) {
    doc.write(`if (typeof ${accessor} !== "number" || !Number.isNaN(${accessor})) return INVALID;`);
    return accessor;
  }
  function generateDateCheck(doc, accessor) {
    doc.write(`if (!(${accessor} instanceof Date) || Number.isNaN(${accessor}.getTime())) return INVALID;`);
    return accessor;
  }
  function generateObjectCheck(doc, ctx, schema, accessor, buildsValue = true) {
    const def = schema._zod.def;
    doc.write(`if (typeof ${accessor} !== "object" || ${accessor} === null || Array.isArray(${accessor})) return INVALID;`);
    const shape = def.shape;
    const keys = Object.keys(shape);
    const symbolKeys = Object.getOwnPropertySymbols(shape);
    const allKeys = symbolKeys.length ? [...keys, ...symbolKeys] : keys;
    const keyExpr = (k) => typeof k === "symbol" ? addConstant(ctx, k) : esc(k);
    const propKey = (k) => typeof k === "symbol" ? `[${keyExpr(k)}]` : esc(k);
    const propShape = shape;
    if (keys.includes("__proto__")) {
      throw new ZodCompileUnsupportedError('object shape key "__proto__"');
    }
    const propOutputs = new Map;
    for (const key of allKeys) {
      const propSchema = propShape[key];
      const kx = keyExpr(key);
      const inputVar = newVar(ctx);
      doc.write(`const ${inputVar} = ${accessor}[${kx}];`);
      if (propSchema._zod.optin !== undefined) {
        const outputVar2 = newVar(ctx);
        doc.write(`let ${outputVar2} = (() => {`);
        doc.indented((d) => {
          const outputAccessor = compileChild(d, ctx, propSchema, inputVar);
          d.write(`return ${outputAccessor};`);
        });
        doc.write(`})();`);
        if (propSchema._zod.optout === "optional") {
          doc.write(`if (${outputVar2} === INVALID) {`);
          doc.indented((d) => {
            d.write(`if (${kx} in ${accessor}) return INVALID;`);
            d.write(`${outputVar2} = undefined;`);
          });
          doc.write(`}`);
        } else {
          doc.write(`if (${outputVar2} === INVALID) return INVALID;`);
        }
        propOutputs.set(key, outputVar2);
      } else {
        if (requiresPresenceCheck(propSchema)) {
          doc.write(`if (!(${kx} in ${accessor})) return INVALID;`);
        }
        const outputAccessor = compileChild(doc, ctx, propSchema, inputVar, buildsValue);
        if (outputAccessor !== null)
          propOutputs.set(key, outputAccessor);
      }
    }
    const catchall = def.catchall;
    let unknownKeysMode = "none";
    if (catchall) {
      const catchallType = catchall._zod.def.type;
      if (catchallType === "never") {
        const condition = keys.map((k) => `k !== ${esc(k)}`).join(" && ") || "true";
        doc.write(`for (const k in ${accessor}) {`);
        doc.indented((d) => {
          d.write(`if (${condition}) return INVALID;`);
        });
        doc.write(`}`);
      } else if ((catchallType === "unknown" || catchallType === "any") && !catchall._zod.def.checks?.length) {
        unknownKeysMode = "passthrough";
      } else {
        unknownKeysMode = "schema";
      }
    }
    const outputVar = newVar(ctx);
    const hasConditionalKeys = allKeys.some((k) => mayOmitUndefined(propShape[k]) || dropsWhenAbsent(propShape[k]));
    if (!buildsValue) {
      if (unknownKeysMode === "schema") {
        const knownSet = keys.length > 0 ? addConstant(ctx, new Set(keys)) : null;
        doc.write(`for (const k in ${accessor}) {`);
        doc.indented((d) => {
          d.write(`if (k === "__proto__") continue;`);
          if (knownSet)
            d.write(`if (${knownSet}.has(k)) continue;`);
          const valVar = newVar(ctx);
          d.write(`const ${valVar} = ${accessor}[k];`);
          compileChild(d, ctx, catchall, valVar, false);
        });
        doc.write(`}`);
      }
      return null;
    }
    if (!hasConditionalKeys) {
      const propLiterals = allKeys.map((k) => `${propKey(k)}: ${propOutputs.get(k)}`).join(", ");
      doc.write(`const ${outputVar} = { ${propLiterals} };`);
    } else {
      doc.write(`const ${outputVar} = {};`);
      for (const k of allKeys) {
        const kx = keyExpr(k);
        const out = propOutputs.get(k);
        if (dropsWhenAbsent(propShape[k])) {
          doc.write(`if (${kx} in ${accessor}) ${outputVar}[${kx}] = ${out};`);
        } else if (mayOmitUndefined(propShape[k])) {
          doc.write(`if (${out} !== undefined || ${kx} in ${accessor}) ${outputVar}[${kx}] = ${out};`);
        } else {
          doc.write(`${outputVar}[${kx}] = ${out};`);
        }
      }
    }
    if (unknownKeysMode !== "none") {
      const knownSet = keys.length > 0 ? addConstant(ctx, new Set(keys)) : null;
      doc.write(`for (const k in ${accessor}) {`);
      doc.indented((d) => {
        d.write(`if (k === "__proto__") continue;`);
        if (knownSet)
          d.write(`if (${knownSet}.has(k)) continue;`);
        if (unknownKeysMode === "passthrough") {
          d.write(`${outputVar}[k] = ${accessor}[k];`);
        } else {
          const valVar = newVar(ctx);
          d.write(`const ${valVar} = ${accessor}[k];`);
          const catchallOut = compileChild(d, ctx, catchall, valVar);
          d.write(`${outputVar}[k] = ${catchallOut};`);
        }
      });
      doc.write(`}`);
    }
    return outputVar;
  }
  function generateOptionalCheck(doc, ctx, schema, accessor, buildsValue = true) {
    const def = schema._zod.def;
    if (isExactOptional(schema)) {
      return generateCheck(doc, ctx, def.innerType, accessor, buildsValue);
    }
    if (def.innerType._zod.optin === "defaulted") {
      const outputVar2 = newVar(ctx);
      const branchVar = newVar(ctx);
      doc.write(`let ${outputVar2};`);
      doc.write(`if (${accessor} === undefined) {`);
      doc.indented((d) => {
        d.write(`const ${branchVar} = (() => {`);
        d.indented((d2) => {
          const innerOutput = generateCheck(d2, ctx, def.innerType, accessor);
          d2.write(`return ${innerOutput};`);
        });
        d.write(`})();`);
        d.write(`if (${branchVar} !== INVALID) ${outputVar2} = ${branchVar};`);
      });
      doc.write(`} else {`);
      doc.indented((d) => {
        const innerOutput = generateCheck(d, ctx, def.innerType, accessor);
        d.write(`${outputVar2} = ${innerOutput};`);
      });
      doc.write(`}`);
      return outputVar2;
    }
    const outputVar = buildsValue ? newVar(ctx) : null;
    if (outputVar)
      doc.write(`let ${outputVar};`);
    doc.write(`if (${accessor} !== undefined) {`);
    doc.indented((d) => {
      const innerOutput = generateCheck(d, ctx, def.innerType, accessor, buildsValue);
      if (outputVar && innerOutput !== null)
        d.write(`${outputVar} = ${innerOutput};`);
    });
    doc.write(`}`);
    return outputVar;
  }
  function isExactOptional(schema) {
    return schema._zod.traits?.has("$ZodExactOptional") === true;
  }
  function requiresPresenceCheck(schema) {
    return schema._zod.optin === undefined && fastPathAcceptsAbsence(schema);
  }
  function fastPathAcceptsAbsence(schema) {
    if (schema._zod.def.coerce)
      return true;
    const def = schema._zod.def;
    switch (def.type) {
      case "any":
      case "unknown":
      case "undefined":
      case "void":
      case "default":
      case "prefault":
      case "transform":
      case "custom":
      case "lazy":
        return true;
      case "string":
      case "number":
      case "boolean":
      case "bigint":
      case "symbol":
      case "null":
      case "never":
      case "nan":
      case "date":
      case "object":
      case "array":
      case "tuple":
      case "record":
      case "map":
      case "set":
      case "file":
      case "template_literal":
        return false;
      case "nonoptional":
        return def.innerType ? fastPathAcceptsAbsence(def.innerType) : false;
      case "literal":
        return !!def.values?.includes(undefined);
      case "enum":
        return !!schema._zod.values?.has(undefined);
      case "optional":
      case "nullable":
      case "readonly":
      case "success":
        return def.innerType ? fastPathAcceptsAbsence(def.innerType) : true;
      case "catch":
        return true;
      case "union":
        return def.options ? def.options.some(fastPathAcceptsAbsence) : true;
      case "intersection":
        if (!def.left || !def.right)
          return true;
        return fastPathAcceptsAbsence(def.left) && fastPathAcceptsAbsence(def.right);
      case "pipe":
        return def.in ? fastPathAcceptsAbsence(def.in) : true;
      default:
        return true;
    }
  }
  function dropsWhenAbsent(schema) {
    return schema._zod.optin === "optional" && schema._zod.optout === "optional";
  }
  function mayOmitUndefined(schema) {
    return (schema._zod.optin !== "defaulted" || schema._zod.optout === "optional") && mayOutputUndefined(schema);
  }
  function mayOutputUndefined(schema) {
    const def = schema._zod.def;
    switch (def.type) {
      case "string":
      case "number":
      case "boolean":
      case "bigint":
      case "symbol":
      case "null":
      case "nan":
      case "date":
      case "object":
      case "array":
      case "tuple":
      case "record":
      case "map":
      case "set":
      case "file":
      case "template_literal":
      case "never":
      case "success":
        return false;
      case "literal":
        return !!def.values?.includes(undefined);
      case "enum":
        return !!schema._zod.values?.has(undefined);
      case "optional":
        return true;
      case "nullable":
      case "readonly":
      case "nonoptional":
        return def.innerType ? mayOutputUndefined(def.innerType) : true;
      case "union":
        return def.options ? def.options.some(mayOutputUndefined) : true;
      case "intersection":
        return !def.left || !def.right || mayOutputUndefined(def.left) || mayOutputUndefined(def.right);
      case "pipe":
        return def.out ? mayOutputUndefined(def.out) : true;
      default:
        return true;
    }
  }
  function generateNullableCheck(doc, ctx, schema, accessor, buildsValue = true) {
    const def = schema._zod.def;
    const outputVar = buildsValue ? newVar(ctx) : null;
    if (outputVar)
      doc.write(`let ${outputVar} = null;`);
    doc.write(`if (${accessor} !== null) {`);
    doc.indented((d) => {
      const innerOutput = generateCheck(d, ctx, def.innerType, accessor, buildsValue);
      if (outputVar && innerOutput !== null)
        d.write(`${outputVar} = ${innerOutput};`);
    });
    doc.write(`}`);
    return outputVar;
  }
  function generateSizeGate(doc, schema, size) {
    for (const [max, check] of sizeCaps(schema._zod.def.checks)) {
      doc.write(`if (${size} > ${numericOperand(max, check._zod.def.check)}) return INVALID;`);
    }
  }
  function generateArrayCheck(doc, ctx, schema, accessor, buildsValue = true) {
    const def = schema._zod.def;
    doc.write(`if (!Array.isArray(${accessor})) return INVALID;`);
    generateSizeGate(doc, schema, `${accessor}.length`);
    const outputVar = buildsValue ? newVar(ctx) : null;
    const iVar = newVar(ctx);
    const elemVar = newVar(ctx);
    if (outputVar)
      doc.write(`const ${outputVar} = new Array(${accessor}.length);`);
    doc.write(`for (let ${iVar} = 0; ${iVar} < ${accessor}.length; ${iVar}++) {`);
    doc.indented((d) => {
      d.write(`const ${elemVar} = ${accessor}[${iVar}];`);
      const elemOutput = compileChild(d, ctx, def.element, elemVar, buildsValue);
      if (outputVar && elemOutput !== null)
        d.write(`${outputVar}[${iVar}] = ${elemOutput};`);
    });
    doc.write(`}`);
    return outputVar;
  }
  function generateLiteralCheck(doc, ctx, schema, accessor) {
    const def = schema._zod.def;
    const values = def.values;
    if (values.length !== 1) {
      const literalSet = addConstant(ctx, new Set(values));
      doc.write(`if (!${literalSet}.has(${accessor})) return INVALID;`);
      return accessor;
    }
    const value = values[0];
    if (typeof value === "number" && Number.isNaN(value)) {
      const literalSet = addConstant(ctx, new Set(values));
      doc.write(`if (!${literalSet}.has(${accessor})) return INVALID;`);
      return accessor;
    }
    if (typeof value === "string") {
      doc.write(`if (${accessor} !== ${esc(value)}) return INVALID;`);
    } else if (typeof value === "number" || typeof value === "boolean") {
      doc.write(`if (${accessor} !== ${value}) return INVALID;`);
    } else if (value === null) {
      doc.write(`if (${accessor} !== null) return INVALID;`);
    } else if (value === undefined) {
      doc.write(`if (${accessor} !== undefined) return INVALID;`);
    } else if (typeof value === "bigint") {
      doc.write(`if (${accessor} !== ${value}n) return INVALID;`);
    } else {
      throw new ZodCompileUnsupportedError(`literal type ${typeof value}`);
    }
    return accessor;
  }
  function generateEnumCheck(doc, ctx, schema, accessor) {
    const values = schema._zod.values;
    if (!values) {
      throw new ZodCompileUnsupportedError("enum schema without enumerated values");
    }
    const enumSet = addConstant(ctx, values);
    doc.write(`if (!${enumSet}.has(${accessor})) return INVALID;`);
    return accessor;
  }
  function generateWrapperCheck(doc, ctx, schema, accessor) {
    const def = schema._zod.def;
    return generateCheck(doc, ctx, def.innerType, accessor);
  }
  function generateDefaultCheck(doc, ctx, schema, accessor) {
    const def = schema._zod.def;
    const descriptor = Object.getOwnPropertyDescriptor(schema._zod.def, "defaultValue");
    const defaultGetter = descriptor ? () => schema._zod.def.defaultValue : undefined;
    if (schema._zod.def.type === "prefault") {
      if (!defaultGetter) {
        return generateCheck(doc, ctx, def.innerType, accessor);
      }
      const defaultFn = addConstant(ctx, defaultGetter);
      const inputVar = newVar(ctx);
      doc.write(`let ${inputVar} = ${accessor};`);
      doc.write(`if (${accessor} === undefined) ${inputVar} = ${defaultFn}();`);
      return generateCheck(doc, ctx, def.innerType, inputVar);
    }
    const outputVar = newVar(ctx);
    if (defaultGetter) {
      const defaultFn = addConstant(ctx, defaultGetter);
      const cloneFn = addConstant(ctx, shallowClone);
      doc.write(`let ${outputVar};`);
      doc.write(`if (${accessor} === undefined) {`);
      doc.indented((d) => {
        d.write(`${outputVar} = ${cloneFn}(${defaultFn}());`);
      });
      doc.write(`} else {`);
      doc.indented((d) => {
        const innerOutput = generateCheck(d, ctx, def.innerType, accessor);
        d.write(`${outputVar} = ${innerOutput} === undefined ? ${cloneFn}(${defaultFn}()) : ${innerOutput};`);
      });
      doc.write(`}`);
    } else {
      doc.write(`let ${outputVar};`);
      doc.write(`if (${accessor} !== undefined) {`);
      doc.indented((d) => {
        const innerOutput = generateCheck(d, ctx, def.innerType, accessor);
        d.write(`${outputVar} = ${innerOutput};`);
      });
      doc.write(`}`);
    }
    return outputVar;
  }
  function generateNonOptionalCheck(doc, ctx, schema, accessor) {
    const def = schema._zod.def;
    const innerOutput = generateCheck(doc, ctx, def.innerType, accessor);
    const outputVar = newVar(ctx);
    doc.write(`const ${outputVar} = ${innerOutput};`);
    doc.write(`if (${outputVar} === undefined) return INVALID;`);
    return outputVar;
  }
  function generateTupleCheck(doc, ctx, schema, accessor) {
    const def = schema._zod.def;
    const items = def.items;
    const rest = def.rest;
    doc.write(`if (!Array.isArray(${accessor})) return INVALID;`);
    const optinStart = getTupleOptStart2(items, "optin");
    const optoutStart = getTupleOptStart2(items, "optout");
    if (rest) {
      doc.write(`if (${accessor}.length < ${optinStart}) return INVALID;`);
    } else {
      doc.write(`if (${accessor}.length < ${optinStart} || ${accessor}.length > ${items.length}) return INVALID;`);
    }
    const outputVar = newVar(ctx);
    doc.write(`const ${outputVar} = [];`);
    for (let i = 0;i < items.length; i++) {
      const itemSchema = items[i];
      if (i >= optoutStart) {
        doc.write(`if (${outputVar}.length === ${i}) {`);
        doc.indented((d) => {
          d.write(`if (${i} < ${accessor}.length) {`);
          d.indented((d2) => {
            const elemVar = newVar(ctx);
            d2.write(`const ${elemVar} = ${accessor}[${i}];`);
            const elemOutput = compileChild(d2, ctx, itemSchema, elemVar);
            d2.write(`${outputVar}[${i}] = ${elemOutput};`);
          });
          d.write(`} else {`);
          d.indented((d2) => {
            if (dropsWhenAbsent(itemSchema)) {
              d2.write(`${outputVar}.length = ${i};`);
              return;
            }
            const elemVar = newVar(ctx);
            const branchVar = newVar(ctx);
            d2.write(`const ${elemVar} = undefined;`);
            d2.write(`const ${branchVar} = (() => {`);
            d2.indented((d3) => {
              const elemOutput = compileChild(d3, ctx, itemSchema, elemVar);
              d3.write(`return ${elemOutput};`);
            });
            d2.write(`})();`);
            d2.write(`if (${branchVar} === INVALID || ${branchVar} === undefined) ${outputVar}.length = ${i};`);
            d2.write(`else ${outputVar}[${i}] = ${branchVar};`);
          });
          d.write(`}`);
        });
        doc.write(`}`);
      } else {
        const elemVar = newVar(ctx);
        doc.write(`const ${elemVar} = ${accessor}[${i}];`);
        const elemOutput = compileChild(doc, ctx, itemSchema, elemVar);
        doc.write(`${outputVar}[${i}] = ${elemOutput};`);
      }
    }
    if (rest) {
      const iVar = newVar(ctx);
      const elemVar = newVar(ctx);
      doc.write(`for (let ${iVar} = ${items.length}; ${iVar} < ${accessor}.length; ${iVar}++) {`);
      doc.indented((d) => {
        d.write(`const ${elemVar} = ${accessor}[${iVar}];`);
        const elemOutput = compileChild(d, ctx, rest, elemVar);
        d.write(`${outputVar}[${iVar}] = ${elemOutput};`);
      });
      doc.write(`}`);
    }
    return outputVar;
  }
  function getTupleOptStart2(items, key) {
    for (let i = items.length - 1;i >= 0; i--) {
      const omittable = key === "optin" ? items[i]._zod.optin !== undefined : items[i]._zod.optout === "optional";
      if (!omittable)
        return i + 1;
    }
    return 0;
  }
  function generateUnionCheck(doc, ctx, schema, accessor) {
    const def = schema._zod.def;
    const options = def.options;
    if (def.discriminator) {
      return generateDiscriminatedUnionCheck(doc, ctx, def, accessor);
    }
    if (def.inclusive === false) {
      throw new ZodCompileUnsupportedError("exclusive unions (z.xor)");
    }
    if (options.length === 0) {
      doc.write("return INVALID;");
      return accessor;
    }
    if (options.length === 1) {
      return generateCheck(doc, ctx, options[0], accessor);
    }
    const allLiterals = options.every((opt) => opt._zod.def.type === "literal" && !opt._zod.def.checks?.length);
    if (allLiterals) {
      const values = new Set(options.flatMap((opt) => opt._zod.def.values));
      const valuesConst = addConstant(ctx, values);
      doc.write(`if (!${valuesConst}.has(${accessor})) return INVALID;`);
      return accessor;
    }
    const outputVar = newVar(ctx);
    doc.write(`let ${outputVar};`);
    for (let i = 0;i < options.length; i++) {
      const opt = options[i];
      if (i === 0) {
        doc.write(`${outputVar} = (() => {`);
      } else {
        doc.write(`if (${outputVar} === INVALID) ${outputVar} = (() => {`);
      }
      doc.indented((d) => {
        const branchOutput = generateCheck(d, ctx, opt, accessor);
        d.write(`return ${branchOutput};`);
      });
      doc.write(`})();`);
    }
    doc.write(`if (${outputVar} === INVALID) return INVALID;`);
    return outputVar;
  }
  function generateDiscriminatedUnionCheck(doc, ctx, def, accessor) {
    if (def.unionFallback) {
      throw new ZodCompileUnsupportedError("discriminated union with unionFallback");
    }
    if (def.options.length === 0) {
      doc.write("return INVALID;");
      return accessor;
    }
    const discVar = newVar(ctx);
    const outputVar = newVar(ctx);
    doc.write(`const ${discVar} = ${accessor}?.[${esc(def.discriminator)}];`);
    doc.write(`let ${outputVar};`);
    let firstBranch = true;
    const claimed = new Set;
    for (const option of def.options) {
      const values = option._zod.propValues?.[def.discriminator];
      if (!values || values.size === 0) {
        throw new ZodCompileUnsupportedError("discriminated union option without static discriminator values");
      }
      for (const value of values) {
        if (claimed.has(value)) {
          throw new ZodCompileUnsupportedError(`duplicate discriminator value ${String(value)}`);
        }
        claimed.add(value);
      }
      const conditions = Array.from(values, (value) => literalEquality(ctx, discVar, value));
      const prefix = firstBranch ? "if" : "else if";
      doc.write(`${prefix} (${conditions.join(" || ")}) {`);
      doc.indented((d) => {
        const branchOutput = generateCheck(d, ctx, option, accessor);
        d.write(`${outputVar} = ${branchOutput};`);
      });
      doc.write(`}`);
      firstBranch = false;
    }
    doc.write(`else { return INVALID; }`);
    return outputVar;
  }
  function literalEquality(ctx, accessor, value) {
    if (typeof value === "string")
      return `${accessor} === ${esc(value)}`;
    if (typeof value === "number") {
      if (Number.isNaN(value))
        return `Number.isNaN(${accessor})`;
      return `${accessor} === ${value}`;
    }
    if (typeof value === "boolean")
      return `${accessor} === ${value}`;
    if (value === null)
      return `${accessor} === null`;
    if (value === undefined)
      return `${accessor} === undefined`;
    if (typeof value === "bigint")
      return `${accessor} === ${value}n`;
    if (typeof value === "symbol") {
      const symbolConst = addConstant(ctx, value);
      return `${accessor} === ${symbolConst}`;
    }
    throw new ZodCompileUnsupportedError(`literal discriminator value ${String(value)}`);
  }
  function generateIntersectionCheck(doc, ctx, schema, accessor) {
    const def = schema._zod.def;
    ctx.definite = false;
    const leftOutput = compileChild(doc, ctx, def.left, accessor);
    const rightOutput = compileChild(doc, ctx, def.right, accessor);
    const mergeConst = addConstant(ctx, mergeValues);
    const mergedVar = newVar(ctx);
    doc.write(`const ${mergedVar} = ${mergeConst}(${leftOutput}, ${rightOutput});`);
    doc.write(`if (!${mergedVar}.valid) return INVALID;`);
    return `${mergedVar}.data`;
  }
  function generateRecordCheck(doc, ctx, schema, accessor) {
    const def = schema._zod.def;
    const isPlainObjectConst = addConstant(ctx, isPlainObject);
    doc.write(`if (!${isPlainObjectConst}(${accessor})) return INVALID;`);
    const outputVar = newVar(ctx);
    const kVar = newVar(ctx);
    const valVar = newVar(ctx);
    doc.write(`const ${outputVar} = {};`);
    const recordDef = def;
    const keyValues = recordDef.partial ? undefined : def.keyType._zod.values;
    if (keyValues) {
      const inputKeys = [];
      for (const key of keyValues) {
        if (!(typeof key === "string" || typeof key === "number" || typeof key === "symbol")) {
          throw new ZodCompileUnsupportedError(`record key value ${String(key)}`);
        }
        const inputKey = typeof key === "number" ? key.toString() : key;
        if (inputKey === "__proto__") {
          throw new ZodCompileUnsupportedError('record key "__proto__"');
        }
        inputKeys.push(inputKey);
        const keyConst = addConstant(ctx, key);
        const outKey = generateCheck(doc, ctx, def.keyType, keyConst);
        const valueVar = newVar(ctx);
        doc.write(`const ${valueVar} = ${accessor}[${literalPropertyKey(ctx, inputKey)}];`);
        const valOutput = compileChild(doc, ctx, def.valueType, valueVar);
        doc.write(`${outputVar}[${outKey}] = ${valOutput};`);
      }
      const knownKeysConst = addConstant(ctx, new Set(inputKeys));
      doc.write(`for (const ${kVar} in ${accessor}) {`);
      doc.indented((d) => {
        d.write(`if (${knownKeysConst}.has(${kVar})) continue;`);
        if (recordDef.mode === "loose") {
          d.write(`if (${kVar} !== "__proto__") ${outputVar}[${kVar}] = ${accessor}[${kVar}];`);
        } else {
          d.write(`return INVALID;`);
        }
      });
      doc.write(`}`);
      return outputVar;
    }
    const keyDef = def.keyType._zod.def;
    const keyIsBareString = keyDef.type === "string" && keyDef.format === undefined && !keyDef.coerce && (keyDef.checks?.length ?? 0) === 0;
    if (!keyIsBareString) {
      const isLoose = def.mode === "loose";
      const keyFn = compileFn(def.keyType);
      if (keyFn.definite === false)
        ctx.definite = false;
      const keyFast = addConstant(ctx, keyFn);
      const numericConst = addConstant(ctx, number);
      const outKeyVar = newVar(ctx);
      emitOwnKeys(doc, ctx, accessor, kVar, (d) => {
        d.write(`let ${outKeyVar} = ${keyFast}(${kVar});`);
        d.write(`if (${outKeyVar} === INVALID && typeof ${kVar} === "string" && ${numericConst}.test(${kVar})) ${outKeyVar} = ${keyFast}(Number(${kVar}));`);
        if (isLoose) {
          d.write(`if (${outKeyVar} === INVALID) { ${outputVar}[${kVar}] = ${accessor}[${kVar}]; continue; }`);
        } else {
          d.write(`if (${outKeyVar} === INVALID) return INVALID;`);
        }
        d.write(`if (${outKeyVar} === "__proto__") continue;`);
        const valueVar = newVar(ctx);
        d.write(`const ${valueVar} = ${accessor}[${kVar}];`);
        const valOutput = compileChild(d, ctx, def.valueType, valueVar);
        d.write(`${outputVar}[${outKeyVar}] = ${valOutput};`);
      });
      return outputVar;
    }
    emitOwnKeys(doc, ctx, accessor, kVar, (d) => {
      d.write(`const ${valVar} = ${accessor}[${kVar}];`);
      const valOutput = compileChild(d, ctx, def.valueType, valVar);
      d.write(`${outputVar}[${kVar}] = ${valOutput};`);
    }, `return INVALID;`);
    return outputVar;
  }
  function emitOwnKeys(doc, ctx, accessor, kVar, body, onSymbol) {
    const propIsEnumerableConst = addConstant(ctx, Object.prototype.propertyIsEnumerable);
    const symsVar = newVar(ctx);
    const keysVar = newVar(ctx);
    const iVar = newVar(ctx);
    doc.write(`const ${symsVar} = Object.getOwnPropertySymbols(${accessor});`);
    doc.write(`const ${keysVar} = Object.getOwnPropertyNames(${accessor});`);
    doc.write(`for (let ${iVar} = 0; ${iVar} < ${keysVar}.length; ${iVar}++) {`);
    doc.indented((d) => {
      d.write(`const ${kVar} = ${keysVar}[${iVar}];`);
      d.write(`if (${kVar} === "__proto__" || !${propIsEnumerableConst}.call(${accessor}, ${kVar})) continue;`);
      body(d);
    });
    doc.write(`}`);
    doc.write(`for (let ${iVar} = 0; ${iVar} < ${symsVar}.length; ${iVar}++) {`);
    doc.indented((d) => {
      d.write(`const ${kVar} = ${symsVar}[${iVar}];`);
      d.write(`if (!${propIsEnumerableConst}.call(${accessor}, ${kVar})) continue;`);
      if (onSymbol)
        d.write(onSymbol);
      else
        body(d);
    });
    doc.write(`}`);
  }
  function literalPropertyKey(ctx, key) {
    if (typeof key === "string")
      return esc(key);
    return addConstant(ctx, key);
  }
  function generateMapCheck(doc, ctx, schema, accessor) {
    const def = schema._zod.def;
    doc.write(`if (!(${accessor} instanceof Map)) return INVALID;`);
    generateSizeGate(doc, schema, `${accessor}.size`);
    const outputVar = newVar(ctx);
    const kVar = newVar(ctx);
    const valVar = newVar(ctx);
    doc.write(`const ${outputVar} = new Map();`);
    doc.write(`for (const [${kVar}, ${valVar}] of ${accessor}) {`);
    doc.indented((d) => {
      const keyOutput = generateCheck(d, ctx, def.keyType, kVar);
      const valOutput = generateCheck(d, ctx, def.valueType, valVar);
      d.write(`${outputVar}.set(${keyOutput}, ${valOutput});`);
    });
    doc.write(`}`);
    return outputVar;
  }
  function generateSetCheck(doc, ctx, schema, accessor) {
    const def = schema._zod.def;
    doc.write(`if (!(${accessor} instanceof Set)) return INVALID;`);
    generateSizeGate(doc, schema, `${accessor}.size`);
    const outputVar = newVar(ctx);
    const valVar = newVar(ctx);
    doc.write(`const ${outputVar} = new Set();`);
    doc.write(`for (const ${valVar} of ${accessor}) {`);
    doc.indented((d) => {
      const valOutput = generateCheck(d, ctx, def.valueType, valVar);
      d.write(`${outputVar}.add(${valOutput});`);
    });
    doc.write(`}`);
    return outputVar;
  }
  function generateFileCheck(doc, accessor) {
    doc.write(`if (!(${accessor} instanceof File)) return INVALID;`);
    return accessor;
  }
  function generateTemplateLiteralCheck(doc, ctx, schema, accessor) {
    doc.write(`if (typeof ${accessor} !== "string") return INVALID;`);
    const pattern = schema._zod.pattern;
    if (pattern) {
      const patternConst = addConstant(ctx, pattern);
      doc.write(`${patternConst}.lastIndex = 0;`);
      doc.write(`if (!${patternConst}.test(${accessor})) return INVALID;`);
    }
    return accessor;
  }
  function generateLazyCheck(doc, ctx, schema, accessor) {
    const def = schema._zod.def;
    const getterConst = addUserConstant(ctx, def.getter);
    const cacheConst = addConstant(ctx, { parser: null });
    doc.write(`if (!${cacheConst}.parser) {`);
    doc.indented((d) => {
      d.write(`const inner = ${getterConst}();`);
      d.write(`${cacheConst}.parser = function(input) {`);
      d.indented((d2) => {
        d2.write(`const result = inner._zod.run({ value: input, issues: [] }, {});`);
        d2.write(`return result.issues.length === 0 ? result.value : INVALID;`);
      });
      d.write(`};`);
    });
    doc.write(`}`);
    const outputVar = newVar(ctx);
    doc.write(`const ${outputVar} = ${cacheConst}.parser(${accessor});`);
    doc.write(`if (${outputVar} === INVALID) return INVALID;`);
    return outputVar;
  }
  function generatePipeCheck(doc, ctx, schema, accessor) {
    const def = schema._zod.def;
    const inputOutput = generateCheck(doc, ctx, def.in, accessor);
    if (def.transform) {
      if (isAsyncFunction(def.transform)) {
        throw new ZodCompileAsyncError("z.compile: async transforms in pipes are not supported");
      }
      const transformFn = def.transform;
      const helperFn = (value) => {
        const fakePayload = { value, issues: [], addIssue: pushIssue };
        const result = transformFn(value, fakePayload);
        if (result instanceof Promise)
          return INVALID;
        return fakePayload.issues.length === 0 ? result : INVALID;
      };
      const helperConst = addUserConstant(ctx, helperFn);
      const transformedVar = newVar(ctx);
      doc.write(`const ${transformedVar} = ${helperConst}(${inputOutput});`);
      doc.write(`if (${transformedVar} === INVALID) return INVALID;`);
      return generateCheck(doc, ctx, def.out, transformedVar);
    } else {
      return generateCheck(doc, ctx, def.out, inputOutput);
    }
  }
  function isAsyncFunction(fn) {
    return typeof fn === "function" && (fn.constructor.name === "AsyncFunction" || fn[Symbol.toStringTag] === "AsyncFunction");
  }
  function generateCustomCheck(doc, ctx, schema, accessor) {
    const def = schema._zod.def;
    if (def.fn) {
      if (isAsyncFunction(def.fn)) {
        throw new ZodCompileAsyncError("z.compile: async custom predicates are not supported");
      }
      const fnConst = addUserConstant(ctx, def.fn);
      const throwAsyncConst = addConstant(ctx, throwAsync);
      const resVar = newVar(ctx);
      doc.write(`const ${resVar} = ${fnConst}(${accessor});`);
      doc.write(`if (${resVar} instanceof Promise) ${throwAsyncConst}();`);
      doc.write(`if (!${resVar}) return INVALID;`);
    } else {
      throw new ZodCompileUnsupportedError("custom schema without a predicate function");
    }
    return accessor;
  }
  function runtimeCatch(innerSchema, catchValue, value) {
    const result = innerSchema._zod.run({ value, issues: [] }, {});
    if (result && typeof result.then === "function")
      return INVALID;
    const r = result;
    if (r.issues.length === 0)
      return r.value;
    return catchValue();
  }
  function generateCatchCheck(doc, ctx, schema, accessor) {
    const def = schema._zod.def;
    if (!def.catchValue[CONSTANT_CATCH]) {
      throw new ZodCompileUnsupportedError("catch with a callback (only a constant catch value compiles)", false);
    }
    const outputVar = newVar(ctx);
    doc.write(`let ${outputVar} = (() => {`);
    doc.indented((d) => {
      const innerOut = compileChild(d, ctx, def.innerType, accessor);
      d.write(`return ${innerOut};`);
    });
    doc.write(`})();`);
    const innerConst = addConstant(ctx, def.innerType);
    const catchConst = addUserConstant(ctx, def.catchValue);
    const catchHelperConst = addConstant(ctx, runtimeCatch);
    doc.write(`if (${outputVar} === INVALID) {`);
    doc.indented((d) => {
      d.write(`${outputVar} = ${catchHelperConst}(${innerConst}, ${catchConst}, ${accessor});`);
      d.write(`if (${outputVar} === INVALID) return INVALID;`);
    });
    doc.write(`}`);
    return outputVar;
  }
  function generateTransformCheck(doc, ctx, schema, accessor) {
    const def = schema._zod.def;
    if (def.transform) {
      if (isAsyncFunction(def.transform)) {
        throw new ZodCompileAsyncError("z.compile: async transforms are not supported");
      }
      const transformFn = def.transform;
      const helperFn = (value) => {
        const fakePayload = { value, issues: [], addIssue: pushIssue };
        const result = transformFn(value, fakePayload);
        if (result instanceof Promise)
          return INVALID;
        return fakePayload.issues.length === 0 ? result : INVALID;
      };
      const helperConst = addUserConstant(ctx, helperFn);
      const outputVar = newVar(ctx);
      doc.write(`const ${outputVar} = ${helperConst}(${accessor});`);
      doc.write(`if (${outputVar} === INVALID) return INVALID;`);
      return outputVar;
    }
    return accessor;
  }
  var INVALID, FALLBACK_FLAG, ZodCompileAsyncError, ZodCompileUnsupportedError, WHEN_DEFAULTED_CHECKS, PATTERN_IS_COMPLETE;
  var init_compile = __esm(() => {
    init_core();
    init_memoizer();
    init_regexes();
    init_schemas();
    init_util();
    INVALID = Symbol.for("zod.compile.invalid");
    FALLBACK_FLAG = Symbol.for("zod.compile.fallback");
    ZodCompileAsyncError = class ZodCompileAsyncError extends Error {
      constructor(message = "z.compile does not support async refinements, transforms, or checks") {
        super(message);
        this.name = "ZodCompileAsyncError";
      }
    };
    ZodCompileUnsupportedError = class ZodCompileUnsupportedError extends Error {
      constructor(feature, islandable = true) {
        super(`z.compile does not support ${feature}; this schema must use the runtime parser`);
        this.name = "ZodCompileUnsupportedError";
        this.islandable = islandable;
      }
    };
    WHEN_DEFAULTED_CHECKS = new Set([
      "max_size",
      "min_size",
      "size_equals",
      "max_length",
      "min_length",
      "length_equals"
    ]);
    PATTERN_IS_COMPLETE = new Set([
      "cidrv4",
      "cuid",
      "cuid2",
      "date",
      "datetime",
      "duration",
      "e164",
      "email",
      "emoji",
      "ends_with",
      "guid",
      "includes",
      "ipv4",
      "ksuid",
      "lowercase",
      "mac",
      "nanoid",
      "regex",
      "starts_with",
      "time",
      "ulid",
      "uppercase",
      "uuid",
      "xid"
    ]);
  });

  // node_modules/zod/v4/core/api.js
  function snapshotChecks(def) {
    if (def.checks)
      def.checks = [...def.checks];
    return def;
  }
  function _string(Class2, params) {
    return new Class2(snapshotChecks({ type: "string", ...normalizeParams(params) }));
  }
  function _coercedString(Class2, params) {
    return new Class2(snapshotChecks({ type: "string", coerce: true, ...normalizeParams(params) }));
  }
  function _email(Class2, params) {
    return new Class2({
      type: "string",
      format: "email",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _guid(Class2, params) {
    return new Class2({
      type: "string",
      format: "guid",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _uuid(Class2, params) {
    return new Class2({
      type: "string",
      format: "uuid",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _uuidv4(Class2, params) {
    return new Class2({
      type: "string",
      format: "uuid",
      check: "string_format",
      abort: false,
      version: "v4",
      ...normalizeParams(params)
    });
  }
  function _uuidv6(Class2, params) {
    return new Class2({
      type: "string",
      format: "uuid",
      check: "string_format",
      abort: false,
      version: "v6",
      ...normalizeParams(params)
    });
  }
  function _uuidv7(Class2, params) {
    return new Class2({
      type: "string",
      format: "uuid",
      check: "string_format",
      abort: false,
      version: "v7",
      ...normalizeParams(params)
    });
  }
  function _url(Class2, params) {
    return new Class2({
      type: "string",
      format: "url",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _emoji2(Class2, params) {
    return new Class2({
      type: "string",
      format: "emoji",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _nanoid(Class2, params) {
    return new Class2({
      type: "string",
      format: "nanoid",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _cuid(Class2, params) {
    return new Class2({
      type: "string",
      format: "cuid",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _cuid2(Class2, params) {
    return new Class2({
      type: "string",
      format: "cuid2",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _ulid(Class2, params) {
    return new Class2({
      type: "string",
      format: "ulid",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _xid(Class2, params) {
    return new Class2({
      type: "string",
      format: "xid",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _ksuid(Class2, params) {
    return new Class2({
      type: "string",
      format: "ksuid",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _ipv4(Class2, params) {
    return new Class2({
      type: "string",
      format: "ipv4",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _ipv6(Class2, params) {
    return new Class2({
      type: "string",
      format: "ipv6",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _mac(Class2, params) {
    return new Class2({
      type: "string",
      format: "mac",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _cidrv4(Class2, params) {
    return new Class2({
      type: "string",
      format: "cidrv4",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _cidrv6(Class2, params) {
    return new Class2({
      type: "string",
      format: "cidrv6",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _base64(Class2, params) {
    return new Class2({
      type: "string",
      format: "base64",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _base64url(Class2, params) {
    return new Class2({
      type: "string",
      format: "base64url",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _e164(Class2, params) {
    return new Class2({
      type: "string",
      format: "e164",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _creditCard(Class2, params) {
    return new Class2({
      type: "string",
      format: "credit_card",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _iban(Class2, params) {
    return new Class2({
      type: "string",
      format: "iban",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _jwt(Class2, params) {
    return new Class2({
      type: "string",
      format: "jwt",
      check: "string_format",
      abort: false,
      ...normalizeParams(params)
    });
  }
  function _isoDateTime(Class2, params) {
    return new Class2({
      type: "string",
      format: "datetime",
      check: "string_format",
      offset: false,
      local: false,
      precision: null,
      ...normalizeParams(params)
    });
  }
  function _isoDate(Class2, params) {
    return new Class2({
      type: "string",
      format: "date",
      check: "string_format",
      ...normalizeParams(params)
    });
  }
  function _isoTime(Class2, params) {
    return new Class2({
      type: "string",
      format: "time",
      check: "string_format",
      precision: null,
      ...normalizeParams(params)
    });
  }
  function _isoDuration(Class2, params) {
    return new Class2({
      type: "string",
      format: "duration",
      check: "string_format",
      ...normalizeParams(params)
    });
  }
  function _number(Class2, params) {
    return new Class2(snapshotChecks({ type: "number", checks: [], ...normalizeParams(params) }));
  }
  function _coercedNumber(Class2, params) {
    return new Class2(snapshotChecks({ type: "number", coerce: true, checks: [], ...normalizeParams(params) }));
  }
  function _int(Class2, params) {
    return new Class2({
      type: "number",
      check: "number_format",
      abort: false,
      format: "safeint",
      ...normalizeParams(params)
    });
  }
  function _float32(Class2, params) {
    return new Class2({
      type: "number",
      check: "number_format",
      abort: false,
      format: "float32",
      ...normalizeParams(params)
    });
  }
  function _float64(Class2, params) {
    return new Class2({
      type: "number",
      check: "number_format",
      abort: false,
      format: "float64",
      ...normalizeParams(params)
    });
  }
  function _int32(Class2, params) {
    return new Class2({
      type: "number",
      check: "number_format",
      abort: false,
      format: "int32",
      ...normalizeParams(params)
    });
  }
  function _uint32(Class2, params) {
    return new Class2({
      type: "number",
      check: "number_format",
      abort: false,
      format: "uint32",
      ...normalizeParams(params)
    });
  }
  function _boolean(Class2, params) {
    return new Class2({
      type: "boolean",
      ...normalizeParams(params)
    });
  }
  function _coercedBoolean(Class2, params) {
    return new Class2({
      type: "boolean",
      coerce: true,
      ...normalizeParams(params)
    });
  }
  function _bigint(Class2, params) {
    return new Class2({
      type: "bigint",
      ...normalizeParams(params)
    });
  }
  function _coercedBigint(Class2, params) {
    return new Class2({
      type: "bigint",
      coerce: true,
      ...normalizeParams(params)
    });
  }
  function _int64(Class2, params) {
    return new Class2({
      type: "bigint",
      check: "bigint_format",
      abort: false,
      format: "int64",
      ...normalizeParams(params)
    });
  }
  function _uint64(Class2, params) {
    return new Class2({
      type: "bigint",
      check: "bigint_format",
      abort: false,
      format: "uint64",
      ...normalizeParams(params)
    });
  }
  function _symbol(Class2, params) {
    return new Class2({
      type: "symbol",
      ...normalizeParams(params)
    });
  }
  function _undefined2(Class2, params) {
    return new Class2({
      type: "undefined",
      ...normalizeParams(params)
    });
  }
  function _null2(Class2, params) {
    return new Class2({
      type: "null",
      ...normalizeParams(params)
    });
  }
  function _any(Class2) {
    return new Class2({
      type: "any"
    });
  }
  function _unknown(Class2) {
    return new Class2({
      type: "unknown"
    });
  }
  function _never(Class2, params) {
    return new Class2({
      type: "never",
      ...normalizeParams(params)
    });
  }
  function _void(Class2, params) {
    return new Class2({
      type: "void",
      ...normalizeParams(params)
    });
  }
  function _date(Class2, params) {
    return new Class2({
      type: "date",
      ...normalizeParams(params)
    });
  }
  function _coercedDate(Class2, params) {
    return new Class2({
      type: "date",
      coerce: true,
      ...normalizeParams(params)
    });
  }
  function _nan(Class2, params) {
    return new Class2({
      type: "nan",
      ...normalizeParams(params)
    });
  }
  function _lt(value, params) {
    return new $ZodCheckLessThan({
      check: "less_than",
      ...normalizeParams(params),
      value,
      inclusive: false
    });
  }
  function _lte(value, params) {
    return new $ZodCheckLessThan({
      check: "less_than",
      ...normalizeParams(params),
      value,
      inclusive: true
    });
  }
  function _gt(value, params) {
    return new $ZodCheckGreaterThan({
      check: "greater_than",
      ...normalizeParams(params),
      value,
      inclusive: false
    });
  }
  function _gte(value, params) {
    return new $ZodCheckGreaterThan({
      check: "greater_than",
      ...normalizeParams(params),
      value,
      inclusive: true
    });
  }
  function _positive(params) {
    return _gt(0, params);
  }
  function _negative(params) {
    return _lt(0, params);
  }
  function _nonpositive(params) {
    return _lte(0, params);
  }
  function _nonnegative(params) {
    return _gte(0, params);
  }
  function _multipleOf(value, params) {
    return new $ZodCheckMultipleOf({
      check: "multiple_of",
      ...normalizeParams(params),
      value
    });
  }
  function _maxSize(maximum, params) {
    return new $ZodCheckMaxSize({
      check: "max_size",
      ...normalizeParams(params),
      maximum
    });
  }
  function _minSize(minimum, params) {
    return new $ZodCheckMinSize({
      check: "min_size",
      ...normalizeParams(params),
      minimum
    });
  }
  function _size(size, params) {
    return new $ZodCheckSizeEquals({
      check: "size_equals",
      ...normalizeParams(params),
      size
    });
  }
  function _maxLength(maximum, params) {
    const ch = new $ZodCheckMaxLength({
      check: "max_length",
      ...normalizeParams(params),
      maximum
    });
    return ch;
  }
  function _minLength(minimum, params) {
    return new $ZodCheckMinLength({
      check: "min_length",
      ...normalizeParams(params),
      minimum
    });
  }
  function _length(length, params) {
    return new $ZodCheckLengthEquals({
      check: "length_equals",
      ...normalizeParams(params),
      length
    });
  }
  function _regex(pattern, params) {
    return new $ZodCheckRegex({
      check: "string_format",
      format: "regex",
      ...normalizeParams(params),
      pattern
    });
  }
  function _lowercase(params) {
    return new $ZodCheckLowerCase({
      check: "string_format",
      format: "lowercase",
      ...normalizeParams(params)
    });
  }
  function _uppercase(params) {
    return new $ZodCheckUpperCase({
      check: "string_format",
      format: "uppercase",
      ...normalizeParams(params)
    });
  }
  function _includes(includes, params) {
    return new $ZodCheckIncludes({
      check: "string_format",
      format: "includes",
      ...normalizeParams(params),
      includes
    });
  }
  function _startsWith(prefix, params) {
    return new $ZodCheckStartsWith({
      check: "string_format",
      format: "starts_with",
      ...normalizeParams(params),
      prefix
    });
  }
  function _endsWith(suffix, params) {
    return new $ZodCheckEndsWith({
      check: "string_format",
      format: "ends_with",
      ...normalizeParams(params),
      suffix
    });
  }
  function _property(property, schema, params) {
    return new $ZodCheckProperty({
      check: "property",
      property,
      schema,
      ...normalizeParams(params)
    });
  }
  function _properties(shape, params) {
    return new $ZodCheckProperties({
      check: "properties",
      shape,
      ...normalizeParams(params)
    });
  }
  function _mime(types, params) {
    return new $ZodCheckMimeType({
      check: "mime_type",
      mime: types,
      ...normalizeParams(params)
    });
  }
  function _overwrite(tx) {
    return new $ZodCheckOverwrite({
      check: "overwrite",
      tx
    });
  }
  function _normalize(form) {
    return _overwrite((input) => input.normalize(form));
  }
  function _trim() {
    return _overwrite((input) => input.trim());
  }
  function _toLowerCase() {
    return _overwrite((input) => input.toLowerCase());
  }
  function _toUpperCase() {
    return _overwrite((input) => input.toUpperCase());
  }
  function _slugify() {
    return _overwrite((input) => slugify(input));
  }
  function _array(Class2, element, params) {
    return new Class2({
      type: "array",
      element,
      ...normalizeParams(params)
    });
  }
  function _union(Class2, options, params) {
    return new Class2({
      type: "union",
      options,
      ...normalizeParams(params)
    });
  }
  function _xor(Class2, options, params) {
    return new Class2({
      type: "union",
      options,
      inclusive: false,
      ...normalizeParams(params)
    });
  }
  function _discriminatedUnion(Class2, discriminator, options, params) {
    return new Class2({
      type: "union",
      options,
      discriminator,
      ...normalizeParams(params)
    });
  }
  function _intersection(Class2, left, right) {
    return new Class2({
      type: "intersection",
      left,
      right
    });
  }
  function _tuple(Class2, items, _paramsOrRest, _params) {
    const hasRest = _paramsOrRest instanceof $ZodType;
    const params = hasRest ? _params : _paramsOrRest;
    const rest = hasRest ? _paramsOrRest : null;
    return new Class2({
      type: "tuple",
      items,
      rest,
      ...normalizeParams(params)
    });
  }
  function _record(Class2, keyType, valueType, params) {
    return new Class2({
      type: "record",
      keyType,
      valueType,
      ...normalizeParams(params)
    });
  }
  function _map(Class2, keyType, valueType, params) {
    return new Class2({
      type: "map",
      keyType,
      valueType,
      ...normalizeParams(params)
    });
  }
  function _set(Class2, valueType, params) {
    return new Class2({
      type: "set",
      valueType,
      ...normalizeParams(params)
    });
  }
  function _enum(Class2, values, params) {
    const entries = Array.isArray(values) ? Object.fromEntries(values.map((v) => [v, v])) : values;
    return new Class2({
      type: "enum",
      entries,
      ...normalizeParams(params)
    });
  }
  function _nativeEnum(Class2, entries, params) {
    return new Class2({
      type: "enum",
      entries,
      ...normalizeParams(params)
    });
  }
  function _literal(Class2, value, params) {
    return new Class2({
      type: "literal",
      values: Array.isArray(value) ? value : [value],
      ...normalizeParams(params)
    });
  }
  function _file(Class2, params) {
    return new Class2({
      type: "file",
      ...normalizeParams(params)
    });
  }
  function _transform(Class2, fn) {
    return new Class2({
      type: "transform",
      transform: fn
    });
  }
  function _optional(Class2, innerType) {
    return new Class2({
      type: "optional",
      innerType
    });
  }
  function _nullable(Class2, innerType) {
    return new Class2({
      type: "nullable",
      innerType
    });
  }
  function _default(Class2, innerType, defaultValue) {
    return new Class2({
      type: "default",
      innerType,
      get defaultValue() {
        return typeof defaultValue === "function" ? defaultValue() : shallowClone(defaultValue);
      }
    });
  }
  function _nonoptional(Class2, innerType, params) {
    return new Class2({
      type: "nonoptional",
      innerType,
      ...normalizeParams(params)
    });
  }
  function _success(Class2, innerType) {
    return new Class2({
      type: "success",
      innerType
    });
  }
  function _catch(Class2, innerType, catchValue) {
    return new Class2({
      type: "catch",
      innerType,
      catchValue: typeof catchValue === "function" ? catchValue : constantCatch(catchValue)
    });
  }
  function _pipe(Class2, in_, out) {
    return new Class2({
      type: "pipe",
      in: in_,
      out
    });
  }
  function _readonly(Class2, innerType) {
    return new Class2({
      type: "readonly",
      innerType
    });
  }
  function _templateLiteral(Class2, parts, params) {
    return new Class2({
      type: "template_literal",
      parts,
      ...normalizeParams(params)
    });
  }
  function _lazy(Class2, getter) {
    return new Class2({
      type: "lazy",
      getter
    });
  }
  function _promise(Class2, innerType) {
    return new Class2({
      type: "promise",
      innerType
    });
  }
  function _custom(Class2, fn, _params) {
    const norm = normalizeParams(_params);
    norm.abort ?? (norm.abort = true);
    const schema = new Class2({
      type: "custom",
      check: "custom",
      fn,
      ...norm
    });
    return schema;
  }
  function _refine(Class2, fn, _params) {
    const schema = new Class2({
      type: "custom",
      check: "custom",
      fn,
      ...normalizeParams(_params)
    });
    return schema;
  }
  function _superRefine(fn, params) {
    const ch = _check((payload) => {
      payload.addIssue = (issue2) => {
        if (typeof issue2 === "string") {
          payload.issues.push(issue(issue2, payload.value, ch._zod.def));
        } else {
          const _issue = issue2;
          if (_issue.fatal)
            _issue.continue = false;
          _issue.code ?? (_issue.code = "custom");
          if (!("input" in _issue))
            _issue.input = payload.value;
          _issue.inst ?? (_issue.inst = ch);
          _issue.continue ?? (_issue.continue = !ch._zod.def.abort);
          payload.issues.push(issue(_issue));
        }
      };
      return fn(payload.value, payload);
    }, params);
    return ch;
  }
  function _check(fn, params) {
    const ch = new $ZodCheck({
      check: "custom",
      ...normalizeParams(params)
    });
    ch._zod.check = fn;
    return ch;
  }
  function describe(description) {
    const ch = new $ZodCheck({ check: "describe" });
    ch._zod.onattach = [
      (inst) => {
        const existing = globalRegistry.get(inst) ?? {};
        globalRegistry.add(inst, { ...existing, description });
      }
    ];
    ch._zod.check = () => {};
    return ch;
  }
  function meta(metadata) {
    const ch = new $ZodCheck({ check: "meta" });
    ch._zod.onattach = [
      (inst) => {
        const existing = globalRegistry.get(inst) ?? {};
        globalRegistry.add(inst, { ...existing, ...metadata });
      }
    ];
    ch._zod.check = () => {};
    return ch;
  }
  function _stringbool(Classes, _params) {
    const params = normalizeParams(_params);
    let truthyArray = params.truthy ?? ["true", "1", "yes", "on", "y", "enabled"];
    let falsyArray = params.falsy ?? ["false", "0", "no", "off", "n", "disabled"];
    if (params.case !== "sensitive") {
      truthyArray = truthyArray.map((v) => typeof v === "string" ? v.toLowerCase() : v);
      falsyArray = falsyArray.map((v) => typeof v === "string" ? v.toLowerCase() : v);
    }
    const truthySet = new Set(truthyArray);
    const falsySet = new Set(falsyArray);
    const _Codec = Classes.Codec ?? $ZodCodec;
    const _Boolean = Classes.Boolean ?? $ZodBoolean;
    const _String = Classes.String ?? $ZodString;
    const stringSchema = new _String({ type: "string", error: params.error });
    const booleanSchema = new _Boolean({ type: "boolean", error: params.error });
    const codec = new _Codec({
      type: "pipe",
      in: stringSchema,
      out: booleanSchema,
      transform: (input, payload) => {
        let data = input;
        if (params.case !== "sensitive")
          data = data.toLowerCase();
        if (truthySet.has(data)) {
          return true;
        } else if (falsySet.has(data)) {
          return false;
        } else {
          payload.issues.push({
            code: "invalid_value",
            expected: "stringbool",
            values: [...truthySet, ...falsySet],
            input: payload.value,
            inst: codec,
            continue: false
          });
          return {};
        }
      },
      reverseTransform: (input, _payload) => {
        if (input === true) {
          return truthyArray[0] || "true";
        } else {
          return falsyArray[0] || "false";
        }
      },
      error: params.error
    });
    codec._zod.bag.truthy = truthyArray;
    codec._zod.bag.falsy = falsyArray;
    codec._zod.bag.case = params.case ?? "insensitive";
    return codec;
  }
  function _stringFormat(Class2, format, fnOrRegex, _params = {}) {
    const params = normalizeParams(_params);
    const def = {
      check: "string_format",
      type: "string",
      format,
      fn: typeof fnOrRegex === "function" ? fnOrRegex : (val) => fnOrRegex.test(val),
      ...params
    };
    if (fnOrRegex instanceof RegExp) {
      def.pattern = fnOrRegex;
    }
    const inst = new Class2(def);
    return inst;
  }
  var TimePrecision;
  var init_api = __esm(() => {
    init_checks();
    init_registries();
    init_schemas();
    init_util();
    TimePrecision = {
      Any: null,
      Minute: -1,
      Second: 0,
      Millisecond: 3,
      Microsecond: 6
    };
  });

  // node_modules/zod/v4/core/to-json-schema.js
  function assignProps(target, ...sources) {
    for (const source of sources) {
      for (const key of Reflect.ownKeys(source)) {
        if (Object.prototype.propertyIsEnumerable.call(source, key)) {
          assignProp(target, key, source[key]);
        }
      }
    }
    return target;
  }
  function initializeContext(params) {
    let target = params?.target ?? "draft-2020-12";
    if (target === "draft-4")
      target = "draft-04";
    if (target === "draft-7")
      target = "draft-07";
    return {
      processors: params.processors ?? {},
      metadataRegistry: params?.metadata ?? globalRegistry,
      target,
      unrepresentable: params?.unrepresentable ?? "throw",
      override: params?.override ?? (() => {}),
      io: params?.io ?? "output",
      counter: 0,
      seen: new Map,
      sharedDefsExtractedFor: undefined,
      sharedEmitDoneFor: undefined,
      cycles: params?.cycles ?? "ref",
      reused: params?.reused ?? "inline",
      intersections: [],
      deferred: [],
      external: params?.external ?? undefined
    };
  }
  function handleUnrepresentable(schema, ctx, json, params, message) {
    const result = typeof ctx.unrepresentable === "function" ? ctx.unrepresentable({ zodSchema: schema, path: params.path, message }) : ctx.unrepresentable;
    if (result === "any")
      return false;
    if (result === undefined || result === "throw")
      throw new Error(message);
    Object.assign(json, result);
    return true;
  }
  function processSchema(schema, ctx, _params = { path: [], schemaPath: [] }) {
    var _a3;
    const def = schema._zod.def;
    const seen = ctx.seen.get(schema);
    if (seen) {
      seen.count++;
      const isCycle = _params.schemaPath.includes(schema);
      if (isCycle) {
        seen.cycle = _params.path;
      }
      return seen.schema;
    }
    const result = { schema: {}, count: 1, cycle: undefined, path: _params.path };
    ctx.seen.set(schema, result);
    ctx.sharedDefsExtractedFor = undefined;
    ctx.sharedEmitDoneFor = undefined;
    const overrideSchema = schema._zod.toJSONSchema?.();
    if (overrideSchema) {
      result.schema = overrideSchema;
    } else {
      const params = {
        ..._params,
        schemaPath: [..._params.schemaPath, schema],
        path: _params.path
      };
      if (schema._zod.processJSONSchema) {
        schema._zod.processJSONSchema(ctx, result.schema, params);
      } else {
        const _json = result.schema;
        const processor = ctx.processors[def.type];
        if (!processor) {
          throw new Error(`[toJSONSchema]: Non-representable type encountered: ${def.type}`);
        }
        processor(schema, ctx, _json, params);
      }
      const parent = schema._zod.parent;
      if (parent) {
        if (!result.ref)
          result.ref = parent;
        processSchema(parent, ctx, params);
        ctx.seen.get(parent).isParent = true;
      }
    }
    const meta2 = ctx.metadataRegistry.get(schema);
    if (meta2)
      assignProps(result.schema, meta2);
    if (ctx.io === "input" && isTransforming(schema)) {
      delete result.schema.examples;
      delete result.schema.default;
    }
    if (ctx.io === "input" && "_prefault" in result.schema)
      (_a3 = result.schema).default ?? (_a3.default = result.schema._prefault);
    delete result.schema._prefault;
    const _result = ctx.seen.get(schema);
    return _result.schema;
  }
  function encodeJSONPointerSegment(segment) {
    return segment.replace(/~/g, "~0").replace(/\//g, "~1");
  }
  function extractDefs(ctx, schema) {
    const root = ctx.seen.get(schema);
    if (!root)
      throw new Error("Unprocessed schema. This is a bug in Zod.");
    if (ctx.external && ctx.sharedDefsExtractedFor === ctx.external)
      return;
    const idToSchema = new Map;
    for (const entry of ctx.seen.entries()) {
      const id = ctx.metadataRegistry.get(entry[0])?.id;
      if (id) {
        const existing = idToSchema.get(id);
        if (existing && existing !== entry[0]) {
          throw new Error(`Duplicate schema id "${id}" detected during JSON Schema conversion. Two different schemas cannot share the same id when converted together.`);
        }
        idToSchema.set(id, entry[0]);
      }
    }
    const makeURI = (entry) => {
      const defsSegment = ctx.target === "draft-2020-12" ? "$defs" : "definitions";
      if (ctx.external) {
        const externalId = ctx.external.registry.get(entry[0])?.id;
        const uriGenerator = ctx.external.uri ?? ((id2) => id2);
        if (externalId) {
          return { ref: uriGenerator(externalId) };
        }
        const id = entry[1].defId ?? entry[1].schema.id ?? `schema${ctx.counter++}`;
        entry[1].defId = id;
        return { defId: id, ref: `${uriGenerator("__shared")}#/${defsSegment}/${encodeJSONPointerSegment(id)}` };
      }
      const uriPrefix = `#`;
      const defUriPrefix = `${uriPrefix}/${defsSegment}/`;
      if (entry[1] === root && !entry[1].schema.id) {
        return { ref: uriPrefix };
      }
      const defId = entry[1].schema.id ?? `__schema${ctx.counter++}`;
      return { defId, ref: defUriPrefix + encodeJSONPointerSegment(defId) };
    };
    const extractToDef = (entry) => {
      if (entry[1].schema.$ref) {
        return;
      }
      const seen = entry[1];
      const { ref, defId } = makeURI(entry);
      seen.def = { ...seen.schema };
      if (defId)
        seen.defId = defId;
      const schema2 = seen.schema;
      for (const key in schema2) {
        delete schema2[key];
      }
      schema2.$ref = ref;
    };
    if (ctx.cycles === "throw") {
      for (const entry of ctx.seen.entries()) {
        const seen = entry[1];
        if (seen.cycle) {
          throw new Error("Cycle detected: " + `#/${seen.cycle?.join("/")}/<root>` + '\n\nSet the `cycles` parameter to `"ref"` to resolve cyclical schemas with defs.');
        }
      }
    }
    for (const entry of ctx.seen.entries()) {
      const seen = entry[1];
      if (schema === entry[0]) {
        extractToDef(entry);
        continue;
      }
      if (ctx.external) {
        const ext = ctx.external.registry.get(entry[0])?.id;
        if (schema !== entry[0] && ext) {
          extractToDef(entry);
          continue;
        }
      }
      const id = ctx.metadataRegistry.get(entry[0])?.id;
      if (id) {
        extractToDef(entry);
        continue;
      }
      if (seen.cycle) {
        extractToDef(entry);
        continue;
      }
      if (seen.count > 1) {
        if (ctx.reused === "ref") {
          extractToDef(entry);
        }
      }
    }
    if (ctx.external)
      ctx.sharedDefsExtractedFor = ctx.external;
  }
  function compactTypeUnion(schema) {
    const options = schema.anyOf;
    if (!Array.isArray(options) || options.length === 0 || schema.type !== undefined)
      return;
    const types = [];
    for (const option of options) {
      if (!option || typeof option !== "object")
        return;
      compactTypeUnion(option);
      const keys = Object.keys(option);
      if (keys.length !== 1 || keys[0] !== "type")
        return;
      const type = option.type;
      for (const member of Array.isArray(type) ? type : [type]) {
        if (typeof member !== "string")
          return;
        if (!types.includes(member))
          types.push(member);
      }
    }
    delete schema.anyOf;
    schema.type = types.length === 1 ? types[0] : types;
  }
  function undeclaredConstraint(member) {
    const extra = member.additionalProperties;
    if (extra === undefined || extra === false || typeof extra !== "object" || extra === null)
      return null;
    return Object.keys(extra).length ? extra : null;
  }
  function foldObjects(members2) {
    const objects = [];
    for (const member of members2) {
      if (typeof member !== "object" || member.type !== "object")
        return null;
      for (const key in member) {
        if (!FOLDABLE_KEYS.has(key))
          return null;
      }
      objects.push(member);
    }
    const properties = {};
    const required2 = new Set;
    for (const object of objects) {
      for (const key in object.properties) {
        if (Object.prototype.hasOwnProperty.call(properties, key))
          continue;
        const parts = [];
        for (const other of objects) {
          const part = other.properties?.[key] ?? undeclaredConstraint(other);
          if (part === null || part === undefined)
            continue;
          if (!parts.some((seen) => JSON.stringify(seen) === JSON.stringify(part)))
            parts.push(part);
        }
        const merged = parts.length === 1 ? parts[0] : foldObjects(parts) ?? { allOf: parts };
        assignProp(properties, key, merged);
      }
      for (const key of object.required ?? [])
        required2.add(key);
    }
    const folded = { type: "object", properties };
    if (required2.size)
      folded.required = [...required2];
    if (objects.every((object) => object.additionalProperties === false)) {
      folded.additionalProperties = false;
    } else {
      const constraints = [];
      for (const object of objects) {
        const constraint = undeclaredConstraint(object);
        if (constraint && !constraints.some((seen) => JSON.stringify(seen) === JSON.stringify(constraint)))
          constraints.push(constraint);
      }
      if (constraints.length === 1)
        folded.additionalProperties = constraints[0];
      else if (constraints.length > 1)
        folded.additionalProperties = { allOf: constraints };
    }
    return folded;
  }
  function foldIntersection(json) {
    const allOf = json.allOf;
    if (!Array.isArray(allOf) || allOf.length < 2)
      return;
    for (const key of FOLDABLE_KEYS)
      if (key in json)
        return;
    const unions = allOf.filter((m) => UNION_KEYS.some((k) => Array.isArray(m[k])));
    let folded = null;
    if (!unions.length) {
      folded = foldObjects(allOf);
    } else {
      const union = unions[0];
      const keyword = UNION_KEYS.find((k) => Array.isArray(union[k]));
      if (Object.keys(union).length !== 1)
        return;
      const rest = allOf.filter((m) => m !== union);
      const branches = union[keyword].map((branch) => foldObjects([...rest, branch]));
      if (branches.some((b) => !b))
        return;
      folded = { [keyword]: branches };
    }
    if (!folded)
      return;
    delete json.allOf;
    assignProps(json, folded);
  }
  function finalize(ctx, schema) {
    const root = ctx.seen.get(schema);
    if (!root)
      throw new Error("Unprocessed schema. This is a bug in Zod.");
    const flattenRef = (zodSchema) => {
      const seen = ctx.seen.get(zodSchema);
      if (seen.ref === null)
        return;
      const schema2 = seen.def ?? seen.schema;
      const _cached = { ...schema2 };
      const ref = seen.ref;
      seen.ref = null;
      if (ref) {
        flattenRef(ref);
        const refSeen = ctx.seen.get(ref);
        const refSchema = refSeen.schema;
        if (refSchema.$ref && (ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0")) {
          schema2.allOf = schema2.allOf ?? [];
          schema2.allOf.push(refSchema);
        } else {
          assignProps(schema2, refSchema);
        }
        assignProps(schema2, _cached);
        const isParentRef = zodSchema._zod.parent === ref;
        if (isParentRef) {
          for (const key in schema2) {
            if (key === "$ref" || key === "allOf")
              continue;
            if (!(key in _cached)) {
              delete schema2[key];
            }
          }
        }
        if (refSchema.$ref && refSeen.def) {
          for (const key in schema2) {
            if (key === "$ref" || key === "allOf")
              continue;
            if (key in refSeen.def && JSON.stringify(schema2[key]) === JSON.stringify(refSeen.def[key])) {
              delete schema2[key];
            }
          }
        }
      }
      const parent = zodSchema._zod.parent;
      if (parent && parent !== ref) {
        flattenRef(parent);
        const parentSeen = ctx.seen.get(parent);
        if (parentSeen?.schema.$ref) {
          schema2.$ref = parentSeen.schema.$ref;
          if (parentSeen.def) {
            for (const key in schema2) {
              if (key === "$ref" || key === "allOf")
                continue;
              if (key in parentSeen.def && JSON.stringify(schema2[key]) === JSON.stringify(parentSeen.def[key])) {
                delete schema2[key];
              }
            }
          }
        }
      }
      ctx.override({
        zodSchema,
        jsonSchema: schema2,
        path: seen.path ?? []
      });
    };
    if (!ctx.external || ctx.sharedEmitDoneFor !== ctx.external) {
      for (const entry of [...ctx.seen.entries()].reverse()) {
        flattenRef(entry[0]);
      }
      if (ctx.target !== "openapi-3.0") {
        for (const entry of ctx.seen.entries()) {
          compactTypeUnion(entry[1].def ?? entry[1].schema);
        }
      }
      for (const rewrite of ctx.deferred)
        rewrite();
      if (ctx.intersections.length) {
        const carriers = new Map;
        for (const seen of ctx.seen.values()) {
          for (const json of [seen.schema, seen.def]) {
            const allOf = json?.allOf;
            if (!Array.isArray(allOf))
              continue;
            const existing = carriers.get(allOf);
            if (existing)
              existing.push(json);
            else
              carriers.set(allOf, [json]);
          }
        }
        for (const allOf of ctx.intersections) {
          for (const json of carriers.get(allOf) ?? [])
            foldIntersection(json);
        }
      }
    }
    const result = {};
    if (ctx.target === "draft-2020-12") {
      result.$schema = "https://json-schema.org/draft/2020-12/schema";
    } else if (ctx.target === "draft-07") {
      result.$schema = "http://json-schema.org/draft-07/schema#";
    } else if (ctx.target === "draft-04") {
      result.$schema = "http://json-schema.org/draft-04/schema#";
    } else if (ctx.target === "openapi-3.0") {} else {}
    if (ctx.external?.uri) {
      const id = ctx.external.registry.get(schema)?.id;
      if (!id)
        throw new Error("Schema is missing an `id` property");
      result.$id = ctx.external.uri(id);
    }
    assignProps(result, root.defId ? root.schema : root.def ?? root.schema);
    const rootMetaId = ctx.metadataRegistry.get(schema)?.id;
    if (rootMetaId !== undefined && result.id === rootMetaId)
      delete result.id;
    const defs = ctx.external?.defs ?? {};
    if (!ctx.external || ctx.sharedEmitDoneFor !== ctx.external) {
      for (const entry of ctx.seen.entries()) {
        const seen = entry[1];
        if (seen.def && seen.defId) {
          if (seen.def.id === seen.defId)
            delete seen.def.id;
          assignProp(defs, seen.defId, seen.def);
        }
      }
    }
    if (ctx.external)
      ctx.sharedEmitDoneFor = ctx.external;
    if (ctx.external) {} else {
      if (Object.keys(defs).length > 0) {
        if (ctx.target === "draft-2020-12") {
          result.$defs = defs;
        } else {
          result.definitions = defs;
        }
      }
    }
    try {
      const finalized = JSON.parse(JSON.stringify(result));
      Object.defineProperty(finalized, "~standard", {
        value: {
          ...schema["~standard"],
          jsonSchema: {
            input: createStandardJSONSchemaMethod(schema, "input", ctx.processors),
            output: createStandardJSONSchemaMethod(schema, "output", ctx.processors)
          }
        },
        enumerable: false,
        writable: false
      });
      return finalized;
    } catch (_err) {
      throw new Error("Error converting schema to JSON.");
    }
  }
  function isTransforming(_schema, _ctx) {
    const ctx = _ctx ?? { seen: new Set };
    if (ctx.seen.has(_schema))
      return false;
    ctx.seen.add(_schema);
    const def = _schema._zod.def;
    if (def.type === "transform")
      return true;
    if (def.type === "array")
      return isTransforming(def.element, ctx);
    if (def.type === "set")
      return isTransforming(def.valueType, ctx);
    if (def.type === "lazy")
      return isTransforming(def.getter(), ctx);
    if (def.type === "promise" || def.type === "optional" || def.type === "nonoptional" || def.type === "nullable" || def.type === "readonly" || def.type === "default" || def.type === "prefault" || def.type === "catch") {
      return isTransforming(def.innerType, ctx);
    }
    if (def.type === "intersection") {
      return isTransforming(def.left, ctx) || isTransforming(def.right, ctx);
    }
    if (def.type === "record" || def.type === "map") {
      return isTransforming(def.keyType, ctx) || isTransforming(def.valueType, ctx);
    }
    if (def.type === "pipe") {
      if (_schema._zod.traits.has("$ZodCodec"))
        return true;
      return isTransforming(def.in, ctx) || isTransforming(def.out, ctx);
    }
    if (def.type === "object") {
      for (const key in def.shape) {
        if (isTransforming(def.shape[key], ctx))
          return true;
      }
      return false;
    }
    if (def.type === "union") {
      for (const option of def.options) {
        if (isTransforming(option, ctx))
          return true;
      }
      return false;
    }
    if (def.type === "tuple") {
      for (const item of def.items) {
        if (isTransforming(item, ctx))
          return true;
      }
      if (def.rest && isTransforming(def.rest, ctx))
        return true;
      return false;
    }
    return false;
  }
  var FOLDABLE_KEYS, UNION_KEYS, createToJSONSchemaMethod = (schema, processors = {}) => (params) => {
    const ctx = initializeContext({ ...params, processors });
    processSchema(schema, ctx);
    extractDefs(ctx, schema);
    return finalize(ctx, schema);
  }, createStandardJSONSchemaMethod = (schema, io, processors = {}) => (params) => {
    const { libraryOptions, target } = params ?? {};
    const ctx = initializeContext({ ...libraryOptions ?? {}, target, io, processors });
    processSchema(schema, ctx);
    extractDefs(ctx, schema);
    return finalize(ctx, schema);
  };
  var init_to_json_schema = __esm(() => {
    init_registries();
    init_util();
    FOLDABLE_KEYS = new Set(["type", "properties", "required", "additionalProperties"]);
    UNION_KEYS = ["oneOf", "anyOf"];
  });

  // node_modules/zod/v4/core/json-schema-processors.js
  function aggregateChecks(schema) {
    const agg = {};
    const def = schema._zod.def;
    const list = schema._zod.traits.has("$ZodCheck") ? [schema, ...def.checks ?? []] : def.checks ?? [];
    for (const ch of list)
      contributors[ch._zod.def.check]?.(agg, ch._zod.def);
    const bag = schema._zod.bag;
    if (bag.minimum !== undefined)
      narrowMin(agg, "minimum", bag.minimum);
    if (bag.exclusiveMinimum !== undefined)
      narrowMin(agg, "exclusiveMinimum", bag.exclusiveMinimum);
    if (bag.maximum !== undefined)
      narrowMax(agg, "maximum", bag.maximum);
    if (bag.exclusiveMaximum !== undefined)
      narrowMax(agg, "exclusiveMaximum", bag.exclusiveMaximum);
    if (bag.multipleOf !== undefined)
      addDivisor(agg, bag.multipleOf);
    if (bag.format !== undefined) {
      agg.format ?? (agg.format = bag.format);
      if (bag.format.includes("int"))
        agg.isInt = true;
    }
    if (bag.mime)
      intersectMime(agg, bag.mime);
    for (const pattern of bag.patterns ?? [])
      addPattern(agg, pattern);
    return agg;
  }
  function inputOptin(schema) {
    const def = schema._zod.def;
    if (def.type === "pipe" && def.in._zod.traits.has("$ZodTransform")) {
      return inputOptin(def.out);
    }
    if (def.type === "catch") {
      return inputOptin(def.innerType);
    }
    return schema._zod.optin;
  }
  function stringifyKeyNames(bySchema, json, visited) {
    if (json.$ref) {
      if (visited.has(json))
        return json;
      visited.add(json);
      const def = bySchema.get(json)?.def;
      if (!def)
        return json;
      const inlined = stringifyKeyNames(bySchema, def, visited);
      return inlined === def ? json : inlined;
    }
    for (const keyword of ["anyOf", "oneOf"]) {
      const branches = json[keyword];
      if (!Array.isArray(branches))
        continue;
      const mapped = branches.map((branch) => stringifyKeyNames(bySchema, branch, visited));
      if (mapped.some((branch, i) => branch !== branches[i]))
        json = { ...json, [keyword]: mapped };
    }
    const types = Array.isArray(json.type) ? json.type : [json.type];
    const numericType = !types.includes("string") && types.some((t) => t === "number" || t === "integer");
    const values = json.enum ?? (json.const !== undefined ? [json.const] : undefined);
    if (!numericType && !values?.some((v) => typeof v === "number"))
      return json;
    const { minimum, maximum, exclusiveMinimum, exclusiveMaximum, multipleOf, format, id, ...rest } = json;
    if (rest.enum)
      rest.enum = rest.enum.map((v) => typeof v === "number" ? String(v) : v);
    else if (typeof rest.const === "number")
      rest.const = String(rest.const);
    if (!numericType)
      return rest;
    rest.type = "string";
    if (!values)
      rest.pattern = (types.includes("number") ? number : integer).source;
    return rest;
  }
  function rewriteKeyNames(ctx) {
    const bySchema = new Map;
    for (const entry of ctx.seen.values()) {
      if (entry.def && !bySchema.has(entry.schema))
        bySchema.set(entry.schema, entry);
    }
    const rewrites = new Map;
    for (const record of pendingRecords.get(ctx) ?? []) {
      const seen = ctx.seen.get(record);
      const names = (seen?.def ?? seen?.schema)?.propertyNames;
      if (!names || names === true || rewrites.has(names))
        continue;
      const rewritten = stringifyKeyNames(bySchema, names, new Set);
      if (rewritten !== names)
        rewrites.set(names, rewritten);
    }
    if (!rewrites.size)
      return;
    for (const entry of ctx.seen.values()) {
      for (const carrier of [entry.schema, entry.def]) {
        const rewritten = carrier && rewrites.get(carrier.propertyNames);
        if (rewritten)
          carrier.propertyNames = rewritten;
      }
    }
  }
  function serializeDefaultValue(value, schema, ctx, json, params) {
    let unrepresentable = false;
    const serialized = JSON.stringify(value, (_, val) => {
      if (typeof val !== "bigint")
        return val;
      unrepresentable = true;
      return null;
    });
    if (!unrepresentable)
      return JSON.parse(serialized);
    handleUnrepresentable(schema, ctx, json, params, "BigInt defaults cannot be represented in JSON Schema");
    return UNREPRESENTABLE_DEFAULT;
  }
  function toJSONSchema(input, params) {
    if ("_idmap" in input) {
      const registry2 = input;
      const ctx2 = initializeContext({ ...params, processors: allProcessors });
      const defs = {};
      for (const entry of registry2._idmap.entries()) {
        const [_, schema] = entry;
        processSchema(schema, ctx2);
      }
      const schemas = {};
      const external = {
        registry: registry2,
        uri: params?.uri,
        defs
      };
      ctx2.external = external;
      for (const entry of registry2._idmap.entries()) {
        const [key, schema] = entry;
        extractDefs(ctx2, schema);
        assignProp(schemas, key, finalize(ctx2, schema));
      }
      if (Object.keys(defs).length > 0) {
        const defsSegment = ctx2.target === "draft-2020-12" ? "$defs" : "definitions";
        schemas.__shared = {
          [defsSegment]: defs
        };
      }
      return { schemas };
    }
    const ctx = initializeContext({ ...params, processors: allProcessors });
    processSchema(input, ctx);
    extractDefs(ctx, input);
    return finalize(ctx, input);
  }
  var narrowMin = (agg, key, value) => {
    if (agg[key] === undefined || value > agg[key])
      agg[key] = value;
  }, narrowMax = (agg, key, value) => {
    if (agg[key] === undefined || value < agg[key])
      agg[key] = value;
  }, narrowBoth = (agg, value) => {
    narrowMin(agg, "minimum", value);
    narrowMax(agg, "maximum", value);
  }, addDivisor = (agg, value) => {
    agg.multipleOf ?? (agg.multipleOf = []);
    if (!agg.multipleOf.includes(value))
      agg.multipleOf.push(value);
  }, addPattern = (agg, pattern) => {
    agg.patterns ?? (agg.patterns = new Set);
    agg.patterns.add(pattern);
  }, intersectMime = (agg, mime) => {
    agg.mime = agg.mime ? agg.mime.filter((m) => mime.includes(m)) : [...mime];
  }, setFormat = (agg, format) => {
    agg.format = format;
    if (format.includes("int"))
      agg.isInt = true;
  }, minContributor = (agg, def) => narrowMin(agg, "minimum", def.minimum), maxContributor = (agg, def) => narrowMax(agg, "maximum", def.maximum), formatContributor = (ranges) => (agg, def) => {
    setFormat(agg, def.format);
    const [minimum, maximum] = ranges[def.format];
    narrowMin(agg, "minimum", minimum);
    narrowMax(agg, "maximum", maximum);
  }, contributors, formatMap, exactPatterns, exactPattern = (p) => exactPatterns.get(p) ?? p, stringProcessor = (schema, ctx, _json, _params) => {
    const json = _json;
    json.type = "string";
    const { minimum, maximum, format, patterns, contentEncoding, laxFormat } = aggregateChecks(schema);
    if (typeof minimum === "number")
      json.minLength = minimum;
    if (typeof maximum === "number")
      json.maxLength = maximum;
    if (format) {
      json.format = formatMap[format] ?? format;
      if (json.format === "")
        delete json.format;
      if (format === "time" || laxFormat) {
        delete json.format;
      }
    }
    if (contentEncoding)
      json.contentEncoding = contentEncoding;
    if (patterns && patterns.size > 0) {
      const patternList = [...patterns].map(exactPattern);
      if (patternList.length === 1)
        json.pattern = patternList[0].source;
      else if (patternList.length > 1) {
        json.allOf = [
          ...patternList.map((regex) => ({
            ...ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0" ? { type: "string" } : {},
            pattern: regex.source
          }))
        ];
      }
    }
  }, numberProcessor = (schema, ctx, _json, params) => {
    const json = _json;
    const { minimum, maximum, multipleOf, exclusiveMaximum, exclusiveMinimum, isInt } = aggregateChecks(schema);
    json.type = isInt ? "integer" : "number";
    const exMin = typeof exclusiveMinimum === "number" && exclusiveMinimum >= (minimum ?? Number.NEGATIVE_INFINITY);
    const exMax = typeof exclusiveMaximum === "number" && exclusiveMaximum <= (maximum ?? Number.POSITIVE_INFINITY);
    const legacy = ctx.target === "draft-04" || ctx.target === "openapi-3.0";
    if (exMin) {
      if (legacy) {
        json.minimum = exclusiveMinimum;
        json.exclusiveMinimum = true;
      } else {
        json.exclusiveMinimum = exclusiveMinimum;
      }
    } else if (typeof minimum === "number") {
      json.minimum = minimum;
    }
    if (exMax) {
      if (legacy) {
        json.maximum = exclusiveMaximum;
        json.exclusiveMaximum = true;
      } else {
        json.exclusiveMaximum = exclusiveMaximum;
      }
    } else if (typeof maximum === "number") {
      json.maximum = maximum;
    }
    if (multipleOf) {
      const divisors = new Set;
      for (const divisor of multipleOf) {
        if (Number.isFinite(divisor) && divisor !== 0)
          divisors.add(Math.abs(divisor));
        else
          handleUnrepresentable(schema, ctx, json, params, `A multipleOf divisor of ${divisor} cannot be represented in JSON Schema`);
      }
      const [first, ...rest] = divisors;
      if (first !== undefined)
        json.multipleOf = first;
      if (rest.length)
        json.allOf = [...json.allOf ?? [], ...rest.map((m) => ({ multipleOf: m }))];
    }
  }, booleanProcessor = (_schema, _ctx, json, _params) => {
    json.type = "boolean";
  }, bigintProcessor = (schema, ctx, json, params) => {
    handleUnrepresentable(schema, ctx, json, params, "BigInt cannot be represented in JSON Schema");
  }, symbolProcessor = (schema, ctx, json, params) => {
    handleUnrepresentable(schema, ctx, json, params, "Symbols cannot be represented in JSON Schema");
  }, nullProcessor = (_schema, ctx, json, _params) => {
    if (ctx.target === "openapi-3.0") {
      json.type = "string";
      json.nullable = true;
      json.enum = [null];
    } else {
      json.type = "null";
    }
  }, undefinedProcessor = (schema, ctx, json, params) => {
    handleUnrepresentable(schema, ctx, json, params, "Undefined cannot be represented in JSON Schema");
  }, voidProcessor = (schema, ctx, json, params) => {
    handleUnrepresentable(schema, ctx, json, params, "Void cannot be represented in JSON Schema");
  }, neverProcessor = (_schema, _ctx, json, _params) => {
    json.not = {};
  }, anyProcessor = (_schema, _ctx, _json, _params) => {}, unknownProcessor = (_schema, _ctx, _json, _params) => {}, dateProcessor = (schema, ctx, json, params) => {
    handleUnrepresentable(schema, ctx, json, params, "Date cannot be represented in JSON Schema");
  }, enumProcessor = (schema, _ctx, json, _params) => {
    const def = schema._zod.def;
    const values = getEnumValues(def.entries);
    if (values.length === 0) {
      json.not = {};
      return;
    }
    if (values.every((v) => typeof v === "number"))
      json.type = "number";
    if (values.every((v) => typeof v === "string"))
      json.type = "string";
    json.enum = values;
  }, literalProcessor = (schema, ctx, json, params) => {
    const def = schema._zod.def;
    if (def.values.length === 0) {
      json.not = {};
      return;
    }
    const vals = [];
    for (const val of def.values) {
      if (val === undefined) {
        if (handleUnrepresentable(schema, ctx, json, params, "Literal `undefined` cannot be represented in JSON Schema"))
          return;
      } else if (typeof val === "bigint") {
        if (handleUnrepresentable(schema, ctx, json, params, "BigInt literals cannot be represented in JSON Schema"))
          return;
        vals.push(Number(val));
      } else {
        vals.push(val);
      }
    }
    if (vals.length === 0) {} else if (vals.length === 1) {
      const val = vals[0];
      json.type = val === null ? "null" : typeof val;
      if (ctx.target === "draft-04" || ctx.target === "openapi-3.0") {
        json.enum = [val];
      } else {
        json.const = val;
      }
    } else {
      if (vals.every((v) => typeof v === "number"))
        json.type = "number";
      if (vals.every((v) => typeof v === "string"))
        json.type = "string";
      if (vals.every((v) => typeof v === "boolean"))
        json.type = "boolean";
      if (vals.every((v) => v === null))
        json.type = "null";
      json.enum = vals;
    }
  }, nanProcessor = (schema, ctx, json, params) => {
    handleUnrepresentable(schema, ctx, json, params, "NaN cannot be represented in JSON Schema");
  }, templateLiteralProcessor = (schema, _ctx, json, _params) => {
    const _json = json;
    const pattern = schema._zod.pattern;
    if (!pattern)
      throw new Error("Pattern not found in template literal");
    _json.type = "string";
    _json.pattern = pattern.source;
  }, fileProcessor = (schema, _ctx, json, _params) => {
    const _json = json;
    _json.type = "string";
    _json.format = "binary";
    _json.contentEncoding = "binary";
    const { minimum, maximum, mime } = aggregateChecks(schema);
    if (minimum !== undefined)
      _json.minLength = minimum;
    if (maximum !== undefined)
      _json.maxLength = maximum;
    if (!mime)
      return;
    if (mime.length === 0)
      _json.not = {};
    else if (mime.length === 1)
      _json.contentMediaType = mime[0];
    else
      _json.anyOf = mime.map((m) => ({ contentMediaType: m }));
  }, successProcessor = (_schema, _ctx, json, _params) => {
    json.type = "boolean";
  }, customProcessor = (schema, ctx, json, params) => {
    handleUnrepresentable(schema, ctx, json, params, "Custom types cannot be represented in JSON Schema");
  }, functionProcessor = (schema, ctx, json, params) => {
    handleUnrepresentable(schema, ctx, json, params, "Function types cannot be represented in JSON Schema");
  }, transformProcessor = (schema, ctx, json, params) => {
    handleUnrepresentable(schema, ctx, json, params, "Transforms cannot be represented in JSON Schema");
  }, mapProcessor = (schema, ctx, json, params) => {
    handleUnrepresentable(schema, ctx, json, params, "Map cannot be represented in JSON Schema");
  }, setProcessor = (schema, ctx, json, params) => {
    handleUnrepresentable(schema, ctx, json, params, "Set cannot be represented in JSON Schema");
  }, arrayProcessor = (schema, ctx, _json, params) => {
    const json = _json;
    const def = schema._zod.def;
    const { minimum, maximum } = aggregateChecks(schema);
    if (typeof minimum === "number")
      json.minItems = minimum;
    if (typeof maximum === "number")
      json.maxItems = maximum;
    json.type = "array";
    json.items = processSchema(def.element, ctx, {
      ...params,
      path: [...params.path, "items"]
    });
  }, objectProcessor = (schema, ctx, _json, params) => {
    const json = _json;
    const def = schema._zod.def;
    const shape = def.shape;
    const symbolKeys = Object.getOwnPropertySymbols(shape);
    if (symbolKeys.length && handleUnrepresentable(schema, ctx, json, params, "Symbol keys cannot be represented in JSON Schema")) {
      return;
    }
    json.type = "object";
    json.properties = {};
    for (const key in shape) {
      assignProp(json.properties, key, processSchema(shape[key], ctx, {
        ...params,
        path: [...params.path, "properties", key]
      }));
    }
    const requiredKeys = [];
    for (const key of Object.keys(shape)) {
      const field = def.shape[key];
      if (ctx.io === "input" ? inputOptin(field) === undefined : field._zod.optout === undefined) {
        requiredKeys.push(key);
      }
    }
    if (requiredKeys.length > 0) {
      json.required = requiredKeys;
    }
    if (def.catchall?._zod.def.type === "never") {
      json.additionalProperties = false;
    } else if (!def.catchall) {
      if (ctx.io === "output")
        json.additionalProperties = false;
    } else if (def.catchall) {
      json.additionalProperties = processSchema(def.catchall, ctx, {
        ...params,
        path: [...params.path, "additionalProperties"]
      });
    }
  }, unionProcessor = (schema, ctx, json, params) => {
    const def = schema._zod.def;
    const isExclusive = def.inclusive === false;
    const options = def.options.map((x, i) => processSchema(x, ctx, {
      ...params,
      path: [...params.path, isExclusive ? "oneOf" : "anyOf", i]
    }));
    if (isExclusive) {
      json.oneOf = options;
    } else {
      json.anyOf = options;
    }
  }, intersectionProcessor = (schema, ctx, json, params) => {
    const def = schema._zod.def;
    const a = processSchema(def.left, ctx, {
      ...params,
      path: [...params.path, "allOf", 0]
    });
    const b = processSchema(def.right, ctx, {
      ...params,
      path: [...params.path, "allOf", 1]
    });
    const isSimpleIntersection = (val) => ("allOf" in val) && Object.keys(val).length === 1;
    const allOf = [
      ...isSimpleIntersection(a) ? a.allOf : [a],
      ...isSimpleIntersection(b) ? b.allOf : [b]
    ];
    json.allOf = allOf;
    ctx.intersections.push(allOf);
  }, tupleProcessor = (schema, ctx, _json, params) => {
    const json = _json;
    const def = schema._zod.def;
    json.type = "array";
    const prefixPath = ctx.target === "draft-2020-12" ? "prefixItems" : "items";
    const restPath = ctx.target === "draft-2020-12" ? "items" : ctx.target === "openapi-3.0" ? "items" : "additionalItems";
    const prefixItems = def.items.map((x, i) => processSchema(x, ctx, {
      ...params,
      path: [...params.path, prefixPath, i]
    }));
    const rest = def.rest ? processSchema(def.rest, ctx, {
      ...params,
      path: [...params.path, restPath, ...ctx.target === "openapi-3.0" ? [def.items.length] : []]
    }) : null;
    let minItems = def.items.length;
    while (minItems > 0) {
      const item = def.items[minItems - 1];
      const optional = ctx.io === "input" ? inputOptin(item) !== undefined : item._zod.optout === "optional";
      if (!optional)
        break;
      minItems--;
    }
    const maxItems = def.items.length;
    const isClosed = !def.rest;
    if (ctx.target === "draft-2020-12") {
      json.prefixItems = prefixItems;
      if (isClosed) {
        json.items = false;
      } else if (rest) {
        json.items = rest;
      }
      if (minItems > 0)
        json.minItems = minItems;
      if (isClosed)
        json.maxItems = maxItems;
    } else if (ctx.target === "openapi-3.0") {
      json.items = {
        anyOf: prefixItems
      };
      if (rest) {
        json.items.anyOf.push(rest);
      }
      if (minItems > 0)
        json.minItems = minItems;
      if (isClosed)
        json.maxItems = maxItems;
    } else {
      json.items = prefixItems;
      if (isClosed) {
        json.additionalItems = false;
      } else if (rest) {
        json.additionalItems = rest;
      }
      if (minItems > 0)
        json.minItems = minItems;
      if (isClosed)
        json.maxItems = maxItems;
    }
    const { minimum, maximum } = aggregateChecks(schema);
    if (typeof minimum === "number")
      json.minItems = minimum;
    if (typeof maximum === "number")
      json.maxItems = maximum;
  }, pendingRecords, recordProcessor = (schema, ctx, _json, params) => {
    const json = _json;
    const def = schema._zod.def;
    json.type = "object";
    const keyType = def.keyType;
    const patterns = aggregateChecks(keyType).patterns;
    if (def.mode === "loose" && patterns && patterns.size > 0) {
      const valueSchema = processSchema(def.valueType, ctx, {
        ...params,
        path: [...params.path, "patternProperties", "*"]
      });
      json.patternProperties = {};
      for (const pattern of patterns) {
        assignProp(json.patternProperties, exactPattern(pattern).source, valueSchema);
      }
    } else {
      if (ctx.target === "draft-07" || ctx.target === "draft-2020-12") {
        json.propertyNames = processSchema(def.keyType, ctx, {
          ...params,
          path: [...params.path, "propertyNames"]
        });
        let pending = pendingRecords.get(ctx);
        if (!pending) {
          pending = [];
          pendingRecords.set(ctx, pending);
          ctx.deferred.push(() => rewriteKeyNames(ctx));
        }
        pending.push(schema);
      }
      json.additionalProperties = processSchema(def.valueType, ctx, {
        ...params,
        path: [...params.path, "additionalProperties"]
      });
    }
    const keyValues = keyType._zod.values;
    const omittableOnInput = ctx.io === "input" && inputOptin(def.valueType) !== undefined;
    if (keyValues && !def.partial && !omittableOnInput) {
      const validKeyValues = [...keyValues].filter((v) => typeof v === "string" || typeof v === "number");
      if (validKeyValues.length > 0) {
        json.required = validKeyValues.map(String);
      }
    }
  }, nullableProcessor = (schema, ctx, json, params) => {
    const def = schema._zod.def;
    const inner = processSchema(def.innerType, ctx, params);
    const seen = ctx.seen.get(schema);
    if (ctx.target === "openapi-3.0") {
      seen.ref = def.innerType;
      json.nullable = true;
    } else {
      json.anyOf = [inner, { type: "null" }];
    }
  }, nonoptionalProcessor = (schema, ctx, _json, params) => {
    const def = schema._zod.def;
    processSchema(def.innerType, ctx, params);
    const seen = ctx.seen.get(schema);
    seen.ref = def.innerType;
  }, UNREPRESENTABLE_DEFAULT, defaultProcessor = (schema, ctx, json, params) => {
    const def = schema._zod.def;
    processSchema(def.innerType, ctx, params);
    const seen = ctx.seen.get(schema);
    seen.ref = def.innerType;
    const value = serializeDefaultValue(def.defaultValue, schema, ctx, json, params);
    if (value !== UNREPRESENTABLE_DEFAULT)
      json.default = value;
  }, prefaultProcessor = (schema, ctx, json, params) => {
    const def = schema._zod.def;
    processSchema(def.innerType, ctx, params);
    const seen = ctx.seen.get(schema);
    seen.ref = def.innerType;
    if (ctx.io !== "input")
      return;
    const value = serializeDefaultValue(def.defaultValue, schema, ctx, json, params);
    if (value !== UNREPRESENTABLE_DEFAULT)
      json._prefault = value;
  }, catchProcessor = (schema, ctx, json, params) => {
    const def = schema._zod.def;
    processSchema(def.innerType, ctx, params);
    const seen = ctx.seen.get(schema);
    seen.ref = def.innerType;
    let catchValue;
    try {
      catchValue = def.catchValue(undefined);
    } catch {
      handleUnrepresentable(schema, ctx, json, params, "Dynamic catch values are not supported in JSON Schema");
      return;
    }
    json.default = catchValue;
  }, pipeProcessor = (schema, ctx, _json, params) => {
    const def = schema._zod.def;
    const inIsTransform = def.in._zod.traits.has("$ZodTransform");
    const innerType = ctx.io === "input" ? inIsTransform ? def.out : def.in : def.out;
    processSchema(innerType, ctx, params);
    const seen = ctx.seen.get(schema);
    seen.ref = innerType;
  }, readonlyProcessor = (schema, ctx, json, params) => {
    const def = schema._zod.def;
    processSchema(def.innerType, ctx, params);
    const seen = ctx.seen.get(schema);
    seen.ref = def.innerType;
    json.readOnly = true;
  }, promiseProcessor = (schema, ctx, _json, params) => {
    const def = schema._zod.def;
    processSchema(def.innerType, ctx, params);
    const seen = ctx.seen.get(schema);
    seen.ref = def.innerType;
  }, optionalProcessor = (schema, ctx, _json, params) => {
    const def = schema._zod.def;
    processSchema(def.innerType, ctx, params);
    const seen = ctx.seen.get(schema);
    seen.ref = def.innerType;
  }, lazyProcessor = (schema, ctx, _json, params) => {
    const innerType = schema._zod.innerType;
    processSchema(innerType, ctx, params);
    const seen = ctx.seen.get(schema);
    seen.ref = innerType;
  }, allProcessors;
  var init_json_schema_processors = __esm(() => {
    init_regexes();
    init_schemas();
    init_to_json_schema();
    init_util();
    contributors = {
      greater_than: (agg, def) => narrowMin(agg, def.inclusive ? "minimum" : "exclusiveMinimum", def.value),
      less_than: (agg, def) => narrowMax(agg, def.inclusive ? "maximum" : "exclusiveMaximum", def.value),
      multiple_of: (agg, def) => addDivisor(agg, def.value),
      number_format: formatContributor(NUMBER_FORMAT_RANGES),
      bigint_format: formatContributor(BIGINT_FORMAT_RANGES),
      min_length: minContributor,
      max_length: maxContributor,
      length_equals: (agg, def) => narrowBoth(agg, def.length),
      min_size: minContributor,
      max_size: maxContributor,
      size_equals: (agg, def) => narrowBoth(agg, def.size),
      string_format: (agg, def) => {
        setFormat(agg, def.format);
        if (def.pattern)
          addPattern(agg, def.pattern);
        if (def.format === "base64" || def.format === "base64url")
          agg.contentEncoding = def.format;
        if (def.local || def.precision === -1)
          agg.laxFormat = true;
      },
      mime_type: (agg, def) => intersectMime(agg, def.mime)
    };
    formatMap = {
      guid: "uuid",
      url: "uri",
      datetime: "date-time",
      json_string: "json-string",
      regex: ""
    };
    exactPatterns = new Map([
      [base64Charset, base64],
      [base64urlCharset, base64url]
    ]);
    pendingRecords = new WeakMap;
    UNREPRESENTABLE_DEFAULT = Symbol();
    allProcessors = {
      string: stringProcessor,
      number: numberProcessor,
      boolean: booleanProcessor,
      bigint: bigintProcessor,
      symbol: symbolProcessor,
      null: nullProcessor,
      undefined: undefinedProcessor,
      void: voidProcessor,
      never: neverProcessor,
      any: anyProcessor,
      unknown: unknownProcessor,
      date: dateProcessor,
      enum: enumProcessor,
      literal: literalProcessor,
      nan: nanProcessor,
      template_literal: templateLiteralProcessor,
      file: fileProcessor,
      success: successProcessor,
      custom: customProcessor,
      function: functionProcessor,
      transform: transformProcessor,
      map: mapProcessor,
      set: setProcessor,
      array: arrayProcessor,
      object: objectProcessor,
      union: unionProcessor,
      intersection: intersectionProcessor,
      tuple: tupleProcessor,
      record: recordProcessor,
      nullable: nullableProcessor,
      nonoptional: nonoptionalProcessor,
      default: defaultProcessor,
      prefault: prefaultProcessor,
      catch: catchProcessor,
      pipe: pipeProcessor,
      readonly: readonlyProcessor,
      promise: promiseProcessor,
      optional: optionalProcessor,
      lazy: lazyProcessor
    };
  });

  // node_modules/zod/v4/core/json-schema-generator.js
  class JSONSchemaGenerator {
    get metadataRegistry() {
      return this.ctx.metadataRegistry;
    }
    get target() {
      return this.ctx.target;
    }
    get unrepresentable() {
      return this.ctx.unrepresentable;
    }
    get override() {
      return this.ctx.override;
    }
    get io() {
      return this.ctx.io;
    }
    get counter() {
      return this.ctx.counter;
    }
    set counter(value) {
      this.ctx.counter = value;
    }
    get seen() {
      return this.ctx.seen;
    }
    constructor(params) {
      let normalizedTarget = params?.target ?? "draft-2020-12";
      if (normalizedTarget === "draft-4")
        normalizedTarget = "draft-04";
      if (normalizedTarget === "draft-7")
        normalizedTarget = "draft-07";
      this.ctx = initializeContext({
        processors: allProcessors,
        target: normalizedTarget,
        ...params?.metadata && { metadata: params.metadata },
        ...params?.unrepresentable && { unrepresentable: params.unrepresentable },
        ...params?.override && { override: params.override },
        ...params?.io && { io: params.io }
      });
    }
    process(schema, _params = { path: [], schemaPath: [] }) {
      return processSchema(schema, this.ctx, _params);
    }
    emit(schema, _params) {
      if (_params) {
        if (_params.cycles)
          this.ctx.cycles = _params.cycles;
        if (_params.reused)
          this.ctx.reused = _params.reused;
        if (_params.external)
          this.ctx.external = _params.external;
      }
      this.ctx.sharedDefsExtractedFor = undefined;
      this.ctx.sharedEmitDoneFor = undefined;
      extractDefs(this.ctx, schema);
      const result = finalize(this.ctx, schema);
      const { "~standard": _, ...plainResult } = result;
      return plainResult;
    }
  }
  var init_json_schema_generator = __esm(() => {
    init_json_schema_processors();
    init_to_json_schema();
  });

  // node_modules/zod/v4/core/json-schema.js
  var exports_json_schema = {};
  var init_json_schema = () => {};

  // node_modules/zod/v4/core/index.js
  var exports_core2 = {};
  __export(exports_core2, {
    withParser: () => withParser,
    version: () => version,
    validateURL: () => validateURL,
    validateAsync: () => validateAsync,
    validate: () => validate,
    util: () => exports_util,
    urlProtocolOk: () => urlProtocolOk,
    urlHostnameOk: () => urlHostnameOk,
    treeifyError: () => treeifyError,
    toZod: () => toZod,
    toJSONSchema: () => toJSONSchema,
    toDotPath: () => toDotPath,
    stripTabAndNewline: () => stripTabAndNewline,
    standardProps: () => standardProps,
    safeParseAsync: () => safeParseAsync,
    safeParse: () => safeParse,
    safeEncodeAsync: () => safeEncodeAsync,
    safeEncode: () => safeEncode,
    safeDecodeAsync: () => safeDecodeAsync,
    safeDecode: () => safeDecode,
    registry: () => registry,
    regexes: () => exports_regexes,
    processSchema: () => processSchema,
    process: () => processSchema,
    prettifyError: () => prettifyError,
    parseURLObject: () => parseURLObject,
    parseAsync: () => parseAsync,
    parse: () => parse,
    meta: () => meta,
    mergeValues: () => mergeValues,
    memoizer: () => memoizer,
    locales: () => exports_locales,
    isValidJWT: () => isValidJWT,
    isValidIPv6: () => isValidIPv6,
    isValidIBAN: () => isValidIBAN,
    isValidCreditCard: () => isValidCreditCard,
    isValidCIDRv6: () => isValidCIDRv6,
    isValidBase64URL: () => isValidBase64URL,
    isValidBase64: () => isValidBase64,
    isRecursiveSchema: () => isRecursiveSchema,
    isBackEdge: () => isBackEdge,
    initializeContext: () => initializeContext,
    handleUnrepresentable: () => handleUnrepresentable,
    globalRegistry: () => globalRegistry,
    globalConfig: () => globalConfig,
    getDiscriminatedOption: () => getDiscriminatedOption,
    formatError: () => formatError,
    flattenError: () => flattenError,
    finalize: () => finalize,
    extractDefs: () => extractDefs,
    encodeAsync: () => encodeAsync,
    encode: () => encode,
    describe: () => describe,
    decodeAsync: () => decodeAsync,
    decode: () => decode,
    createToJSONSchemaMethod: () => createToJSONSchemaMethod,
    createStandardJSONSchemaMethod: () => createStandardJSONSchemaMethod,
    config: () => config,
    compileFn: () => compileFn,
    compile: () => compile,
    clone: () => clone,
    canParseURL: () => canParseURL,
    base64urlCharset: () => base64urlCharset,
    base64Charset: () => base64Charset,
    _xor: () => _xor,
    _xid: () => _xid,
    _void: () => _void,
    _uuidv7: () => _uuidv7,
    _uuidv6: () => _uuidv6,
    _uuidv4: () => _uuidv4,
    _uuid: () => _uuid,
    _url: () => _url,
    _uppercase: () => _uppercase,
    _unknown: () => _unknown,
    _union: () => _union,
    _undefined: () => _undefined2,
    _ulid: () => _ulid,
    _uint64: () => _uint64,
    _uint32: () => _uint32,
    _tuple: () => _tuple,
    _trim: () => _trim,
    _transform: () => _transform,
    _toUpperCase: () => _toUpperCase,
    _toLowerCase: () => _toLowerCase,
    _templateLiteral: () => _templateLiteral,
    _symbol: () => _symbol,
    _superRefine: () => _superRefine,
    _success: () => _success,
    _stringbool: () => _stringbool,
    _stringFormat: () => _stringFormat,
    _string: () => _string,
    _startsWith: () => _startsWith,
    _slugify: () => _slugify,
    _size: () => _size,
    _set: () => _set,
    _safeParseAsync: () => _safeParseAsync,
    _safeParse: () => _safeParse,
    _safeEncodeAsync: () => _safeEncodeAsync,
    _safeEncode: () => _safeEncode,
    _safeDecodeAsync: () => _safeDecodeAsync,
    _safeDecode: () => _safeDecode,
    _regex: () => _regex,
    _refine: () => _refine,
    _record: () => _record,
    _readonly: () => _readonly,
    _property: () => _property,
    _properties: () => _properties,
    _promise: () => _promise,
    _positive: () => _positive,
    _pipe: () => _pipe,
    _parseAsync: () => _parseAsync,
    _parse: () => _parse,
    _overwrite: () => _overwrite,
    _optional: () => _optional,
    _number: () => _number,
    _nullable: () => _nullable,
    _null: () => _null2,
    _normalize: () => _normalize,
    _nonpositive: () => _nonpositive,
    _nonoptional: () => _nonoptional,
    _nonnegative: () => _nonnegative,
    _never: () => _never,
    _negative: () => _negative,
    _nativeEnum: () => _nativeEnum,
    _nanoid: () => _nanoid,
    _nan: () => _nan,
    _multipleOf: () => _multipleOf,
    _minSize: () => _minSize,
    _minLength: () => _minLength,
    _min: () => _gte,
    _mime: () => _mime,
    _maxSize: () => _maxSize,
    _maxLength: () => _maxLength,
    _max: () => _lte,
    _map: () => _map,
    _mac: () => _mac,
    _lte: () => _lte,
    _lt: () => _lt,
    _lowercase: () => _lowercase,
    _literal: () => _literal,
    _length: () => _length,
    _lazy: () => _lazy,
    _ksuid: () => _ksuid,
    _jwt: () => _jwt,
    _isoTime: () => _isoTime,
    _isoDuration: () => _isoDuration,
    _isoDateTime: () => _isoDateTime,
    _isoDate: () => _isoDate,
    _ipv6: () => _ipv6,
    _ipv4: () => _ipv4,
    _intersection: () => _intersection,
    _int64: () => _int64,
    _int32: () => _int32,
    _int: () => _int,
    _includes: () => _includes,
    _iban: () => _iban,
    _guid: () => _guid,
    _gte: () => _gte,
    _gt: () => _gt,
    _float64: () => _float64,
    _float32: () => _float32,
    _file: () => _file,
    _enum: () => _enum,
    _endsWith: () => _endsWith,
    _encodeAsync: () => _encodeAsync,
    _encode: () => _encode,
    _emoji: () => _emoji2,
    _email: () => _email,
    _e164: () => _e164,
    _discriminatedUnion: () => _discriminatedUnion,
    _default: () => _default,
    _decodeAsync: () => _decodeAsync,
    _decode: () => _decode,
    _date: () => _date,
    _custom: () => _custom,
    _cuid2: () => _cuid2,
    _cuid: () => _cuid,
    _creditCard: () => _creditCard,
    _coercedString: () => _coercedString,
    _coercedNumber: () => _coercedNumber,
    _coercedDate: () => _coercedDate,
    _coercedBoolean: () => _coercedBoolean,
    _coercedBigint: () => _coercedBigint,
    _cidrv6: () => _cidrv6,
    _cidrv4: () => _cidrv4,
    _check: () => _check,
    _catch: () => _catch,
    _boolean: () => _boolean,
    _bigint: () => _bigint,
    _base64url: () => _base64url,
    _base64: () => _base64,
    _array: () => _array,
    _any: () => _any,
    ZodCompileUnsupportedError: () => ZodCompileUnsupportedError,
    ZodCompileAsyncError: () => ZodCompileAsyncError,
    URL_UNPARSEABLE: () => URL_UNPARSEABLE,
    URL_BAD_FORMAT: () => URL_BAD_FORMAT,
    TimePrecision: () => TimePrecision,
    NEVER: () => NEVER,
    JSONSchemaGenerator: () => JSONSchemaGenerator,
    JSONSchema: () => exports_json_schema,
    INVALID: () => INVALID,
    Doc: () => Doc,
    $output: () => $output,
    $input: () => $input,
    $constructor: () => $constructor,
    $brand: () => $brand,
    $ZodXor: () => $ZodXor,
    $ZodXID: () => $ZodXID,
    $ZodVoid: () => $ZodVoid,
    $ZodUnknown: () => $ZodUnknown,
    $ZodUnion: () => $ZodUnion,
    $ZodUndefined: () => $ZodUndefined,
    $ZodUUID: () => $ZodUUID,
    $ZodURL: () => $ZodURL,
    $ZodULID: () => $ZodULID,
    $ZodType: () => $ZodType,
    $ZodTuple: () => $ZodTuple,
    $ZodTransform: () => $ZodTransform,
    $ZodTemplateLiteral: () => $ZodTemplateLiteral,
    $ZodSymbol: () => $ZodSymbol,
    $ZodSuccess: () => $ZodSuccess,
    $ZodStringFormat: () => $ZodStringFormat,
    $ZodString: () => $ZodString,
    $ZodSet: () => $ZodSet,
    $ZodRegistry: () => $ZodRegistry,
    $ZodRecord: () => $ZodRecord,
    $ZodRealError: () => $ZodRealError,
    $ZodReadonly: () => $ZodReadonly,
    $ZodPromise: () => $ZodPromise,
    $ZodPreprocess: () => $ZodPreprocess,
    $ZodPrefault: () => $ZodPrefault,
    $ZodPipe: () => $ZodPipe,
    $ZodOptional: () => $ZodOptional,
    $ZodObjectJIT: () => $ZodObjectJIT,
    $ZodObject: () => $ZodObject,
    $ZodNumberFormat: () => $ZodNumberFormat,
    $ZodNumber: () => $ZodNumber,
    $ZodNullable: () => $ZodNullable,
    $ZodNull: () => $ZodNull,
    $ZodNonOptional: () => $ZodNonOptional,
    $ZodNever: () => $ZodNever,
    $ZodNanoID: () => $ZodNanoID,
    $ZodNaN: () => $ZodNaN,
    $ZodMap: () => $ZodMap,
    $ZodMAC: () => $ZodMAC,
    $ZodLiteral: () => $ZodLiteral,
    $ZodLazy: () => $ZodLazy,
    $ZodKSUID: () => $ZodKSUID,
    $ZodJWT: () => $ZodJWT,
    $ZodIntersection: () => $ZodIntersection,
    $ZodISOTime: () => $ZodISOTime,
    $ZodISODuration: () => $ZodISODuration,
    $ZodISODateTime: () => $ZodISODateTime,
    $ZodISODate: () => $ZodISODate,
    $ZodIPv6: () => $ZodIPv6,
    $ZodIPv4: () => $ZodIPv4,
    $ZodIBAN: () => $ZodIBAN,
    $ZodGUID: () => $ZodGUID,
    $ZodFunction: () => $ZodFunction,
    $ZodFile: () => $ZodFile,
    $ZodExactOptional: () => $ZodExactOptional,
    $ZodError: () => $ZodError,
    $ZodEnum: () => $ZodEnum,
    $ZodEncodeError: () => $ZodEncodeError,
    $ZodEmoji: () => $ZodEmoji,
    $ZodEmail: () => $ZodEmail,
    $ZodE164: () => $ZodE164,
    $ZodDiscriminatedUnion: () => $ZodDiscriminatedUnion,
    $ZodDefault: () => $ZodDefault,
    $ZodDate: () => $ZodDate,
    $ZodCyclicError: () => $ZodCyclicError,
    $ZodCustomStringFormat: () => $ZodCustomStringFormat,
    $ZodCustom: () => $ZodCustom,
    $ZodCreditCard: () => $ZodCreditCard,
    $ZodCodec: () => $ZodCodec,
    $ZodCheckUpperCase: () => $ZodCheckUpperCase,
    $ZodCheckStringFormat: () => $ZodCheckStringFormat,
    $ZodCheckStartsWith: () => $ZodCheckStartsWith,
    $ZodCheckSizeEquals: () => $ZodCheckSizeEquals,
    $ZodCheckRegex: () => $ZodCheckRegex,
    $ZodCheckProperty: () => $ZodCheckProperty,
    $ZodCheckProperties: () => $ZodCheckProperties,
    $ZodCheckOverwrite: () => $ZodCheckOverwrite,
    $ZodCheckNumberFormat: () => $ZodCheckNumberFormat,
    $ZodCheckMultipleOf: () => $ZodCheckMultipleOf,
    $ZodCheckMinSize: () => $ZodCheckMinSize,
    $ZodCheckMinLength: () => $ZodCheckMinLength,
    $ZodCheckMimeType: () => $ZodCheckMimeType,
    $ZodCheckMaxSize: () => $ZodCheckMaxSize,
    $ZodCheckMaxLength: () => $ZodCheckMaxLength,
    $ZodCheckLowerCase: () => $ZodCheckLowerCase,
    $ZodCheckLessThan: () => $ZodCheckLessThan,
    $ZodCheckLengthEquals: () => $ZodCheckLengthEquals,
    $ZodCheckIncludes: () => $ZodCheckIncludes,
    $ZodCheckGreaterThan: () => $ZodCheckGreaterThan,
    $ZodCheckEndsWith: () => $ZodCheckEndsWith,
    $ZodCheckBigIntFormat: () => $ZodCheckBigIntFormat,
    $ZodCheck: () => $ZodCheck,
    $ZodCatch: () => $ZodCatch,
    $ZodCUID2: () => $ZodCUID2,
    $ZodCUID: () => $ZodCUID,
    $ZodCIDRv6: () => $ZodCIDRv6,
    $ZodCIDRv4: () => $ZodCIDRv4,
    $ZodBoolean: () => $ZodBoolean,
    $ZodBigIntFormat: () => $ZodBigIntFormat,
    $ZodBigInt: () => $ZodBigInt,
    $ZodBase64URL: () => $ZodBase64URL,
    $ZodBase64: () => $ZodBase64,
    $ZodAsyncError: () => $ZodAsyncError,
    $ZodArray: () => $ZodArray,
    $ZodAny: () => $ZodAny
  });
  var init_core2 = __esm(() => {
    init_util();
    init_util();
    init_regexes();
    init_locales();
    init_json_schema_processors();
    init_json_schema_generator();
    init_json_schema();
    init_core();
    init_parse();
    init_errors();
    init_schemas();
    init_memoizer();
    init_checks();
    init_versions();
    init_registries();
    init_compile();
    init_api();
    init_to_json_schema();
  });

  // node_modules/zod/v4/classic/checks.js
  var exports_checks2 = {};
  __export(exports_checks2, {
    uppercase: () => _uppercase,
    trim: () => _trim,
    toUpperCase: () => _toUpperCase,
    toLowerCase: () => _toLowerCase,
    startsWith: () => _startsWith,
    slugify: () => _slugify,
    size: () => _size,
    regex: () => _regex,
    property: () => _property,
    properties: () => _properties,
    positive: () => _positive,
    overwrite: () => _overwrite,
    normalize: () => _normalize,
    nonpositive: () => _nonpositive,
    nonnegative: () => _nonnegative,
    negative: () => _negative,
    multipleOf: () => _multipleOf,
    minSize: () => _minSize,
    minLength: () => _minLength,
    mime: () => _mime,
    maxSize: () => _maxSize,
    maxLength: () => _maxLength,
    lte: () => _lte,
    lt: () => _lt,
    lowercase: () => _lowercase,
    length: () => _length,
    includes: () => _includes,
    gte: () => _gte,
    gt: () => _gt,
    endsWith: () => _endsWith
  });
  var init_checks2 = __esm(() => {
    init_core2();
  });

  // node_modules/zod/v4/classic/errors.js
  function _lazyMethod(proto, key, make) {
    Object.defineProperty(proto, key, {
      configurable: true,
      enumerable: false,
      get() {
        const value = make(this);
        Object.defineProperty(this, key, { value, configurable: true, writable: true });
        return value;
      },
      set(value) {
        Object.defineProperty(this, key, { value, configurable: true, writable: true });
      }
    });
  }
  var _installedErrorProtos, initializer2 = (inst, issues) => {
    $ZodError.init(inst, issues);
    inst.name = "ZodError";
    const proto = Object.getPrototypeOf(inst);
    if (_installedErrorProtos.has(proto))
      return;
    _installedErrorProtos.add(proto);
    _lazyMethod(proto, "format", (self) => (mapper) => formatError(self, mapper));
    _lazyMethod(proto, "flatten", (self) => (mapper) => flattenError(self, mapper));
    _lazyMethod(proto, "addIssue", (self) => (issue2) => {
      self.issues.push(issue2);
      self.message = JSON.stringify(self.issues, jsonStringifyReplacer, 2);
    });
    _lazyMethod(proto, "addIssues", (self) => (issues2) => {
      self.issues.push(...issues2);
      self.message = JSON.stringify(self.issues, jsonStringifyReplacer, 2);
    });
    Object.defineProperty(proto, "isEmpty", {
      configurable: true,
      enumerable: false,
      get() {
        return this.issues.length === 0;
      }
    });
  }, ZodError, ZodRealError;
  var init_errors2 = __esm(() => {
    init_core2();
    init_core2();
    init_util();
    _installedErrorProtos = /* @__PURE__ */ new WeakSet([Object.prototype, Error.prototype]);
    ZodError = /* @__PURE__ */ $constructor("ZodError", initializer2);
    ZodRealError = /* @__PURE__ */ $constructor("ZodError", initializer2, undefined, {
      Parent: Error
    });
  });

  // node_modules/zod/v4/classic/parse.js
  var parse3, parseAsync2, safeParse2, safeParseAsync2, encode2, decode2, encodeAsync2, decodeAsync2, safeEncode2, safeDecode2, safeEncodeAsync2, safeDecodeAsync2;
  var init_parse2 = __esm(() => {
    init_core2();
    init_errors2();
    init_core2();
    parse3 = /* @__PURE__ */ _parse(ZodRealError);
    parseAsync2 = /* @__PURE__ */ _parseAsync(ZodRealError);
    safeParse2 = /* @__PURE__ */ _safeParse(ZodRealError);
    safeParseAsync2 = /* @__PURE__ */ _safeParseAsync(ZodRealError);
    encode2 = /* @__PURE__ */ _encode(ZodRealError);
    decode2 = /* @__PURE__ */ _decode(ZodRealError);
    encodeAsync2 = /* @__PURE__ */ _encodeAsync(ZodRealError);
    decodeAsync2 = /* @__PURE__ */ _decodeAsync(ZodRealError);
    safeEncode2 = /* @__PURE__ */ _safeEncode(ZodRealError);
    safeDecode2 = /* @__PURE__ */ _safeDecode(ZodRealError);
    safeEncodeAsync2 = /* @__PURE__ */ _safeEncodeAsync(ZodRealError);
    safeDecodeAsync2 = /* @__PURE__ */ _safeDecodeAsync(ZodRealError);
  });

  // node_modules/zod/v4/classic/schemas.js
  var exports_schemas2 = {};
  __export(exports_schemas2, {
    xor: () => xor,
    xid: () => xid2,
    void: () => _void2,
    uuidv7: () => uuidv7,
    uuidv6: () => uuidv6,
    uuidv4: () => uuidv4,
    uuid: () => uuid2,
    url: () => url,
    unknown: () => unknown,
    union: () => union,
    undefined: () => _undefined3,
    ulid: () => ulid2,
    uint64: () => uint64,
    uint32: () => uint32,
    tuple: () => tuple,
    transform: () => transform,
    templateLiteral: () => templateLiteral,
    symbol: () => symbol,
    superRefine: () => superRefine,
    success: () => success,
    stringbool: () => stringbool,
    stringFormat: () => stringFormat,
    string: () => string2,
    strictObject: () => strictObject,
    set: () => set,
    refine: () => refine,
    record: () => record,
    readonly: () => readonly,
    promise: () => promise,
    preprocess: () => preprocess,
    prefault: () => prefault,
    pipe: () => pipe,
    partialRecord: () => partialRecord,
    optional: () => optional,
    object: () => object,
    number: () => number2,
    nullish: () => nullish2,
    nullable: () => nullable,
    null: () => _null3,
    nonoptional: () => nonoptional,
    never: () => never,
    nativeEnum: () => nativeEnum,
    nanoid: () => nanoid2,
    nan: () => nan,
    meta: () => meta2,
    map: () => map,
    mac: () => mac2,
    looseRecord: () => looseRecord,
    looseObject: () => looseObject,
    literal: () => literal,
    lazy: () => lazy,
    ksuid: () => ksuid2,
    keyof: () => keyof,
    jwt: () => jwt,
    json: () => json,
    ipv6: () => ipv62,
    ipv4: () => ipv42,
    invertCodec: () => invertCodec,
    intersection: () => intersection,
    int64: () => int64,
    int32: () => int32,
    int: () => int,
    instanceof: () => _instanceof,
    iban: () => iban2,
    httpUrl: () => httpUrl,
    hostname: () => hostname2,
    hex: () => hex2,
    hash: () => hash,
    guid: () => guid2,
    function: () => _function,
    float64: () => float64,
    float32: () => float32,
    file: () => file,
    exactOptional: () => exactOptional,
    enum: () => _enum2,
    emoji: () => emoji2,
    email: () => email2,
    e164: () => e1642,
    discriminatedUnion: () => discriminatedUnion,
    describe: () => describe2,
    date: () => date2,
    custom: () => custom,
    currencyCode: () => currencyCode2,
    cuid2: () => cuid22,
    cuid: () => cuid3,
    creditCard: () => creditCard2,
    codec: () => codec,
    cidrv6: () => cidrv62,
    cidrv4: () => cidrv42,
    check: () => check,
    catch: () => _catch2,
    boolean: () => boolean2,
    bigint: () => bigint2,
    base64url: () => base64url2,
    base64: () => base642,
    array: () => array,
    any: () => any,
    _function: () => _function,
    _default: () => _default2,
    _ZodString: () => _ZodString,
    ZodXor: () => ZodXor,
    ZodXID: () => ZodXID,
    ZodVoid: () => ZodVoid,
    ZodUnknown: () => ZodUnknown,
    ZodUnion: () => ZodUnion,
    ZodUndefined: () => ZodUndefined,
    ZodUUID: () => ZodUUID,
    ZodURL: () => ZodURL,
    ZodULID: () => ZodULID,
    ZodType: () => ZodType,
    ZodTuple: () => ZodTuple,
    ZodTransform: () => ZodTransform,
    ZodTemplateLiteral: () => ZodTemplateLiteral,
    ZodSymbol: () => ZodSymbol,
    ZodSuccess: () => ZodSuccess,
    ZodStringFormat: () => ZodStringFormat,
    ZodString: () => ZodString,
    ZodSet: () => ZodSet,
    ZodRecord: () => ZodRecord,
    ZodReadonly: () => ZodReadonly,
    ZodPromise: () => ZodPromise,
    ZodPreprocess: () => ZodPreprocess,
    ZodPrefault: () => ZodPrefault,
    ZodPipe: () => ZodPipe,
    ZodOptional: () => ZodOptional,
    ZodObject: () => ZodObject,
    ZodNumberFormat: () => ZodNumberFormat,
    ZodNumber: () => ZodNumber,
    ZodNullable: () => ZodNullable,
    ZodNull: () => ZodNull,
    ZodNonOptional: () => ZodNonOptional,
    ZodNever: () => ZodNever,
    ZodNanoID: () => ZodNanoID,
    ZodNaN: () => ZodNaN,
    ZodMap: () => ZodMap,
    ZodMAC: () => ZodMAC,
    ZodLiteral: () => ZodLiteral,
    ZodLazy: () => ZodLazy,
    ZodKSUID: () => ZodKSUID,
    ZodJWT: () => ZodJWT,
    ZodIntersection: () => ZodIntersection,
    ZodInstanceOf: () => ZodInstanceOf,
    ZodISOTime: () => ZodISOTime,
    ZodISODuration: () => ZodISODuration,
    ZodISODateTime: () => ZodISODateTime,
    ZodISODate: () => ZodISODate,
    ZodIPv6: () => ZodIPv6,
    ZodIPv4: () => ZodIPv4,
    ZodIBAN: () => ZodIBAN,
    ZodGUID: () => ZodGUID,
    ZodFunction: () => ZodFunction,
    ZodFile: () => ZodFile,
    ZodExactOptional: () => ZodExactOptional,
    ZodEnum: () => ZodEnum,
    ZodEmoji: () => ZodEmoji,
    ZodEmail: () => ZodEmail,
    ZodE164: () => ZodE164,
    ZodDiscriminatedUnion: () => ZodDiscriminatedUnion,
    ZodDefault: () => ZodDefault,
    ZodDate: () => ZodDate,
    ZodCustomStringFormat: () => ZodCustomStringFormat,
    ZodCustom: () => ZodCustom,
    ZodCreditCard: () => ZodCreditCard,
    ZodCodec: () => ZodCodec,
    ZodCatch: () => ZodCatch,
    ZodCUID2: () => ZodCUID2,
    ZodCUID: () => ZodCUID,
    ZodCIDRv6: () => ZodCIDRv6,
    ZodCIDRv4: () => ZodCIDRv4,
    ZodBoolean: () => ZodBoolean,
    ZodBigIntFormat: () => ZodBigIntFormat,
    ZodBigInt: () => ZodBigInt,
    ZodBase64URL: () => ZodBase64URL,
    ZodBase64: () => ZodBase64,
    ZodArray: () => ZodArray,
    ZodAny: () => ZodAny
  });
  function _ensureDefaultLocale() {
    if (!globalConfig.localeError)
      config(en_default());
  }
  function _ensureDefaultMemoizer() {
    if (!globalConfig.memoizer)
      config({ memoizer: memoizer() });
  }
  function string2(params) {
    return _string(ZodString, params);
  }
  function email2(params) {
    return _email(ZodEmail, params);
  }
  function guid2(params) {
    return _guid(ZodGUID, params);
  }
  function uuid2(params) {
    return _uuid(ZodUUID, params);
  }
  function uuidv4(params) {
    return _uuidv4(ZodUUID, params);
  }
  function uuidv6(params) {
    return _uuidv6(ZodUUID, params);
  }
  function uuidv7(params) {
    return _uuidv7(ZodUUID, params);
  }
  function url(params) {
    return _url(ZodURL, params);
  }
  function httpUrl(params) {
    return _url(ZodURL, {
      protocol: httpProtocol,
      hostname: domain,
      ...exports_util.normalizeParams(params)
    });
  }
  function emoji2(params) {
    return _emoji2(ZodEmoji, params);
  }
  function nanoid2(params) {
    return _nanoid(ZodNanoID, params);
  }
  function cuid3(params) {
    return _cuid(ZodCUID, params);
  }
  function cuid22(params) {
    return _cuid2(ZodCUID2, params);
  }
  function ulid2(params) {
    return _ulid(ZodULID, params);
  }
  function xid2(params) {
    return _xid(ZodXID, params);
  }
  function ksuid2(params) {
    return _ksuid(ZodKSUID, params);
  }
  function ipv42(params) {
    return _ipv4(ZodIPv4, params);
  }
  function mac2(params) {
    return _mac(ZodMAC, params);
  }
  function ipv62(params) {
    return _ipv6(ZodIPv6, params);
  }
  function cidrv42(params) {
    return _cidrv4(ZodCIDRv4, params);
  }
  function cidrv62(params) {
    return _cidrv6(ZodCIDRv6, params);
  }
  function base642(params) {
    return _base64(ZodBase64, params);
  }
  function base64url2(params) {
    return _base64url(ZodBase64URL, params);
  }
  function e1642(params) {
    return _e164(ZodE164, params);
  }
  function creditCard2(params) {
    return _creditCard(ZodCreditCard, params);
  }
  function iban2(params) {
    return _iban(ZodIBAN, params);
  }
  function jwt(params) {
    return _jwt(ZodJWT, params);
  }
  function stringFormat(format, fnOrRegex, _params = {}) {
    return _stringFormat(ZodCustomStringFormat, format, fnOrRegex, _params);
  }
  function hostname2(_params) {
    return _stringFormat(ZodCustomStringFormat, "hostname", hostname, _params);
  }
  function hex2(_params) {
    return _stringFormat(ZodCustomStringFormat, "hex", hex, _params);
  }
  function currencyCode2(_params) {
    return _stringFormat(ZodCustomStringFormat, "currency_code", currencyCode, _params);
  }
  function hash(alg, params) {
    const enc = params?.enc ?? "hex";
    const format = `${alg}_${enc}`;
    const regex = exports_regexes[format];
    if (!regex)
      throw new Error(`Unrecognized hash format: ${format}`);
    return _stringFormat(ZodCustomStringFormat, format, regex, params);
  }
  function number2(params) {
    return _number(ZodNumber, params);
  }
  function int(params) {
    return _int(ZodNumberFormat, params);
  }
  function float32(params) {
    return _float32(ZodNumberFormat, params);
  }
  function float64(params) {
    return _float64(ZodNumberFormat, params);
  }
  function int32(params) {
    return _int32(ZodNumberFormat, params);
  }
  function uint32(params) {
    return _uint32(ZodNumberFormat, params);
  }
  function boolean2(params) {
    return _boolean(ZodBoolean, params);
  }
  function bigint2(params) {
    return _bigint(ZodBigInt, params);
  }
  function int64(params) {
    return _int64(ZodBigIntFormat, params);
  }
  function uint64(params) {
    return _uint64(ZodBigIntFormat, params);
  }
  function symbol(params) {
    return _symbol(ZodSymbol, params);
  }
  function _undefined3(params) {
    return _undefined2(ZodUndefined, params);
  }
  function _null3(params) {
    return _null2(ZodNull, params);
  }
  function any() {
    return _any(ZodAny);
  }
  function unknown() {
    return _unknown(ZodUnknown);
  }
  function never(params) {
    return _never(ZodNever, params);
  }
  function _void2(params) {
    return _void(ZodVoid, params);
  }
  function date2(params) {
    return _date(ZodDate, params);
  }
  function array(element, params) {
    return _array(ZodArray, element, params);
  }
  function keyof(schema) {
    const shape = schema._zod.def.shape;
    return _enum2(Object.keys(shape));
  }
  function object(shape, params) {
    const def = {
      type: "object",
      shape: shape ?? {},
      ...exports_util.normalizeParams(params)
    };
    return new ZodObject(def);
  }
  function strictObject(shape, params) {
    return new ZodObject({
      type: "object",
      shape,
      catchall: never(),
      ...exports_util.normalizeParams(params)
    });
  }
  function looseObject(shape, params) {
    return new ZodObject({
      type: "object",
      shape,
      catchall: unknown(),
      ...exports_util.normalizeParams(params)
    });
  }
  function union(options, params) {
    return new ZodUnion({
      type: "union",
      options,
      ...exports_util.normalizeParams(params)
    });
  }
  function xor(options, params) {
    return new ZodXor({
      type: "union",
      options,
      inclusive: false,
      ...exports_util.normalizeParams(params)
    });
  }
  function discriminatedUnion(discriminator, options, params) {
    return new ZodDiscriminatedUnion({
      type: "union",
      options,
      discriminator,
      ...exports_util.normalizeParams(params)
    });
  }
  function intersection(left, right) {
    return new ZodIntersection({
      type: "intersection",
      left,
      right
    });
  }
  function tuple(items, _paramsOrRest, _params) {
    const hasRest = _paramsOrRest instanceof $ZodType;
    const params = hasRest ? _params : _paramsOrRest;
    const rest = hasRest ? _paramsOrRest : null;
    return new ZodTuple({
      type: "tuple",
      items,
      rest,
      ...exports_util.normalizeParams(params)
    });
  }
  function record(keyType, valueType, params) {
    if (!valueType || !valueType._zod) {
      return new ZodRecord({
        type: "record",
        keyType: string2(),
        valueType: keyType,
        ...exports_util.normalizeParams(valueType)
      });
    }
    return new ZodRecord({
      type: "record",
      keyType,
      valueType,
      ...exports_util.normalizeParams(params)
    });
  }
  function partialRecord(keyType, valueType, params) {
    return new ZodRecord({
      type: "record",
      keyType,
      valueType,
      ...exports_util.normalizeParams(params),
      partial: true
    });
  }
  function looseRecord(keyType, valueType, params) {
    return new ZodRecord({
      type: "record",
      keyType,
      valueType,
      mode: "loose",
      ...exports_util.normalizeParams(params)
    });
  }
  function map(keyType, valueType, params) {
    return new ZodMap({
      type: "map",
      keyType,
      valueType,
      ...exports_util.normalizeParams(params)
    });
  }
  function set(valueType, params) {
    return new ZodSet({
      type: "set",
      valueType,
      ...exports_util.normalizeParams(params)
    });
  }
  function _enum2(values, params) {
    const entries = Array.isArray(values) ? Object.fromEntries(values.map((v) => [v, v])) : values;
    return new ZodEnum({
      type: "enum",
      entries,
      ...exports_util.normalizeParams(params)
    });
  }
  function nativeEnum(entries, params) {
    return new ZodEnum({
      type: "enum",
      entries,
      ...exports_util.normalizeParams(params)
    });
  }
  function literal(value, params) {
    return new ZodLiteral({
      type: "literal",
      values: Array.isArray(value) ? value : [value],
      ...exports_util.normalizeParams(params)
    });
  }
  function file(params) {
    return _file(ZodFile, params);
  }
  function transform(fn) {
    return new ZodTransform({
      type: "transform",
      transform: fn
    });
  }
  function optional(innerType) {
    return new ZodOptional({
      type: "optional",
      innerType
    });
  }
  function exactOptional(innerType) {
    return new ZodExactOptional({
      type: "optional",
      innerType
    });
  }
  function nullable(innerType) {
    return new ZodNullable({
      type: "nullable",
      innerType
    });
  }
  function nullish2(innerType) {
    return optional(nullable(innerType));
  }
  function _default2(innerType, defaultValue) {
    return new ZodDefault({
      type: "default",
      innerType,
      get defaultValue() {
        return typeof defaultValue === "function" ? defaultValue() : exports_util.shallowClone(defaultValue);
      }
    });
  }
  function prefault(innerType, defaultValue) {
    return new ZodPrefault({
      type: "prefault",
      innerType,
      get defaultValue() {
        return typeof defaultValue === "function" ? defaultValue() : exports_util.shallowClone(defaultValue);
      }
    });
  }
  function nonoptional(innerType, params) {
    return new ZodNonOptional({
      type: "nonoptional",
      innerType,
      ...exports_util.normalizeParams(params)
    });
  }
  function success(innerType) {
    return new ZodSuccess({
      type: "success",
      innerType
    });
  }
  function _catch2(innerType, catchValue) {
    return new ZodCatch({
      type: "catch",
      innerType,
      catchValue: typeof catchValue === "function" ? catchValue : exports_util.constantCatch(catchValue)
    });
  }
  function nan(params) {
    return _nan(ZodNaN, params);
  }
  function pipe(in_, out) {
    return new ZodPipe({
      type: "pipe",
      in: in_,
      out
    });
  }
  function codec(in_, out, params) {
    return new ZodCodec({
      type: "pipe",
      in: in_,
      out,
      transform: params.decode,
      reverseTransform: params.encode
    });
  }
  function invertCodec(codec2) {
    const def = codec2._zod.def;
    return new ZodCodec({
      type: "pipe",
      in: def.out,
      out: def.in,
      transform: def.reverseTransform,
      reverseTransform: def.transform
    });
  }
  function readonly(innerType) {
    return new ZodReadonly({
      type: "readonly",
      innerType
    });
  }
  function templateLiteral(parts, params) {
    return new ZodTemplateLiteral({
      type: "template_literal",
      parts,
      ...exports_util.normalizeParams(params)
    });
  }
  function lazy(getter) {
    return new ZodLazy({
      type: "lazy",
      getter
    });
  }
  function promise(innerType) {
    return new ZodPromise({
      type: "promise",
      innerType
    });
  }
  function _function(params) {
    return new ZodFunction({
      type: "function",
      input: Array.isArray(params?.input) ? tuple(params?.input) : params?.input ?? array(unknown()),
      output: params?.output ?? unknown()
    });
  }
  function check(fn) {
    const ch = new $ZodCheck({
      check: "custom"
    });
    ch._zod.check = fn;
    return ch;
  }
  function custom(fn, _params) {
    return _custom(ZodCustom, fn ?? (() => true), _params);
  }
  function refine(fn, _params = {}) {
    return _refine(ZodCustom, fn, _params);
  }
  function superRefine(fn, params) {
    return _superRefine(fn, params);
  }
  function _instanceof(cls, params = {}) {
    const inst = new ZodInstanceOf({
      type: "custom",
      check: "custom",
      fn: (data) => data instanceof cls,
      abort: true,
      ...exports_util.normalizeParams(params)
    });
    inst._zod.bag.Class = cls;
    inst._zod.check = (payload) => {
      if (!(payload.value instanceof cls)) {
        payload.issues.push({
          code: "invalid_type",
          expected: cls.name,
          input: payload.value,
          inst,
          path: [...inst._zod.def.path ?? []]
        });
      }
    };
    return inst;
  }
  function json(params) {
    const jsonSchema = lazy(() => {
      return union([string2(params), number2(), boolean2(), _null3(), array(jsonSchema), record(string2(), jsonSchema)]);
    });
    return jsonSchema;
  }
  function preprocess(fn, schema) {
    return new ZodPreprocess({
      type: "pipe",
      in: transform(fn),
      out: schema
    });
  }
  var ZodType, _ZodString, ZodString, ZodStringFormat, ZodISODateTime, ZodISODate, ZodISOTime, ZodISODuration, ZodEmail, ZodGUID, ZodUUID, ZodURL, ZodEmoji, ZodNanoID, ZodCUID, ZodCUID2, ZodULID, ZodXID, ZodKSUID, ZodIPv4, ZodMAC, ZodIPv6, ZodCIDRv4, ZodCIDRv6, ZodBase64, ZodBase64URL, ZodE164, ZodCreditCard, ZodIBAN, ZodJWT, ZodCustomStringFormat, ZodNumber, ZodNumberFormat, ZodBoolean, ZodBigInt, ZodBigIntFormat, ZodSymbol, ZodUndefined, ZodNull, ZodAny, ZodUnknown, ZodNever, ZodVoid, ZodDate, ZodArray, ZodObject, ZodUnion, ZodXor, ZodDiscriminatedUnion, ZodIntersection, ZodTuple, ZodRecord, ZodMap, ZodSet, ZodEnum, ZodLiteral, ZodFile, ZodTransform, ZodOptional, ZodExactOptional, ZodNullable, ZodDefault, ZodPrefault, ZodNonOptional, ZodSuccess, ZodCatch, ZodNaN, ZodPipe, ZodCodec, ZodPreprocess, ZodReadonly, ZodTemplateLiteral, ZodLazy, ZodPromise, ZodFunction, ZodCustom, describe2, meta2, ZodInstanceOf, stringbool = (...args) => _stringbool({
    Codec: ZodCodec,
    Boolean: ZodBoolean,
    String: ZodString
  }, ...args);
  var init_schemas2 = __esm(() => {
    init_core2();
    init_core2();
    init_json_schema_processors();
    init_regexes();
    init_to_json_schema();
    init_en();
    init_checks2();
    init_parse2();
    ZodType = /* @__PURE__ */ $constructor("ZodType", (inst, def) => {
      _ensureDefaultLocale();
      $ZodType.init(inst, def);
      inst.def = def;
      inst.type = def.type;
      return inst;
    }, {
      check(...chks) {
        const def = this.def;
        return this.clone(exports_util.mergeDefs(def, {
          checks: [
            ...def.checks ?? [],
            ...chks.map((ch) => typeof ch === "function" ? { _zod: { check: ch, def: { check: "custom" }, onattach: [] } } : ch)
          ]
        }), { parent: true });
      },
      with(...chks) {
        return this.check(...chks);
      },
      clone(def, params) {
        return clone(this, def, params);
      },
      brand() {
        return this;
      },
      register(reg, meta2) {
        reg.add(this, meta2);
        return this;
      },
      refine(check, params) {
        return this.check(refine(check, params));
      },
      superRefine(refinement, params) {
        return this.check(superRefine(refinement, params));
      },
      overwrite(fn) {
        return this.check(_overwrite(fn));
      },
      optional() {
        return optional(this);
      },
      exactOptional() {
        return exactOptional(this);
      },
      nullable() {
        return nullable(this);
      },
      nullish() {
        return optional(nullable(this));
      },
      nonoptional(params) {
        return nonoptional(this, params);
      },
      array() {
        return array(this);
      },
      or(arg) {
        return union([this, arg]);
      },
      and(arg) {
        return intersection(this, arg);
      },
      transform(tx) {
        return pipe(this, transform(tx));
      },
      default(d) {
        return _default2(this, d);
      },
      prefault(d) {
        return prefault(this, d);
      },
      catch(params) {
        return _catch2(this, params);
      },
      pipe(target) {
        return pipe(this, target);
      },
      readonly() {
        return readonly(this);
      },
      describe(description) {
        const cl = this.clone();
        globalRegistry.add(cl, { description });
        return cl;
      },
      meta(...args) {
        if (args.length === 0)
          return globalRegistry.get(this);
        const cl = this.clone();
        globalRegistry.add(cl, args[0]);
        return cl;
      },
      isOptional() {
        return this.safeParse(undefined).success;
      },
      isNullable() {
        return this.safeParse(null).success;
      },
      apply(fn, ...args) {
        return args.length === 0 ? fn(this) : fn(this, ...args);
      },
      get "~standard"() {
        return exports_util.hide(this, "~standard", {
          ...standardProps(this),
          jsonSchema: {
            input: createStandardJSONSchemaMethod(this, "input"),
            output: createStandardJSONSchemaMethod(this, "output")
          }
        });
      },
      set "~standard"(value) {
        exports_util.own(this, "~standard", value);
      },
      parse: function _parse2(data, params) {
        return parse3(this, data, params, { callee: _parse2 });
      },
      parseAsync: async function _parseAsync2(data, params) {
        return await parseAsync2(this, data, params, { callee: _parseAsync2 });
      },
      safeParse(data, params) {
        return safeParse2(this, data, params);
      },
      async safeParseAsync(data, params) {
        return safeParseAsync2(this, data, params);
      },
      get spa() {
        return this?.safeParseAsync;
      },
      set spa(value) {
        exports_util.own(this, "spa", value);
      },
      validate(data, params) {
        return validate(this, data, params);
      },
      validateAsync(data, params) {
        return validateAsync(this, data, params);
      },
      encode: function _encode2(data, params) {
        return encode2(this, data, params, { callee: _encode2 });
      },
      decode: function _decode2(data, params) {
        return decode2(this, data, params, { callee: _decode2 });
      },
      encodeAsync: async function _encodeAsync2(data, params) {
        return await encodeAsync2(this, data, params, { callee: _encodeAsync2 });
      },
      decodeAsync: async function _decodeAsync2(data, params) {
        return await decodeAsync2(this, data, params, { callee: _decodeAsync2 });
      },
      safeEncode(data, params) {
        return safeEncode2(this, data, params);
      },
      safeDecode(data, params) {
        return safeDecode2(this, data, params);
      },
      async safeEncodeAsync(data, params) {
        return safeEncodeAsync2(this, data, params);
      },
      async safeDecodeAsync(data, params) {
        return safeDecodeAsync2(this, data, params);
      },
      toJSONSchema(params) {
        return createToJSONSchemaMethod(this, {})(params);
      },
      get description() {
        return globalRegistry.get(this)?.description;
      },
      get _def() {
        return this._zod.def;
      }
    });
    _ZodString = /* @__PURE__ */ $constructor("_ZodString", (inst, def) => {
      $ZodString.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => stringProcessor(inst, ctx, json, params);
    }, /* @__PURE__ */ exports_util.derived({
      format: (inst) => aggregateChecks(inst).format ?? null,
      minLength: (inst) => aggregateChecks(inst).minimum ?? null,
      maxLength: (inst) => aggregateChecks(inst).maximum ?? null
    }, {
      regex(...args) {
        return this.check(_regex(...args));
      },
      includes(...args) {
        return this.check(_includes(...args));
      },
      startsWith(...args) {
        return this.check(_startsWith(...args));
      },
      endsWith(...args) {
        return this.check(_endsWith(...args));
      },
      min(...args) {
        return this.check(_minLength(...args));
      },
      max(...args) {
        return this.check(_maxLength(...args));
      },
      length(...args) {
        return this.check(_length(...args));
      },
      nonempty(...args) {
        return this.check(_minLength(1, ...args));
      },
      lowercase(params) {
        return this.check(_lowercase(params));
      },
      uppercase(params) {
        return this.check(_uppercase(params));
      },
      trim() {
        return this.check(_trim());
      },
      normalize(...args) {
        return this.check(_normalize(...args));
      },
      toLowerCase() {
        return this.check(_toLowerCase());
      },
      toUpperCase() {
        return this.check(_toUpperCase());
      },
      slugify() {
        return this.check(_slugify());
      }
    }));
    ZodString = /* @__PURE__ */ $constructor("ZodString", (inst, def) => {
      $ZodString.init(inst, def);
      _ZodString.init(inst, def);
    }, {
      email(params) {
        return this.check(_email(ZodEmail, params));
      },
      url(params) {
        return this.check(_url(ZodURL, params));
      },
      jwt(params) {
        return this.check(_jwt(ZodJWT, params));
      },
      emoji(params) {
        return this.check(_emoji2(ZodEmoji, params));
      },
      guid(params) {
        return this.check(_guid(ZodGUID, params));
      },
      uuid(params) {
        return this.check(_uuid(ZodUUID, params));
      },
      uuidv4(params) {
        return this.check(_uuidv4(ZodUUID, params));
      },
      uuidv6(params) {
        return this.check(_uuidv6(ZodUUID, params));
      },
      uuidv7(params) {
        return this.check(_uuidv7(ZodUUID, params));
      },
      nanoid(params) {
        return this.check(_nanoid(ZodNanoID, params));
      },
      cuid(params) {
        return this.check(_cuid(ZodCUID, params));
      },
      cuid2(params) {
        return this.check(_cuid2(ZodCUID2, params));
      },
      ulid(params) {
        return this.check(_ulid(ZodULID, params));
      },
      base64(params) {
        return this.check(_base64(ZodBase64, params));
      },
      base64url(params) {
        return this.check(_base64url(ZodBase64URL, params));
      },
      xid(params) {
        return this.check(_xid(ZodXID, params));
      },
      ksuid(params) {
        return this.check(_ksuid(ZodKSUID, params));
      },
      ipv4(params) {
        return this.check(_ipv4(ZodIPv4, params));
      },
      ipv6(params) {
        return this.check(_ipv6(ZodIPv6, params));
      },
      cidrv4(params) {
        return this.check(_cidrv4(ZodCIDRv4, params));
      },
      cidrv6(params) {
        return this.check(_cidrv6(ZodCIDRv6, params));
      },
      e164(params) {
        return this.check(_e164(ZodE164, params));
      },
      datetime(params) {
        return this.check(_isoDateTime(ZodISODateTime, params));
      },
      date(params) {
        return this.check(_isoDate(ZodISODate, params));
      },
      time(params) {
        return this.check(_isoTime(ZodISOTime, params));
      },
      duration(params) {
        return this.check(_isoDuration(ZodISODuration, params));
      }
    });
    ZodStringFormat = /* @__PURE__ */ $constructor("ZodStringFormat", (inst, def) => {
      $ZodStringFormat.init(inst, def);
      _ZodString.init(inst, def);
    });
    ZodISODateTime = /* @__PURE__ */ $constructor("ZodISODateTime", (inst, def) => {
      $ZodISODateTime.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodISODate = /* @__PURE__ */ $constructor("ZodISODate", (inst, def) => {
      $ZodISODate.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodISOTime = /* @__PURE__ */ $constructor("ZodISOTime", (inst, def) => {
      $ZodISOTime.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodISODuration = /* @__PURE__ */ $constructor("ZodISODuration", (inst, def) => {
      $ZodISODuration.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodEmail = /* @__PURE__ */ $constructor("ZodEmail", (inst, def) => {
      $ZodEmail.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodGUID = /* @__PURE__ */ $constructor("ZodGUID", (inst, def) => {
      $ZodGUID.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodUUID = /* @__PURE__ */ $constructor("ZodUUID", (inst, def) => {
      $ZodUUID.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodURL = /* @__PURE__ */ $constructor("ZodURL", (inst, def) => {
      $ZodURL.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodEmoji = /* @__PURE__ */ $constructor("ZodEmoji", (inst, def) => {
      $ZodEmoji.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodNanoID = /* @__PURE__ */ $constructor("ZodNanoID", (inst, def) => {
      $ZodNanoID.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodCUID = /* @__PURE__ */ $constructor("ZodCUID", (inst, def) => {
      $ZodCUID.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodCUID2 = /* @__PURE__ */ $constructor("ZodCUID2", (inst, def) => {
      $ZodCUID2.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodULID = /* @__PURE__ */ $constructor("ZodULID", (inst, def) => {
      $ZodULID.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodXID = /* @__PURE__ */ $constructor("ZodXID", (inst, def) => {
      $ZodXID.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodKSUID = /* @__PURE__ */ $constructor("ZodKSUID", (inst, def) => {
      $ZodKSUID.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodIPv4 = /* @__PURE__ */ $constructor("ZodIPv4", (inst, def) => {
      $ZodIPv4.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodMAC = /* @__PURE__ */ $constructor("ZodMAC", (inst, def) => {
      $ZodMAC.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodIPv6 = /* @__PURE__ */ $constructor("ZodIPv6", (inst, def) => {
      $ZodIPv6.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodCIDRv4 = /* @__PURE__ */ $constructor("ZodCIDRv4", (inst, def) => {
      $ZodCIDRv4.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodCIDRv6 = /* @__PURE__ */ $constructor("ZodCIDRv6", (inst, def) => {
      $ZodCIDRv6.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodBase64 = /* @__PURE__ */ $constructor("ZodBase64", (inst, def) => {
      $ZodBase64.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodBase64URL = /* @__PURE__ */ $constructor("ZodBase64URL", (inst, def) => {
      $ZodBase64URL.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodE164 = /* @__PURE__ */ $constructor("ZodE164", (inst, def) => {
      $ZodE164.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodCreditCard = /* @__PURE__ */ $constructor("ZodCreditCard", (inst, def) => {
      $ZodCreditCard.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodIBAN = /* @__PURE__ */ $constructor("ZodIBAN", (inst, def) => {
      $ZodIBAN.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodJWT = /* @__PURE__ */ $constructor("ZodJWT", (inst, def) => {
      $ZodJWT.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodCustomStringFormat = /* @__PURE__ */ $constructor("ZodCustomStringFormat", (inst, def) => {
      $ZodCustomStringFormat.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodNumber = /* @__PURE__ */ $constructor("ZodNumber", (inst, def) => {
      $ZodNumber.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => numberProcessor(inst, ctx, json, params);
      inst.isFinite = true;
    }, /* @__PURE__ */ exports_util.derived({
      minValue: (inst) => {
        const { minimum, exclusiveMinimum } = aggregateChecks(inst);
        return Math.max(minimum ?? Number.NEGATIVE_INFINITY, exclusiveMinimum ?? Number.NEGATIVE_INFINITY);
      },
      maxValue: (inst) => {
        const { maximum, exclusiveMaximum } = aggregateChecks(inst);
        return Math.min(maximum ?? Number.POSITIVE_INFINITY, exclusiveMaximum ?? Number.POSITIVE_INFINITY);
      },
      isInt: (inst) => {
        const { isInt, multipleOf } = aggregateChecks(inst);
        return !!isInt || !!multipleOf?.some(Number.isSafeInteger);
      },
      format: (inst) => aggregateChecks(inst).format ?? null
    }, {
      gt(value, params) {
        return this.check(_gt(value, params));
      },
      gte(value, params) {
        return this.check(_gte(value, params));
      },
      min(value, params) {
        return this.check(_gte(value, params));
      },
      lt(value, params) {
        return this.check(_lt(value, params));
      },
      lte(value, params) {
        return this.check(_lte(value, params));
      },
      max(value, params) {
        return this.check(_lte(value, params));
      },
      int(params) {
        return this.check(int(params));
      },
      safe(params) {
        return this.check(int(params));
      },
      positive(params) {
        return this.check(_gt(0, params));
      },
      nonnegative(params) {
        return this.check(_gte(0, params));
      },
      negative(params) {
        return this.check(_lt(0, params));
      },
      nonpositive(params) {
        return this.check(_lte(0, params));
      },
      multipleOf(value, params) {
        return this.check(_multipleOf(value, params));
      },
      step(value, params) {
        return this.check(_multipleOf(value, params));
      },
      finite() {
        return this;
      }
    }));
    ZodNumberFormat = /* @__PURE__ */ $constructor("ZodNumberFormat", (inst, def) => {
      $ZodNumberFormat.init(inst, def);
      ZodNumber.init(inst, def);
    });
    ZodBoolean = /* @__PURE__ */ $constructor("ZodBoolean", (inst, def) => {
      $ZodBoolean.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => booleanProcessor(inst, ctx, json, params);
    });
    ZodBigInt = /* @__PURE__ */ $constructor("ZodBigInt", (inst, def) => {
      $ZodBigInt.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => bigintProcessor(inst, ctx, json, params);
    }, /* @__PURE__ */ exports_util.derived({
      minValue: (inst) => aggregateChecks(inst).minimum ?? null,
      maxValue: (inst) => aggregateChecks(inst).maximum ?? null,
      format: (inst) => aggregateChecks(inst).format ?? null
    }, {
      gte(value, params) {
        return this.check(_gte(value, params));
      },
      min(value, params) {
        return this.check(_gte(value, params));
      },
      gt(value, params) {
        return this.check(_gt(value, params));
      },
      lt(value, params) {
        return this.check(_lt(value, params));
      },
      lte(value, params) {
        return this.check(_lte(value, params));
      },
      max(value, params) {
        return this.check(_lte(value, params));
      },
      positive(params) {
        return this.check(_gt(BigInt(0), params));
      },
      negative(params) {
        return this.check(_lt(BigInt(0), params));
      },
      nonpositive(params) {
        return this.check(_lte(BigInt(0), params));
      },
      nonnegative(params) {
        return this.check(_gte(BigInt(0), params));
      },
      multipleOf(value, params) {
        return this.check(_multipleOf(value, params));
      }
    }));
    ZodBigIntFormat = /* @__PURE__ */ $constructor("ZodBigIntFormat", (inst, def) => {
      $ZodBigIntFormat.init(inst, def);
      ZodBigInt.init(inst, def);
    });
    ZodSymbol = /* @__PURE__ */ $constructor("ZodSymbol", (inst, def) => {
      $ZodSymbol.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => symbolProcessor(inst, ctx, json, params);
    });
    ZodUndefined = /* @__PURE__ */ $constructor("ZodUndefined", (inst, def) => {
      $ZodUndefined.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => undefinedProcessor(inst, ctx, json, params);
    });
    ZodNull = /* @__PURE__ */ $constructor("ZodNull", (inst, def) => {
      $ZodNull.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => nullProcessor(inst, ctx, json, params);
    });
    ZodAny = /* @__PURE__ */ $constructor("ZodAny", (inst, def) => {
      $ZodAny.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => anyProcessor(inst, ctx, json, params);
    });
    ZodUnknown = /* @__PURE__ */ $constructor("ZodUnknown", (inst, def) => {
      $ZodUnknown.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => unknownProcessor(inst, ctx, json, params);
    });
    ZodNever = /* @__PURE__ */ $constructor("ZodNever", (inst, def) => {
      $ZodNever.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => neverProcessor(inst, ctx, json, params);
    });
    ZodVoid = /* @__PURE__ */ $constructor("ZodVoid", (inst, def) => {
      $ZodVoid.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => voidProcessor(inst, ctx, json, params);
    });
    ZodDate = /* @__PURE__ */ $constructor("ZodDate", (inst, def) => {
      $ZodDate.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => dateProcessor(inst, ctx, json, params);
      inst.min = (value, params) => inst.check(_gte(value, params));
      inst.max = (value, params) => inst.check(_lte(value, params));
    }, /* @__PURE__ */ exports_util.derived({
      minDate: (inst) => {
        const { minimum } = aggregateChecks(inst);
        return minimum ? new Date(minimum) : null;
      },
      maxDate: (inst) => {
        const { maximum } = aggregateChecks(inst);
        return maximum ? new Date(maximum) : null;
      }
    }, {}));
    ZodArray = /* @__PURE__ */ $constructor("ZodArray", (inst, def) => {
      _ensureDefaultMemoizer();
      $ZodArray.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => arrayProcessor(inst, ctx, json, params);
      inst.element = def.element;
    }, {
      min(n, params) {
        return this.check(_minLength(n, params));
      },
      nonempty(params) {
        return this.check(_minLength(1, params));
      },
      max(n, params) {
        return this.check(_maxLength(n, params));
      },
      length(n, params) {
        return this.check(_length(n, params));
      },
      unwrap() {
        return this.element;
      }
    });
    ZodObject = /* @__PURE__ */ $constructor("ZodObject", (inst, def) => {
      _ensureDefaultMemoizer();
      $ZodObjectJIT.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => objectProcessor(inst, ctx, json, params);
      exports_util.installLazyProp(inst, "shape", (self) => self._zod.def.shape, false);
    }, {
      keyof() {
        return _enum2(Object.keys(this._zod.def.shape));
      },
      catchall(catchall) {
        return this.clone(exports_util.mergeDefs(this._zod.def, { catchall }));
      },
      passthrough() {
        return this.clone(exports_util.mergeDefs(this._zod.def, { catchall: unknown() }));
      },
      loose() {
        return this.clone(exports_util.mergeDefs(this._zod.def, { catchall: unknown() }));
      },
      strict() {
        return this.clone(exports_util.mergeDefs(this._zod.def, { catchall: never() }));
      },
      strip() {
        return this.clone(exports_util.mergeDefs(this._zod.def, { catchall: undefined }));
      },
      extend(incoming) {
        return exports_util.extend(this, incoming);
      },
      safeExtend(incoming) {
        return exports_util.safeExtend(this, incoming);
      },
      merge(other) {
        return exports_util.merge(this, other);
      },
      pick(mask) {
        return exports_util.pick(this, mask);
      },
      omit(mask) {
        return exports_util.omit(this, mask);
      },
      partial(...args) {
        return exports_util.partial(ZodOptional, this, args[0]);
      },
      exactPartial(...args) {
        return exports_util.partial(ZodExactOptional, this, args[0], "exactPartial");
      },
      required(...args) {
        return exports_util.required(ZodNonOptional, this, args[0]);
      }
    });
    ZodUnion = /* @__PURE__ */ $constructor("ZodUnion", (inst, def) => {
      $ZodUnion.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => unionProcessor(inst, ctx, json, params);
      inst.options = def.options;
    });
    ZodXor = /* @__PURE__ */ $constructor("ZodXor", (inst, def) => {
      ZodUnion.init(inst, def);
      $ZodXor.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => unionProcessor(inst, ctx, json, params);
      inst.options = def.options;
    });
    ZodDiscriminatedUnion = /* @__PURE__ */ $constructor("ZodDiscriminatedUnion", (inst, def) => {
      ZodUnion.init(inst, def);
      $ZodDiscriminatedUnion.init(inst, def);
    });
    ZodIntersection = /* @__PURE__ */ $constructor("ZodIntersection", (inst, def) => {
      $ZodIntersection.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => intersectionProcessor(inst, ctx, json, params);
    });
    ZodTuple = /* @__PURE__ */ $constructor("ZodTuple", (inst, def) => {
      _ensureDefaultMemoizer();
      $ZodTuple.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => tupleProcessor(inst, ctx, json, params);
    }, {
      rest(rest) {
        return this.clone({
          ...this._zod.def,
          rest
        });
      },
      partial() {
        const def = this._zod.def;
        if (def.checks?.length)
          throw new Error(".partial() cannot be used on tuple schemas containing refinements");
        return this.clone({
          ...def,
          items: def.items.map((item) => new ZodOptional({ type: "optional", innerType: item }))
        });
      }
    });
    ZodRecord = /* @__PURE__ */ $constructor("ZodRecord", (inst, def) => {
      _ensureDefaultMemoizer();
      $ZodRecord.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => recordProcessor(inst, ctx, json, params);
      inst.keyType = def.keyType;
      inst.valueType = def.valueType;
    });
    ZodMap = /* @__PURE__ */ $constructor("ZodMap", (inst, def) => {
      _ensureDefaultMemoizer();
      $ZodMap.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => mapProcessor(inst, ctx, json, params);
      inst.keyType = def.keyType;
      inst.valueType = def.valueType;
      inst.min = (...args) => inst.check(_minSize(...args));
      inst.nonempty = (params) => inst.check(_minSize(1, params));
      inst.max = (...args) => inst.check(_maxSize(...args));
      inst.size = (...args) => inst.check(_size(...args));
    });
    ZodSet = /* @__PURE__ */ $constructor("ZodSet", (inst, def) => {
      _ensureDefaultMemoizer();
      $ZodSet.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => setProcessor(inst, ctx, json, params);
      inst.min = (...args) => inst.check(_minSize(...args));
      inst.nonempty = (params) => inst.check(_minSize(1, params));
      inst.max = (...args) => inst.check(_maxSize(...args));
      inst.size = (...args) => inst.check(_size(...args));
    });
    ZodEnum = /* @__PURE__ */ $constructor("ZodEnum", (inst, def) => {
      $ZodEnum.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => enumProcessor(inst, ctx, json, params);
      inst.enum = def.entries;
      inst.options = [...inst._zod.values];
      const keys = new Set(Object.keys(def.entries));
      inst.extract = (values, params) => {
        const newEntries = {};
        for (const value of values) {
          if (keys.has(value)) {
            newEntries[value] = def.entries[value];
          } else
            throw new Error(`Key ${value} not found in enum`);
        }
        return new ZodEnum({
          ...def,
          checks: [],
          ...exports_util.normalizeParams(params),
          entries: newEntries
        });
      };
      inst.exclude = (values, params) => {
        const newEntries = { ...def.entries };
        for (const value of values) {
          if (keys.has(value)) {
            delete newEntries[value];
          } else
            throw new Error(`Key ${value} not found in enum`);
        }
        return new ZodEnum({
          ...def,
          checks: [],
          ...exports_util.normalizeParams(params),
          entries: newEntries
        });
      };
    });
    ZodLiteral = /* @__PURE__ */ $constructor("ZodLiteral", (inst, def) => {
      $ZodLiteral.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => literalProcessor(inst, ctx, json, params);
      inst.values = new Set(def.values);
      Object.defineProperty(inst, "value", {
        get() {
          if (def.values.length > 1) {
            throw new Error("This schema contains multiple valid literal values. Use `.values` instead.");
          }
          return def.values[0];
        }
      });
    });
    ZodFile = /* @__PURE__ */ $constructor("ZodFile", (inst, def) => {
      $ZodFile.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => fileProcessor(inst, ctx, json, params);
      inst.min = (size, params) => inst.check(_minSize(size, params));
      inst.max = (size, params) => inst.check(_maxSize(size, params));
      inst.mime = (types, params) => inst.check(_mime(Array.isArray(types) ? types : [types], params));
    });
    ZodTransform = /* @__PURE__ */ $constructor("ZodTransform", (inst, def) => {
      _ensureDefaultMemoizer();
      $ZodTransform.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => transformProcessor(inst, ctx, json, params);
      inst._zod.parse = (payload, _ctx) => {
        if (_ctx.direction === "backward") {
          throw new $ZodEncodeError(inst.constructor.name);
        }
        payload.addIssue = (issue2) => {
          if (typeof issue2 === "string") {
            payload.issues.push(exports_util.issue(issue2, payload.value, def));
          } else {
            const _issue = issue2;
            if (_issue.fatal)
              _issue.continue = false;
            _issue.code ?? (_issue.code = "custom");
            if (!("input" in _issue))
              _issue.input = payload.value;
            _issue.inst ?? (_issue.inst = inst);
            payload.issues.push(exports_util.issue(_issue));
          }
        };
        const output = def.transform(payload.value, payload);
        if (output instanceof Promise) {
          return output.then((output2) => {
            payload.value = output2;
            return payload;
          });
        }
        payload.value = output;
        return payload;
      };
    });
    ZodOptional = /* @__PURE__ */ $constructor("ZodOptional", (inst, def) => {
      $ZodOptional.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => optionalProcessor(inst, ctx, json, params);
      inst.unwrap = () => inst._zod.def.innerType;
    });
    ZodExactOptional = /* @__PURE__ */ $constructor("ZodExactOptional", (inst, def) => {
      $ZodExactOptional.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => optionalProcessor(inst, ctx, json, params);
      inst.unwrap = () => inst._zod.def.innerType;
    });
    ZodNullable = /* @__PURE__ */ $constructor("ZodNullable", (inst, def) => {
      $ZodNullable.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => nullableProcessor(inst, ctx, json, params);
      inst.unwrap = () => inst._zod.def.innerType;
    });
    ZodDefault = /* @__PURE__ */ $constructor("ZodDefault", (inst, def) => {
      $ZodDefault.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => defaultProcessor(inst, ctx, json, params);
      inst.unwrap = () => inst._zod.def.innerType;
      inst.removeDefault = inst.unwrap;
    });
    ZodPrefault = /* @__PURE__ */ $constructor("ZodPrefault", (inst, def) => {
      $ZodPrefault.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => prefaultProcessor(inst, ctx, json, params);
      inst.unwrap = () => inst._zod.def.innerType;
    });
    ZodNonOptional = /* @__PURE__ */ $constructor("ZodNonOptional", (inst, def) => {
      $ZodNonOptional.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => nonoptionalProcessor(inst, ctx, json, params);
      inst.unwrap = () => inst._zod.def.innerType;
    });
    ZodSuccess = /* @__PURE__ */ $constructor("ZodSuccess", (inst, def) => {
      $ZodSuccess.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => successProcessor(inst, ctx, json, params);
      inst.unwrap = () => inst._zod.def.innerType;
    });
    ZodCatch = /* @__PURE__ */ $constructor("ZodCatch", (inst, def) => {
      $ZodCatch.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => catchProcessor(inst, ctx, json, params);
      inst.unwrap = () => inst._zod.def.innerType;
      inst.removeCatch = inst.unwrap;
    });
    ZodNaN = /* @__PURE__ */ $constructor("ZodNaN", (inst, def) => {
      $ZodNaN.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => nanProcessor(inst, ctx, json, params);
    });
    ZodPipe = /* @__PURE__ */ $constructor("ZodPipe", (inst, def) => {
      $ZodPipe.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => pipeProcessor(inst, ctx, json, params);
      inst.in = def.in;
      inst.out = def.out;
    });
    ZodCodec = /* @__PURE__ */ $constructor("ZodCodec", (inst, def) => {
      ZodPipe.init(inst, def);
      $ZodCodec.init(inst, def);
    });
    ZodPreprocess = /* @__PURE__ */ $constructor("ZodPreprocess", (inst, def) => {
      ZodPipe.init(inst, def);
      $ZodPreprocess.init(inst, def);
    });
    ZodReadonly = /* @__PURE__ */ $constructor("ZodReadonly", (inst, def) => {
      $ZodReadonly.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => readonlyProcessor(inst, ctx, json, params);
      inst.unwrap = () => inst._zod.def.innerType;
    });
    ZodTemplateLiteral = /* @__PURE__ */ $constructor("ZodTemplateLiteral", (inst, def) => {
      $ZodTemplateLiteral.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => templateLiteralProcessor(inst, ctx, json, params);
    });
    ZodLazy = /* @__PURE__ */ $constructor("ZodLazy", (inst, def) => {
      $ZodLazy.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => lazyProcessor(inst, ctx, json, params);
      inst.unwrap = () => inst._zod.def.getter();
    });
    ZodPromise = /* @__PURE__ */ $constructor("ZodPromise", (inst, def) => {
      $ZodPromise.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => promiseProcessor(inst, ctx, json, params);
      inst.unwrap = () => inst._zod.def.innerType;
    });
    ZodFunction = /* @__PURE__ */ $constructor("ZodFunction", (inst, def) => {
      $ZodFunction.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => functionProcessor(inst, ctx, json, params);
    });
    ZodCustom = /* @__PURE__ */ $constructor("ZodCustom", (inst, def) => {
      $ZodCustom.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => customProcessor(inst, ctx, json, params);
    });
    describe2 = describe;
    meta2 = meta;
    ZodInstanceOf = /* @__PURE__ */ $constructor("ZodInstanceOf", (inst, def) => {
      ZodCustom.init(inst, def);
    }, {
      properties(shape, params) {
        return this.check(_properties(shape, params));
      }
    });
  });

  // node_modules/zod/v4/classic/compat.js
  function setErrorMap(map2) {
    config({
      customError: map2
    });
  }
  function getErrorMap() {
    return config().customError;
  }
  var ZodIssueCode, ZodFirstPartyTypeKind;
  var init_compat = __esm(() => {
    init_core2();
    ZodIssueCode = {
      invalid_type: "invalid_type",
      too_big: "too_big",
      too_small: "too_small",
      invalid_format: "invalid_format",
      not_multiple_of: "not_multiple_of",
      unrecognized_keys: "unrecognized_keys",
      invalid_union: "invalid_union",
      invalid_key: "invalid_key",
      invalid_element: "invalid_element",
      invalid_value: "invalid_value",
      custom: "custom"
    };
    (function(ZodFirstPartyTypeKind2) {})(ZodFirstPartyTypeKind || (ZodFirstPartyTypeKind = {}));
  });

  // node_modules/zod/v4/classic/iso.js
  var exports_iso = {};
  __export(exports_iso, {
    time: () => time2,
    duration: () => duration2,
    datetime: () => datetime2,
    date: () => date3,
    ZodISOTime: () => ZodISOTime,
    ZodISODuration: () => ZodISODuration,
    ZodISODateTime: () => ZodISODateTime,
    ZodISODate: () => ZodISODate
  });
  function datetime2(params) {
    return _isoDateTime(ZodISODateTime, params);
  }
  function date3(params) {
    return _isoDate(ZodISODate, params);
  }
  function time2(params) {
    return _isoTime(ZodISOTime, params);
  }
  function duration2(params) {
    return _isoDuration(ZodISODuration, params);
  }
  var init_iso = __esm(() => {
    init_core2();
    init_schemas2();
    init_schemas2();
  });

  // node_modules/zod/v4/classic/from-json-schema.js
  function detectVersion(schema, defaultTarget) {
    const $schema = schema.$schema;
    if ($schema === "https://json-schema.org/draft/2020-12/schema") {
      return "draft-2020-12";
    }
    if ($schema === "http://json-schema.org/draft-07/schema#") {
      return "draft-7";
    }
    if ($schema === "http://json-schema.org/draft-04/schema#") {
      return "draft-4";
    }
    return defaultTarget ?? "draft-2020-12";
  }
  function applyMinItems(items, minItems) {
    return items.map((item, index) => index < minItems ? item : item.optional());
  }
  function decodeJSONPointerSegment(segment) {
    return segment.replace(/~1/g, "/").replace(/~0/g, "~");
  }
  function resolveRef(ref, ctx) {
    if (!ref.startsWith("#")) {
      throw new Error("External $ref is not supported, only local refs (#/...) are allowed");
    }
    const path = ref.slice(1).split("/").filter(Boolean);
    if (path.length === 0) {
      return ctx.rootSchema;
    }
    const defsKey = ctx.version === "draft-2020-12" ? "$defs" : "definitions";
    if (path[0] === defsKey) {
      const key = path[1] === undefined ? undefined : decodeJSONPointerSegment(path[1]);
      if (!key || !ctx.defs[key]) {
        throw new Error(`Reference not found: ${ref}`);
      }
      return ctx.defs[key];
    }
    throw new Error(`Reference not found: ${ref}`);
  }
  function checkObjectGuards(objectSchema, guards) {
    const guard = z.transform((value) => value).check((payload) => {
      const value = payload.value;
      if (typeof value !== "object" || value === null || Array.isArray(value))
        return;
      const keys = Object.getOwnPropertyNames(value);
      if (guards.minProperties !== undefined && keys.length < guards.minProperties) {
        payload.issues.push({
          origin: "object",
          code: "too_small",
          minimum: guards.minProperties,
          inclusive: true,
          message: `Too small: expected object to have >=${guards.minProperties} properties`,
          input: value,
          inst: objectSchema,
          continue: true
        });
      }
      if (guards.maxProperties !== undefined && keys.length > guards.maxProperties) {
        payload.issues.push({
          origin: "object",
          code: "too_big",
          maximum: guards.maxProperties,
          inclusive: true,
          message: `Too big: expected object to have <=${guards.maxProperties} properties`,
          input: value,
          inst: objectSchema,
          continue: true
        });
      }
      if (guards.keySchema) {
        for (const key of keys) {
          const result = guards.keySchema.safeParse(key);
          if (result.success)
            continue;
          payload.issues.push({
            code: "invalid_key",
            origin: "record",
            issues: result.error.issues,
            input: key,
            path: [key],
            continue: true
          });
        }
      }
    });
    return guard.pipe(objectSchema);
  }
  function canonicalKey(value, seen) {
    if (value === null)
      return "z";
    const type = typeof value;
    if (type !== "object") {
      if (type === "number" && Number.isNaN(value))
        return null;
      const raw = String(value);
      return `${type[0]}${raw.length}:${raw}`;
    }
    if (seen.has(value))
      return null;
    seen.add(value);
    try {
      if (Array.isArray(value)) {
        const parts2 = [];
        for (const item of value) {
          const key = canonicalKey(item, seen);
          if (key === null)
            return null;
          parts2.push(key);
        }
        return `a${parts2.length}:[${parts2.join(",")}]`;
      }
      const keys = Object.keys(value).sort();
      const parts = [];
      for (const k of keys) {
        const key = canonicalKey(value[k], seen);
        if (key === null)
          return null;
        parts.push(`${k.length}:${k}=${key}`);
      }
      return `o${parts.length}:{${parts.join(",")}}`;
    } finally {
      seen.delete(value);
    }
  }
  function containsRef(value) {
    if (typeof value !== "object" || value === null)
      return false;
    if (Array.isArray(value))
      return value.some(containsRef);
    if (typeof value.$ref === "string")
      return true;
    return Object.entries(value).some(([key, sub]) => {
      if (SCHEMA_KEYWORDS.has(key))
        return containsRef(sub);
      if (!SCHEMA_MAP_KEYWORDS.has(key) || typeof sub !== "object" || sub === null)
        return false;
      return Object.values(sub).some(containsRef);
    });
  }
  function plural(n) {
    return n === 1 ? "element" : "elements";
  }
  function checkArrayGuards(arraySchema, guards) {
    const guard = z.transform((value) => value).check((payload) => {
      const items = payload.value;
      if (!Array.isArray(items))
        return;
      if (guards.uniqueItems === true) {
        const firstSeen = new Map;
        for (let i = 0;i < items.length; i++) {
          const key = canonicalKey(items[i], new Set);
          if (key === null)
            continue;
          const first = firstSeen.get(key);
          if (first === undefined) {
            firstSeen.set(key, i);
            continue;
          }
          payload.issues.push({
            code: "custom",
            message: `Array items must be unique: element at index ${i} duplicates the one at index ${first}`,
            input: items,
            path: [i],
            continue: true
          });
        }
      }
      if (guards.containsSchema) {
        const minContains = guards.minContains ?? 1;
        const ceiling = guards.maxContains !== undefined ? guards.maxContains + 1 : Number.POSITIVE_INFINITY;
        let matches = 0;
        for (const item of items) {
          if (guards.containsSchema.safeParse(item).success && ++matches >= ceiling)
            break;
        }
        if (matches < minContains) {
          payload.issues.push({
            code: "custom",
            message: `Array must contain at least ${minContains} matching ${plural(minContains)}; found ${matches}`,
            input: items,
            continue: true
          });
        }
        if (guards.maxContains !== undefined && matches > guards.maxContains) {
          payload.issues.push({
            code: "custom",
            message: `Array must contain at most ${guards.maxContains} matching ${plural(guards.maxContains)}`,
            input: items,
            continue: true
          });
        }
      }
    });
    return guard.pipe(arraySchema);
  }
  function getTupleRest(restSchema, ctx) {
    if (restSchema === false) {
      return;
    }
    if (restSchema === undefined || restSchema === true) {
      return z.any();
    }
    return convertSchema(restSchema, ctx);
  }
  function convertBaseSchema(schema, ctx) {
    if (schema.not !== undefined) {
      if (typeof schema.not === "object" && Object.keys(schema.not).length === 0) {
        return z.never();
      }
      throw new Error("not is not supported in Zod (except { not: {} } for never)");
    }
    if (schema.unevaluatedItems !== undefined) {
      throw new Error("unevaluatedItems is not supported");
    }
    if (schema.unevaluatedProperties !== undefined) {
      throw new Error("unevaluatedProperties is not supported");
    }
    if (schema.if !== undefined || schema.then !== undefined || schema.else !== undefined) {
      throw new Error("Conditional schemas (if/then/else) are not supported");
    }
    if (schema.dependentSchemas !== undefined || schema.dependentRequired !== undefined) {
      throw new Error("dependentSchemas and dependentRequired are not supported");
    }
    if (schema.$ref) {
      const refPath = schema.$ref;
      if (ctx.refs.has(refPath)) {
        return ctx.refs.get(refPath);
      }
      if (ctx.processing.has(refPath)) {
        return z.lazy(() => {
          if (!ctx.refs.has(refPath)) {
            throw new Error(`Circular reference not resolved: ${refPath}`);
          }
          return ctx.refs.get(refPath);
        });
      }
      ctx.processing.add(refPath);
      const resolved = resolveRef(refPath, ctx);
      const zodSchema2 = convertSchema(resolved, ctx);
      ctx.refs.set(refPath, zodSchema2);
      ctx.processing.delete(refPath);
      return zodSchema2;
    }
    if (schema.enum !== undefined) {
      const enumValues = schema.enum;
      if (ctx.version === "openapi-3.0" && schema.nullable === true && enumValues.length === 1 && enumValues[0] === null) {
        return z.null();
      }
      if (enumValues.length === 0) {
        return z.never();
      }
      if (enumValues.length === 1) {
        return z.literal(enumValues[0]);
      }
      if (enumValues.every((v) => typeof v === "string")) {
        return z.enum(enumValues);
      }
      const literalSchemas = enumValues.map((v) => z.literal(v));
      if (literalSchemas.length < 2) {
        return literalSchemas[0];
      }
      return z.union([literalSchemas[0], literalSchemas[1], ...literalSchemas.slice(2)]);
    }
    if (schema.const !== undefined) {
      return z.literal(schema.const);
    }
    const type = schema.type;
    if (Array.isArray(type)) {
      const typeSchemas = type.map((t) => {
        const typeSchema = { ...schema, type: t };
        return convertBaseSchema(typeSchema, ctx);
      });
      if (typeSchemas.length === 0) {
        return z.never();
      }
      if (typeSchemas.length === 1) {
        return typeSchemas[0];
      }
      return z.union(typeSchemas);
    }
    if (!type) {
      return z.any();
    }
    let zodSchema;
    switch (type) {
      case "string": {
        let stringSchema = z.string();
        if (schema.format) {
          const format = schema.format;
          if (format === "email") {
            stringSchema = stringSchema.check(z.email());
          } else if (format === "uri" || format === "uri-reference") {
            stringSchema = stringSchema.check(z.url());
          } else if (format === "uuid" || format === "guid") {
            stringSchema = stringSchema.check(z.uuid());
          } else if (format === "date-time") {
            stringSchema = stringSchema.check(z.iso.datetime({ offset: true }));
          } else if (format === "date") {
            stringSchema = stringSchema.check(z.iso.date());
          } else if (format === "time") {
            stringSchema = stringSchema.check(z.regex(fullTime));
          } else if (format === "duration") {
            stringSchema = stringSchema.check(z.iso.duration());
          } else if (format === "hostname") {
            stringSchema = stringSchema.check(z.hostname());
          } else if (format === "ipv4") {
            stringSchema = stringSchema.check(z.ipv4());
          } else if (format === "ipv6") {
            stringSchema = stringSchema.check(z.ipv6());
          } else if (format === "mac") {
            stringSchema = stringSchema.check(z.mac());
          } else if (format === "cidr") {
            stringSchema = stringSchema.check(z.cidrv4());
          } else if (format === "cidr-v6") {
            stringSchema = stringSchema.check(z.cidrv6());
          } else if (format === "base64") {
            stringSchema = stringSchema.check(z.base64());
          } else if (format === "base64url") {
            stringSchema = stringSchema.check(z.base64url());
          } else if (format === "e164") {
            stringSchema = stringSchema.check(z.e164());
          } else if (format === "credit_card") {
            stringSchema = stringSchema.check(z.creditCard());
          } else if (format === "iban") {
            stringSchema = stringSchema.check(z.iban());
          } else if (format === "jwt") {
            stringSchema = stringSchema.check(z.jwt());
          } else if (format === "emoji") {
            stringSchema = stringSchema.check(z.emoji());
          } else if (format === "nanoid") {
            stringSchema = stringSchema.check(z.nanoid());
          } else if (format === "cuid") {
            stringSchema = stringSchema.check(z.cuid());
          } else if (format === "cuid2") {
            stringSchema = stringSchema.check(z.cuid2());
          } else if (format === "ulid") {
            stringSchema = stringSchema.check(z.ulid());
          } else if (format === "xid") {
            stringSchema = stringSchema.check(z.xid());
          } else if (format === "ksuid") {
            stringSchema = stringSchema.check(z.ksuid());
          }
        }
        if (typeof schema.minLength === "number") {
          stringSchema = stringSchema.min(schema.minLength);
        }
        if (typeof schema.maxLength === "number") {
          stringSchema = stringSchema.max(schema.maxLength);
        }
        if (schema.pattern) {
          stringSchema = stringSchema.regex(new RegExp(schema.pattern));
        }
        zodSchema = stringSchema;
        break;
      }
      case "number":
      case "integer": {
        let numberSchema = type === "integer" ? z.number().int() : z.number();
        if (typeof schema.minimum === "number" && schema.exclusiveMinimum !== true) {
          numberSchema = numberSchema.min(schema.minimum);
        }
        if (typeof schema.maximum === "number" && schema.exclusiveMaximum !== true) {
          numberSchema = numberSchema.max(schema.maximum);
        }
        if (typeof schema.exclusiveMinimum === "number") {
          numberSchema = numberSchema.gt(schema.exclusiveMinimum);
        } else if (schema.exclusiveMinimum === true && typeof schema.minimum === "number") {
          numberSchema = numberSchema.gt(schema.minimum);
        }
        if (typeof schema.exclusiveMaximum === "number") {
          numberSchema = numberSchema.lt(schema.exclusiveMaximum);
        } else if (schema.exclusiveMaximum === true && typeof schema.maximum === "number") {
          numberSchema = numberSchema.lt(schema.maximum);
        }
        if (typeof schema.multipleOf === "number") {
          numberSchema = numberSchema.multipleOf(schema.multipleOf);
        }
        zodSchema = numberSchema;
        break;
      }
      case "boolean": {
        zodSchema = z.boolean();
        break;
      }
      case "null": {
        zodSchema = z.null();
        break;
      }
      case "object": {
        const shape = {};
        const properties = schema.properties || {};
        const requiredSet = new Set(schema.required || []);
        const additionalSchema = typeof schema.additionalProperties === "object" ? convertSchema(schema.additionalProperties, ctx) : undefined;
        for (const [key, propSchema] of Object.entries(properties)) {
          const propZodSchema = convertSchema(propSchema, ctx);
          assignProp(shape, key, requiredSet.has(key) ? propZodSchema : propZodSchema.optional());
        }
        if (schema.patternProperties) {
          const patternProps = schema.patternProperties;
          const patternKeys = Object.keys(patternProps);
          const looseRecords = [];
          for (const pattern of patternKeys) {
            const patternValue = convertSchema(patternProps[pattern], ctx);
            const keySchema = z.string().regex(new RegExp(pattern));
            looseRecords.push(z.looseRecord(keySchema, patternValue));
          }
          const schemasToIntersect = [];
          if (Object.keys(shape).length > 0) {
            schemasToIntersect.push(z.object(shape).passthrough());
          }
          schemasToIntersect.push(...looseRecords);
          if (schemasToIntersect.length === 0) {
            zodSchema = z.object({}).passthrough();
          } else if (schemasToIntersect.length === 1) {
            zodSchema = schemasToIntersect[0];
          } else {
            let result = z.intersection(schemasToIntersect[0], schemasToIntersect[1]);
            for (let i = 2;i < schemasToIntersect.length; i++) {
              result = z.intersection(result, schemasToIntersect[i]);
            }
            zodSchema = result;
          }
          if (schema.additionalProperties === false) {
            const propertyKeys = Object.keys(shape);
            const patterns = patternKeys.map((p) => new RegExp(p));
            const basePatternSchema = zodSchema;
            zodSchema = zodSchema.check((payload) => {
              if (!isPlainObject(payload.value))
                return;
              const unrecognized = [];
              for (const key of Object.keys(payload.value)) {
                if (propertyKeys.includes(key))
                  continue;
                if (patterns.some((regex) => regex.test(key)))
                  continue;
                unrecognized.push(key);
              }
              if (unrecognized.length) {
                payload.issues.push({
                  code: "unrecognized_keys",
                  keys: unrecognized,
                  input: payload.value,
                  inst: basePatternSchema
                });
              }
            });
          }
        } else {
          const objectSchema = z.object(shape);
          if (schema.additionalProperties === false) {
            zodSchema = objectSchema.strict();
          } else if (additionalSchema) {
            zodSchema = objectSchema.catchall(additionalSchema);
          } else {
            zodSchema = objectSchema.passthrough();
          }
        }
        const hasKeyGuard = schema.propertyNames !== undefined && schema.propertyNames !== true;
        const minProperties = typeof schema.minProperties === "number" ? schema.minProperties : undefined;
        const maxProperties = typeof schema.maxProperties === "number" ? schema.maxProperties : undefined;
        if (hasKeyGuard || minProperties !== undefined || maxProperties !== undefined) {
          let keySchema;
          if (hasKeyGuard) {
            const keyJSONSchema = typeof schema.propertyNames === "object" && schema.propertyNames.type === undefined ? { type: "string", ...schema.propertyNames } : schema.propertyNames;
            keySchema = convertSchema(keyJSONSchema, ctx);
          }
          zodSchema = checkObjectGuards(zodSchema, { keySchema, minProperties, maxProperties });
        }
        break;
      }
      case "array": {
        const prefixItems = schema.prefixItems;
        const items = schema.items;
        if (prefixItems && Array.isArray(prefixItems)) {
          const minItems = typeof schema.minItems === "number" ? schema.minItems : 0;
          const tupleItems = prefixItems.map((item) => convertSchema(item, ctx));
          const positionalItems = applyMinItems(tupleItems, minItems);
          const rest = !Array.isArray(items) ? getTupleRest(items, ctx) : undefined;
          const tupleSchema = z.tuple(positionalItems);
          zodSchema = rest ? tupleSchema.rest(rest) : tupleSchema;
          if (typeof schema.minItems === "number") {
            zodSchema = zodSchema.check(z.minLength(schema.minItems));
          }
          if (typeof schema.maxItems === "number") {
            zodSchema = zodSchema.check(z.maxLength(schema.maxItems));
          }
        } else if (Array.isArray(items)) {
          const minItems = typeof schema.minItems === "number" ? schema.minItems : 0;
          const tupleItems = items.map((item) => convertSchema(item, ctx));
          const positionalItems = applyMinItems(tupleItems, minItems);
          const rest = getTupleRest(schema.additionalItems, ctx);
          const tupleSchema = z.tuple(positionalItems);
          zodSchema = rest ? tupleSchema.rest(rest) : tupleSchema;
          if (typeof schema.minItems === "number") {
            zodSchema = zodSchema.check(z.minLength(schema.minItems));
          }
          if (typeof schema.maxItems === "number") {
            zodSchema = zodSchema.check(z.maxLength(schema.maxItems));
          }
        } else if (items !== undefined) {
          const element = convertSchema(items, ctx);
          let arraySchema = z.array(element);
          if (typeof schema.minItems === "number") {
            arraySchema = arraySchema.min(schema.minItems);
          }
          if (typeof schema.maxItems === "number") {
            arraySchema = arraySchema.max(schema.maxItems);
          }
          zodSchema = arraySchema;
        } else {
          zodSchema = z.array(z.any());
        }
        if (schema.uniqueItems === true || schema.contains !== undefined) {
          zodSchema = checkArrayGuards(zodSchema, {
            uniqueItems: schema.uniqueItems === true,
            containsSchema: schema.contains !== undefined ? convertSchema(schema.contains, ctx) : undefined,
            minContains: typeof schema.minContains === "number" ? schema.minContains : undefined,
            maxContains: typeof schema.maxContains === "number" ? schema.maxContains : undefined
          });
        }
        break;
      }
      default:
        throw new Error(`Unsupported type: ${type}`);
    }
    return zodSchema;
  }
  function convertSchema(schema, ctx) {
    if (typeof schema === "boolean") {
      return schema ? z.any() : z.never();
    }
    let baseSchema = convertBaseSchema(schema, ctx);
    const hasExplicitType = schema.type || schema.enum !== undefined || schema.const !== undefined;
    if (schema.anyOf && Array.isArray(schema.anyOf)) {
      const options = schema.anyOf.map((s) => convertSchema(s, ctx));
      const anyOfUnion = z.union(options);
      baseSchema = hasExplicitType ? z.intersection(baseSchema, anyOfUnion) : anyOfUnion;
    }
    if (schema.oneOf && Array.isArray(schema.oneOf)) {
      const options = schema.oneOf.map((s) => convertSchema(s, ctx));
      const oneOfUnion = z.xor(options);
      baseSchema = hasExplicitType ? z.intersection(baseSchema, oneOfUnion) : oneOfUnion;
    }
    if (schema.allOf && Array.isArray(schema.allOf)) {
      if (schema.allOf.length === 0) {
        baseSchema = hasExplicitType ? baseSchema : z.any();
      } else {
        let result = hasExplicitType ? baseSchema : convertSchema(schema.allOf[0], ctx);
        const startIdx = hasExplicitType ? 0 : 1;
        for (let i = startIdx;i < schema.allOf.length; i++) {
          result = z.intersection(result, convertSchema(schema.allOf[i], ctx));
        }
        baseSchema = result;
      }
    }
    if (schema.nullable === true && ctx.version === "openapi-3.0") {
      baseSchema = z.nullable(baseSchema);
    }
    if (schema.readOnly === true) {
      baseSchema = z.readonly(baseSchema);
    }
    if (schema.default !== undefined) {
      baseSchema = baseSchema.default(schema.default);
    }
    const extraMeta = {};
    const coreMetadataKeys = ["$id", "id", "$comment", "$anchor", "$vocabulary", "$dynamicRef", "$dynamicAnchor"];
    for (const key of coreMetadataKeys) {
      if (key in schema) {
        extraMeta[key] = schema[key];
      }
    }
    const contentMetadataKeys = ["contentEncoding", "contentMediaType", "contentSchema"];
    for (const key of contentMetadataKeys) {
      if (key in schema) {
        extraMeta[key] = schema[key];
      }
    }
    if (schema.type === "object" && schema.$ref === undefined) {
      if (schema.propertyNames !== undefined && !containsRef(schema.propertyNames)) {
        extraMeta.propertyNames = schema.propertyNames;
      }
      for (const key of ["minProperties", "maxProperties"]) {
        if (schema[key] !== undefined)
          extraMeta[key] = schema[key];
      }
    }
    if (schema.type === "array" && schema.$ref === undefined) {
      if (schema.contains !== undefined && !containsRef(schema.contains)) {
        extraMeta.contains = schema.contains;
      }
      for (const key of ["uniqueItems", "minContains", "maxContains"]) {
        if (schema[key] !== undefined)
          extraMeta[key] = schema[key];
      }
    }
    for (const key of Object.keys(schema)) {
      if (!RECOGNIZED_KEYS.has(key)) {
        assignProp(extraMeta, key, schema[key]);
      }
    }
    if (Object.keys(extraMeta).length > 0) {
      ctx.registry.add(baseSchema, extraMeta);
    }
    if (schema.description) {
      baseSchema = baseSchema.describe(schema.description);
    }
    return baseSchema;
  }
  function fromJSONSchema(schema, params) {
    if (typeof schema === "boolean") {
      return schema ? z.any() : z.never();
    }
    let normalized;
    try {
      normalized = JSON.parse(JSON.stringify(schema));
    } catch {
      throw new Error("fromJSONSchema input is not valid JSON (possibly cyclic); use $defs/$ref for recursive schemas");
    }
    const version2 = detectVersion(normalized, params?.defaultTarget);
    const defs = normalized.$defs || normalized.definitions || {};
    const ctx = {
      version: version2,
      defs,
      refs: new Map,
      processing: new Set,
      rootSchema: normalized,
      registry: params?.registry ?? globalRegistry
    };
    return convertSchema(normalized, ctx);
  }
  var z, RECOGNIZED_KEYS, SCHEMA_KEYWORDS, SCHEMA_MAP_KEYWORDS, fullTime;
  var init_from_json_schema = __esm(() => {
    init_registries();
    init_util();
    init_checks2();
    init_iso();
    init_schemas2();
    z = {
      ...exports_schemas2,
      ...exports_checks2,
      iso: exports_iso
    };
    RECOGNIZED_KEYS = /* @__PURE__ */ new Set([
      "$schema",
      "$ref",
      "$defs",
      "definitions",
      "$id",
      "id",
      "$comment",
      "$anchor",
      "$vocabulary",
      "$dynamicRef",
      "$dynamicAnchor",
      "type",
      "enum",
      "const",
      "anyOf",
      "oneOf",
      "allOf",
      "not",
      "properties",
      "required",
      "additionalProperties",
      "patternProperties",
      "propertyNames",
      "minProperties",
      "maxProperties",
      "items",
      "prefixItems",
      "additionalItems",
      "minItems",
      "maxItems",
      "uniqueItems",
      "contains",
      "minContains",
      "maxContains",
      "minLength",
      "maxLength",
      "pattern",
      "format",
      "minimum",
      "maximum",
      "exclusiveMinimum",
      "exclusiveMaximum",
      "multipleOf",
      "description",
      "default",
      "contentEncoding",
      "contentMediaType",
      "contentSchema",
      "unevaluatedItems",
      "unevaluatedProperties",
      "if",
      "then",
      "else",
      "dependentSchemas",
      "dependentRequired",
      "nullable",
      "readOnly"
    ]);
    SCHEMA_KEYWORDS = /* @__PURE__ */ new Set([
      "items",
      "prefixItems",
      "additionalItems",
      "additionalProperties",
      "contains",
      "propertyNames",
      "not",
      "if",
      "then",
      "else",
      "allOf",
      "anyOf",
      "oneOf",
      "unevaluatedItems",
      "unevaluatedProperties",
      "contentSchema"
    ]);
    SCHEMA_MAP_KEYWORDS = /* @__PURE__ */ new Set([
      "properties",
      "patternProperties",
      "dependentSchemas",
      "dependencies",
      "$defs",
      "definitions"
    ]);
    fullTime = /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
  });

  // node_modules/zod/v4/core/visit.js
  function visit(schema, fnOrHandlers) {
    const fn = typeof fnOrHandlers === "function" ? fnOrHandlers : (node2, rewritten) => {
      const h = fnOrHandlers[node2._zod.def.type];
      return h ? h(node2, rewritten) : node2;
    };
    const cache = new Map;
    function run(s) {
      const cached2 = cache.get(s);
      if (cached2 === RESOLVING) {
        return new $ZodLazy({
          type: "lazy",
          getter: () => cache.get(s)
        });
      }
      if (cached2 !== undefined)
        return cached2;
      cache.set(s, RESOLVING);
      const inner = mapInner(s);
      const mapped = fn(inner, inner !== s);
      cache.set(s, mapped);
      return mapped;
    }
    function mapInner(s) {
      const def = s._zod.def;
      const kind = def.type;
      switch (kind) {
        case "object": {
          const oldShape = def.shape;
          const keys = Object.keys(oldShape);
          let changed = false;
          const newShape = {};
          for (const k of keys) {
            const mapped = run(oldShape[k]);
            if (mapped !== oldShape[k])
              changed = true;
            newShape[k] = mapped;
          }
          let newCatchall = def.catchall;
          if (def.catchall) {
            newCatchall = run(def.catchall);
            if (newCatchall !== def.catchall)
              changed = true;
          }
          return changed ? clone(s, { ...def, shape: newShape, catchall: newCatchall }) : s;
        }
        case "array": {
          const mapped = run(def.element);
          return mapped === def.element ? s : clone(s, { ...def, element: mapped });
        }
        case "tuple": {
          const oldItems = def.items;
          let changed = false;
          const newItems = [];
          for (const item of oldItems) {
            const mapped = run(item);
            if (mapped !== item)
              changed = true;
            newItems.push(mapped);
          }
          let newRest = def.rest;
          if (def.rest) {
            newRest = run(def.rest);
            if (newRest !== def.rest)
              changed = true;
          }
          return changed ? clone(s, { ...def, items: newItems, rest: newRest }) : s;
        }
        case "record":
        case "map": {
          const newKey = run(def.keyType);
          const newVal = run(def.valueType);
          return newKey === def.keyType && newVal === def.valueType ? s : clone(s, { ...def, keyType: newKey, valueType: newVal });
        }
        case "set": {
          const newVal = run(def.valueType);
          return newVal === def.valueType ? s : clone(s, { ...def, valueType: newVal });
        }
        case "union": {
          const oldOptions = def.options;
          let changed = false;
          const newOptions = [];
          for (const opt of oldOptions) {
            const mapped = run(opt);
            if (mapped !== opt)
              changed = true;
            newOptions.push(mapped);
          }
          return changed ? clone(s, { ...def, options: newOptions }) : s;
        }
        case "intersection": {
          const newLeft = run(def.left);
          const newRight = run(def.right);
          return newLeft === def.left && newRight === def.right ? s : clone(s, { ...def, left: newLeft, right: newRight });
        }
        case "optional":
        case "nullable":
        case "default":
        case "prefault":
        case "catch":
        case "readonly":
        case "nonoptional":
        case "promise":
        case "success": {
          const newInner = run(def.innerType);
          return newInner === def.innerType ? s : clone(s, { ...def, innerType: newInner });
        }
        case "pipe": {
          const newIn = run(def.in);
          const newOut = run(def.out);
          return newIn === def.in && newOut === def.out ? s : clone(s, { ...def, in: newIn, out: newOut });
        }
        case "function": {
          const newInput = run(def.input);
          const newOutput = run(def.output);
          return newInput === def.input && newOutput === def.output ? s : clone(s, { ...def, input: newInput, output: newOutput });
        }
        case "lazy": {
          const original = def.getter;
          const { _cachedInner, ...rest } = def;
          return clone(s, { ...rest, getter: () => run(original()) });
        }
        case "template_literal":
        case "string":
        case "number":
        case "int":
        case "boolean":
        case "bigint":
        case "symbol":
        case "undefined":
        case "null":
        case "void":
        case "never":
        case "any":
        case "unknown":
        case "date":
        case "nan":
        case "enum":
        case "literal":
        case "file":
        case "transform":
        case "custom":
          return s;
        default: {
          return s;
        }
      }
    }
    return run(schema);
  }
  var RESOLVING;
  var init_visit = __esm(() => {
    init_schemas();
    init_util();
    RESOLVING = Symbol("z.visit/resolving");
  });

  // node_modules/zod/v4/classic/deep-partial.js
  function deepPartial(schema) {
    return visit(schema, {
      object: (s) => s.partial(),
      union: (s) => {
        const def = s._zod.def;
        return def.discriminator === undefined ? s : union(def.options);
      }
    });
  }
  var init_deep_partial = __esm(() => {
    init_visit();
    init_schemas2();
  });

  // node_modules/zod/v4/classic/in-out.js
  function withChecks(side, checks2) {
    if (!checks2?.length)
      return side;
    const def = side._zod.def;
    return clone(side, mergeDefs(def, { checks: [...def.checks ?? [], ...checks2] }), { parent: true });
  }
  function outSide(def) {
    return withChecks(def.out, def.checks);
  }
  function inSide(def) {
    return def.in._zod.traits.has("$ZodTransform") ? outSide(def) : def.in;
  }
  function input(schema) {
    return visit(schema, {
      pipe: (s) => inSide(s._zod.def),
      default: (s, rewritten) => rewritten ? optional(s._zod.def.innerType) : s,
      catch: (s, rewritten) => rewritten ? s._zod.def.innerType : s
    });
  }
  function output(schema) {
    return visit(schema, {
      pipe: (s) => outSide(s._zod.def),
      prefault: (s, rewritten) => rewritten ? s._zod.def.innerType : s
    });
  }
  var init_in_out = __esm(() => {
    init_util();
    init_visit();
    init_schemas2();
  });

  // node_modules/zod/v4/classic/coerce.js
  var exports_coerce = {};
  __export(exports_coerce, {
    string: () => string3,
    number: () => number3,
    date: () => date4,
    boolean: () => boolean3,
    bigint: () => bigint3
  });
  function string3(params) {
    return _coercedString(ZodString, params);
  }
  function number3(params) {
    return _coercedNumber(ZodNumber, params);
  }
  function boolean3(params) {
    return _coercedBoolean(ZodBoolean, params);
  }
  function bigint3(params) {
    return _coercedBigint(ZodBigInt, params);
  }
  function date4(params) {
    return _coercedDate(ZodDate, params);
  }
  var init_coerce = __esm(() => {
    init_core2();
    init_schemas2();
  });

  // node_modules/zod/v4/classic/external.js
  var exports_external = {};
  __export(exports_external, {
    xor: () => xor,
    xid: () => xid2,
    withParser: () => withParser,
    void: () => _void2,
    validateAsync: () => validateAsync,
    validate: () => validate,
    uuidv7: () => uuidv7,
    uuidv6: () => uuidv6,
    uuidv4: () => uuidv4,
    uuid: () => uuid2,
    util: () => exports_util,
    url: () => url,
    uppercase: () => _uppercase,
    unknown: () => unknown,
    union: () => union,
    undefined: () => _undefined3,
    ulid: () => ulid2,
    uint64: () => uint64,
    uint32: () => uint32,
    tuple: () => tuple,
    trim: () => _trim,
    treeifyError: () => treeifyError,
    transform: () => transform,
    toZod: () => toZod,
    toUpperCase: () => _toUpperCase,
    toLowerCase: () => _toLowerCase,
    toJSONSchema: () => toJSONSchema,
    templateLiteral: () => templateLiteral,
    symbol: () => symbol,
    superRefine: () => superRefine,
    success: () => success,
    stringbool: () => stringbool,
    stringFormat: () => stringFormat,
    string: () => string2,
    strictObject: () => strictObject,
    startsWith: () => _startsWith,
    slugify: () => _slugify,
    size: () => _size,
    setErrorMap: () => setErrorMap,
    set: () => set,
    safeParseAsync: () => safeParseAsync2,
    safeParse: () => safeParse2,
    safeEncodeAsync: () => safeEncodeAsync2,
    safeEncode: () => safeEncode2,
    safeDecodeAsync: () => safeDecodeAsync2,
    safeDecode: () => safeDecode2,
    registry: () => registry,
    regexes: () => exports_regexes,
    regex: () => _regex,
    refine: () => refine,
    record: () => record,
    readonly: () => readonly,
    property: () => _property,
    properties: () => _properties,
    promise: () => promise,
    prettifyError: () => prettifyError,
    preprocess: () => preprocess,
    prefault: () => prefault,
    positive: () => _positive,
    pipe: () => pipe,
    partialRecord: () => partialRecord,
    parseAsync: () => parseAsync2,
    parse: () => parse3,
    overwrite: () => _overwrite,
    output: () => output,
    optional: () => optional,
    object: () => object,
    number: () => number2,
    nullish: () => nullish2,
    nullable: () => nullable,
    null: () => _null3,
    normalize: () => _normalize,
    nonpositive: () => _nonpositive,
    nonoptional: () => nonoptional,
    nonnegative: () => _nonnegative,
    never: () => never,
    negative: () => _negative,
    nativeEnum: () => nativeEnum,
    nanoid: () => nanoid2,
    nan: () => nan,
    multipleOf: () => _multipleOf,
    minSize: () => _minSize,
    minLength: () => _minLength,
    mime: () => _mime,
    meta: () => meta2,
    memoizer: () => memoizer,
    maxSize: () => _maxSize,
    maxLength: () => _maxLength,
    map: () => map,
    mac: () => mac2,
    lte: () => _lte,
    lt: () => _lt,
    lowercase: () => _lowercase,
    looseRecord: () => looseRecord,
    looseObject: () => looseObject,
    locales: () => exports_locales,
    literal: () => literal,
    length: () => _length,
    lazy: () => lazy,
    ksuid: () => ksuid2,
    keyof: () => keyof,
    jwt: () => jwt,
    json: () => json,
    iso: () => exports_iso,
    ipv6: () => ipv62,
    ipv4: () => ipv42,
    invertCodec: () => invertCodec,
    intersection: () => intersection,
    int64: () => int64,
    int32: () => int32,
    int: () => int,
    instanceof: () => _instanceof,
    input: () => input,
    includes: () => _includes,
    iban: () => iban2,
    httpUrl: () => httpUrl,
    hostname: () => hostname2,
    hex: () => hex2,
    hash: () => hash,
    guid: () => guid2,
    gte: () => _gte,
    gt: () => _gt,
    globalRegistry: () => globalRegistry,
    getErrorMap: () => getErrorMap,
    getDiscriminatedOption: () => getDiscriminatedOption,
    function: () => _function,
    fromJSONSchema: () => fromJSONSchema,
    formatError: () => formatError,
    float64: () => float64,
    float32: () => float32,
    flattenError: () => flattenError,
    file: () => file,
    exactOptional: () => exactOptional,
    enum: () => _enum2,
    endsWith: () => _endsWith,
    encodeAsync: () => encodeAsync2,
    encode: () => encode2,
    emoji: () => emoji2,
    email: () => email2,
    e164: () => e1642,
    discriminatedUnion: () => discriminatedUnion,
    describe: () => describe2,
    deepPartial: () => deepPartial,
    decodeAsync: () => decodeAsync2,
    decode: () => decode2,
    date: () => date2,
    custom: () => custom,
    currencyCode: () => currencyCode2,
    cuid2: () => cuid22,
    cuid: () => cuid3,
    creditCard: () => creditCard2,
    core: () => exports_core2,
    config: () => config,
    compile: () => compile,
    coerce: () => exports_coerce,
    codec: () => codec,
    clone: () => clone,
    cidrv6: () => cidrv62,
    cidrv4: () => cidrv42,
    check: () => check,
    catch: () => _catch2,
    boolean: () => boolean2,
    bigint: () => bigint2,
    base64url: () => base64url2,
    base64: () => base642,
    array: () => array,
    any: () => any,
    _function: () => _function,
    _default: () => _default2,
    _ZodString: () => _ZodString,
    ZodXor: () => ZodXor,
    ZodXID: () => ZodXID,
    ZodVoid: () => ZodVoid,
    ZodUnknown: () => ZodUnknown,
    ZodUnion: () => ZodUnion,
    ZodUndefined: () => ZodUndefined,
    ZodUUID: () => ZodUUID,
    ZodURL: () => ZodURL,
    ZodULID: () => ZodULID,
    ZodType: () => ZodType,
    ZodTuple: () => ZodTuple,
    ZodTransform: () => ZodTransform,
    ZodTemplateLiteral: () => ZodTemplateLiteral,
    ZodSymbol: () => ZodSymbol,
    ZodSuccess: () => ZodSuccess,
    ZodStringFormat: () => ZodStringFormat,
    ZodString: () => ZodString,
    ZodSet: () => ZodSet,
    ZodRecord: () => ZodRecord,
    ZodRealError: () => ZodRealError,
    ZodReadonly: () => ZodReadonly,
    ZodPromise: () => ZodPromise,
    ZodPreprocess: () => ZodPreprocess,
    ZodPrefault: () => ZodPrefault,
    ZodPipe: () => ZodPipe,
    ZodOptional: () => ZodOptional,
    ZodObject: () => ZodObject,
    ZodNumberFormat: () => ZodNumberFormat,
    ZodNumber: () => ZodNumber,
    ZodNullable: () => ZodNullable,
    ZodNull: () => ZodNull,
    ZodNonOptional: () => ZodNonOptional,
    ZodNever: () => ZodNever,
    ZodNanoID: () => ZodNanoID,
    ZodNaN: () => ZodNaN,
    ZodMap: () => ZodMap,
    ZodMAC: () => ZodMAC,
    ZodLiteral: () => ZodLiteral,
    ZodLazy: () => ZodLazy,
    ZodKSUID: () => ZodKSUID,
    ZodJWT: () => ZodJWT,
    ZodIssueCode: () => ZodIssueCode,
    ZodIntersection: () => ZodIntersection,
    ZodInstanceOf: () => ZodInstanceOf,
    ZodISOTime: () => ZodISOTime,
    ZodISODuration: () => ZodISODuration,
    ZodISODateTime: () => ZodISODateTime,
    ZodISODate: () => ZodISODate,
    ZodIPv6: () => ZodIPv6,
    ZodIPv4: () => ZodIPv4,
    ZodIBAN: () => ZodIBAN,
    ZodGUID: () => ZodGUID,
    ZodFunction: () => ZodFunction,
    ZodFirstPartyTypeKind: () => ZodFirstPartyTypeKind,
    ZodFile: () => ZodFile,
    ZodExactOptional: () => ZodExactOptional,
    ZodError: () => ZodError,
    ZodEnum: () => ZodEnum,
    ZodEmoji: () => ZodEmoji,
    ZodEmail: () => ZodEmail,
    ZodE164: () => ZodE164,
    ZodDiscriminatedUnion: () => ZodDiscriminatedUnion,
    ZodDefault: () => ZodDefault,
    ZodDate: () => ZodDate,
    ZodCustomStringFormat: () => ZodCustomStringFormat,
    ZodCustom: () => ZodCustom,
    ZodCreditCard: () => ZodCreditCard,
    ZodCompileUnsupportedError: () => ZodCompileUnsupportedError,
    ZodCompileAsyncError: () => ZodCompileAsyncError,
    ZodCodec: () => ZodCodec,
    ZodCatch: () => ZodCatch,
    ZodCUID2: () => ZodCUID2,
    ZodCUID: () => ZodCUID,
    ZodCIDRv6: () => ZodCIDRv6,
    ZodCIDRv4: () => ZodCIDRv4,
    ZodBoolean: () => ZodBoolean,
    ZodBigIntFormat: () => ZodBigIntFormat,
    ZodBigInt: () => ZodBigInt,
    ZodBase64URL: () => ZodBase64URL,
    ZodBase64: () => ZodBase64,
    ZodArray: () => ZodArray,
    ZodAny: () => ZodAny,
    TimePrecision: () => TimePrecision,
    NEVER: () => NEVER,
    INVALID: () => INVALID,
    $output: () => $output,
    $input: () => $input,
    $brand: () => $brand
  });
  var init_external = __esm(() => {
    init_core2();
    init_core2();
    init_json_schema_processors();
    init_from_json_schema();
    init_deep_partial();
    init_in_out();
    init_locales();
    init_iso();
    init_iso();
    init_coerce();
    init_schemas2();
    init_checks2();
    init_errors2();
    init_parse2();
    init_compat();
  });

  // node_modules/zod/v4/classic/index.js
  var init_classic = __esm(() => {
    init_external();
    init_external();
  });

  // node_modules/zod/v4/index.js
  var exports_v4 = {};
  __export(exports_v4, {
    z: () => exports_external,
    xor: () => xor,
    xid: () => xid2,
    withParser: () => withParser,
    void: () => _void2,
    validateAsync: () => validateAsync,
    validate: () => validate,
    uuidv7: () => uuidv7,
    uuidv6: () => uuidv6,
    uuidv4: () => uuidv4,
    uuid: () => uuid2,
    util: () => exports_util,
    url: () => url,
    uppercase: () => _uppercase,
    unknown: () => unknown,
    union: () => union,
    undefined: () => _undefined3,
    ulid: () => ulid2,
    uint64: () => uint64,
    uint32: () => uint32,
    tuple: () => tuple,
    trim: () => _trim,
    treeifyError: () => treeifyError,
    transform: () => transform,
    toZod: () => toZod,
    toUpperCase: () => _toUpperCase,
    toLowerCase: () => _toLowerCase,
    toJSONSchema: () => toJSONSchema,
    templateLiteral: () => templateLiteral,
    symbol: () => symbol,
    superRefine: () => superRefine,
    success: () => success,
    stringbool: () => stringbool,
    stringFormat: () => stringFormat,
    string: () => string2,
    strictObject: () => strictObject,
    startsWith: () => _startsWith,
    slugify: () => _slugify,
    size: () => _size,
    setErrorMap: () => setErrorMap,
    set: () => set,
    safeParseAsync: () => safeParseAsync2,
    safeParse: () => safeParse2,
    safeEncodeAsync: () => safeEncodeAsync2,
    safeEncode: () => safeEncode2,
    safeDecodeAsync: () => safeDecodeAsync2,
    safeDecode: () => safeDecode2,
    registry: () => registry,
    regexes: () => exports_regexes,
    regex: () => _regex,
    refine: () => refine,
    record: () => record,
    readonly: () => readonly,
    property: () => _property,
    properties: () => _properties,
    promise: () => promise,
    prettifyError: () => prettifyError,
    preprocess: () => preprocess,
    prefault: () => prefault,
    positive: () => _positive,
    pipe: () => pipe,
    partialRecord: () => partialRecord,
    parseAsync: () => parseAsync2,
    parse: () => parse3,
    overwrite: () => _overwrite,
    output: () => output,
    optional: () => optional,
    object: () => object,
    number: () => number2,
    nullish: () => nullish2,
    nullable: () => nullable,
    null: () => _null3,
    normalize: () => _normalize,
    nonpositive: () => _nonpositive,
    nonoptional: () => nonoptional,
    nonnegative: () => _nonnegative,
    never: () => never,
    negative: () => _negative,
    nativeEnum: () => nativeEnum,
    nanoid: () => nanoid2,
    nan: () => nan,
    multipleOf: () => _multipleOf,
    minSize: () => _minSize,
    minLength: () => _minLength,
    mime: () => _mime,
    meta: () => meta2,
    memoizer: () => memoizer,
    maxSize: () => _maxSize,
    maxLength: () => _maxLength,
    map: () => map,
    mac: () => mac2,
    lte: () => _lte,
    lt: () => _lt,
    lowercase: () => _lowercase,
    looseRecord: () => looseRecord,
    looseObject: () => looseObject,
    locales: () => exports_locales,
    literal: () => literal,
    length: () => _length,
    lazy: () => lazy,
    ksuid: () => ksuid2,
    keyof: () => keyof,
    jwt: () => jwt,
    json: () => json,
    iso: () => exports_iso,
    ipv6: () => ipv62,
    ipv4: () => ipv42,
    invertCodec: () => invertCodec,
    intersection: () => intersection,
    int64: () => int64,
    int32: () => int32,
    int: () => int,
    instanceof: () => _instanceof,
    input: () => input,
    includes: () => _includes,
    iban: () => iban2,
    httpUrl: () => httpUrl,
    hostname: () => hostname2,
    hex: () => hex2,
    hash: () => hash,
    guid: () => guid2,
    gte: () => _gte,
    gt: () => _gt,
    globalRegistry: () => globalRegistry,
    getErrorMap: () => getErrorMap,
    getDiscriminatedOption: () => getDiscriminatedOption,
    function: () => _function,
    fromJSONSchema: () => fromJSONSchema,
    formatError: () => formatError,
    float64: () => float64,
    float32: () => float32,
    flattenError: () => flattenError,
    file: () => file,
    exactOptional: () => exactOptional,
    enum: () => _enum2,
    endsWith: () => _endsWith,
    encodeAsync: () => encodeAsync2,
    encode: () => encode2,
    emoji: () => emoji2,
    email: () => email2,
    e164: () => e1642,
    discriminatedUnion: () => discriminatedUnion,
    describe: () => describe2,
    default: () => exports_external,
    deepPartial: () => deepPartial,
    decodeAsync: () => decodeAsync2,
    decode: () => decode2,
    date: () => date2,
    custom: () => custom,
    currencyCode: () => currencyCode2,
    cuid2: () => cuid22,
    cuid: () => cuid3,
    creditCard: () => creditCard2,
    core: () => exports_core2,
    config: () => config,
    compile: () => compile,
    coerce: () => exports_coerce,
    codec: () => codec,
    clone: () => clone,
    cidrv6: () => cidrv62,
    cidrv4: () => cidrv42,
    check: () => check,
    catch: () => _catch2,
    boolean: () => boolean2,
    bigint: () => bigint2,
    base64url: () => base64url2,
    base64: () => base642,
    array: () => array,
    any: () => any,
    _function: () => _function,
    _default: () => _default2,
    _ZodString: () => _ZodString,
    ZodXor: () => ZodXor,
    ZodXID: () => ZodXID,
    ZodVoid: () => ZodVoid,
    ZodUnknown: () => ZodUnknown,
    ZodUnion: () => ZodUnion,
    ZodUndefined: () => ZodUndefined,
    ZodUUID: () => ZodUUID,
    ZodURL: () => ZodURL,
    ZodULID: () => ZodULID,
    ZodType: () => ZodType,
    ZodTuple: () => ZodTuple,
    ZodTransform: () => ZodTransform,
    ZodTemplateLiteral: () => ZodTemplateLiteral,
    ZodSymbol: () => ZodSymbol,
    ZodSuccess: () => ZodSuccess,
    ZodStringFormat: () => ZodStringFormat,
    ZodString: () => ZodString,
    ZodSet: () => ZodSet,
    ZodRecord: () => ZodRecord,
    ZodRealError: () => ZodRealError,
    ZodReadonly: () => ZodReadonly,
    ZodPromise: () => ZodPromise,
    ZodPreprocess: () => ZodPreprocess,
    ZodPrefault: () => ZodPrefault,
    ZodPipe: () => ZodPipe,
    ZodOptional: () => ZodOptional,
    ZodObject: () => ZodObject,
    ZodNumberFormat: () => ZodNumberFormat,
    ZodNumber: () => ZodNumber,
    ZodNullable: () => ZodNullable,
    ZodNull: () => ZodNull,
    ZodNonOptional: () => ZodNonOptional,
    ZodNever: () => ZodNever,
    ZodNanoID: () => ZodNanoID,
    ZodNaN: () => ZodNaN,
    ZodMap: () => ZodMap,
    ZodMAC: () => ZodMAC,
    ZodLiteral: () => ZodLiteral,
    ZodLazy: () => ZodLazy,
    ZodKSUID: () => ZodKSUID,
    ZodJWT: () => ZodJWT,
    ZodIssueCode: () => ZodIssueCode,
    ZodIntersection: () => ZodIntersection,
    ZodInstanceOf: () => ZodInstanceOf,
    ZodISOTime: () => ZodISOTime,
    ZodISODuration: () => ZodISODuration,
    ZodISODateTime: () => ZodISODateTime,
    ZodISODate: () => ZodISODate,
    ZodIPv6: () => ZodIPv6,
    ZodIPv4: () => ZodIPv4,
    ZodIBAN: () => ZodIBAN,
    ZodGUID: () => ZodGUID,
    ZodFunction: () => ZodFunction,
    ZodFirstPartyTypeKind: () => ZodFirstPartyTypeKind,
    ZodFile: () => ZodFile,
    ZodExactOptional: () => ZodExactOptional,
    ZodError: () => ZodError,
    ZodEnum: () => ZodEnum,
    ZodEmoji: () => ZodEmoji,
    ZodEmail: () => ZodEmail,
    ZodE164: () => ZodE164,
    ZodDiscriminatedUnion: () => ZodDiscriminatedUnion,
    ZodDefault: () => ZodDefault,
    ZodDate: () => ZodDate,
    ZodCustomStringFormat: () => ZodCustomStringFormat,
    ZodCustom: () => ZodCustom,
    ZodCreditCard: () => ZodCreditCard,
    ZodCompileUnsupportedError: () => ZodCompileUnsupportedError,
    ZodCompileAsyncError: () => ZodCompileAsyncError,
    ZodCodec: () => ZodCodec,
    ZodCatch: () => ZodCatch,
    ZodCUID2: () => ZodCUID2,
    ZodCUID: () => ZodCUID,
    ZodCIDRv6: () => ZodCIDRv6,
    ZodCIDRv4: () => ZodCIDRv4,
    ZodBoolean: () => ZodBoolean,
    ZodBigIntFormat: () => ZodBigIntFormat,
    ZodBigInt: () => ZodBigInt,
    ZodBase64URL: () => ZodBase64URL,
    ZodBase64: () => ZodBase64,
    ZodArray: () => ZodArray,
    ZodAny: () => ZodAny,
    TimePrecision: () => TimePrecision,
    NEVER: () => NEVER,
    INVALID: () => INVALID,
    $output: () => $output,
    $input: () => $input,
    $brand: () => $brand
  });
  var init_v4 = __esm(() => {
    init_external();
    init_classic();
  });

  // node_modules/@modelcontextprotocol/sdk/dist/esm/types.js
  init_v4();
  var RELATED_TASK_META_KEY = "io.modelcontextprotocol/related-task";
  var JSONRPC_VERSION = "2.0";
  var AssertObjectSchema = custom((v) => v !== null && (typeof v === "object" || typeof v === "function"));
  var ProgressTokenSchema = union([string2(), number2().int()]);
  var CursorSchema = string2();
  var TaskCreationParamsSchema = looseObject({
    ttl: number2().optional(),
    pollInterval: number2().optional()
  });
  var TaskMetadataSchema = object({
    ttl: number2().optional()
  });
  var RelatedTaskMetadataSchema = object({
    taskId: string2()
  });
  var RequestMetaSchema = looseObject({
    progressToken: ProgressTokenSchema.optional(),
    [RELATED_TASK_META_KEY]: RelatedTaskMetadataSchema.optional()
  });
  var BaseRequestParamsSchema = object({
    _meta: RequestMetaSchema.optional()
  });
  var TaskAugmentedRequestParamsSchema = BaseRequestParamsSchema.extend({
    task: TaskMetadataSchema.optional()
  });
  var isTaskAugmentedRequestParams = (value) => TaskAugmentedRequestParamsSchema.safeParse(value).success;
  var RequestSchema = object({
    method: string2(),
    params: BaseRequestParamsSchema.loose().optional()
  });
  var NotificationsParamsSchema = object({
    _meta: RequestMetaSchema.optional()
  });
  var NotificationSchema = object({
    method: string2(),
    params: NotificationsParamsSchema.loose().optional()
  });
  var ResultSchema = looseObject({
    _meta: RequestMetaSchema.optional()
  });
  var RequestIdSchema = union([string2(), number2().int()]);
  var JSONRPCRequestSchema = object({
    jsonrpc: literal(JSONRPC_VERSION),
    id: RequestIdSchema,
    ...RequestSchema.shape
  }).strict();
  var isJSONRPCRequest = (value) => JSONRPCRequestSchema.safeParse(value).success;
  var JSONRPCNotificationSchema = object({
    jsonrpc: literal(JSONRPC_VERSION),
    ...NotificationSchema.shape
  }).strict();
  var isJSONRPCNotification = (value) => JSONRPCNotificationSchema.safeParse(value).success;
  var JSONRPCResultResponseSchema = object({
    jsonrpc: literal(JSONRPC_VERSION),
    id: RequestIdSchema,
    result: ResultSchema
  }).strict();
  var isJSONRPCResultResponse = (value) => JSONRPCResultResponseSchema.safeParse(value).success;
  var ErrorCode;
  (function(ErrorCode2) {
    ErrorCode2[ErrorCode2["ConnectionClosed"] = -32000] = "ConnectionClosed";
    ErrorCode2[ErrorCode2["RequestTimeout"] = -32001] = "RequestTimeout";
    ErrorCode2[ErrorCode2["ParseError"] = -32700] = "ParseError";
    ErrorCode2[ErrorCode2["InvalidRequest"] = -32600] = "InvalidRequest";
    ErrorCode2[ErrorCode2["MethodNotFound"] = -32601] = "MethodNotFound";
    ErrorCode2[ErrorCode2["InvalidParams"] = -32602] = "InvalidParams";
    ErrorCode2[ErrorCode2["InternalError"] = -32603] = "InternalError";
    ErrorCode2[ErrorCode2["UrlElicitationRequired"] = -32042] = "UrlElicitationRequired";
  })(ErrorCode || (ErrorCode = {}));
  var JSONRPCErrorResponseSchema = object({
    jsonrpc: literal(JSONRPC_VERSION),
    id: RequestIdSchema.optional(),
    error: object({
      code: number2().int(),
      message: string2(),
      data: unknown().optional()
    })
  }).strict();
  var isJSONRPCErrorResponse = (value) => JSONRPCErrorResponseSchema.safeParse(value).success;
  var JSONRPCMessageSchema = union([
    JSONRPCRequestSchema,
    JSONRPCNotificationSchema,
    JSONRPCResultResponseSchema,
    JSONRPCErrorResponseSchema
  ]);
  var JSONRPCResponseSchema = union([JSONRPCResultResponseSchema, JSONRPCErrorResponseSchema]);
  var EmptyResultSchema = ResultSchema.strict();
  var CancelledNotificationParamsSchema = NotificationsParamsSchema.extend({
    requestId: RequestIdSchema.optional(),
    reason: string2().optional()
  });
  var CancelledNotificationSchema = NotificationSchema.extend({
    method: literal("notifications/cancelled"),
    params: CancelledNotificationParamsSchema
  });
  var IconSchema = object({
    src: string2(),
    mimeType: string2().optional(),
    sizes: array(string2()).optional(),
    theme: _enum2(["light", "dark"]).optional()
  });
  var IconsSchema = object({
    icons: array(IconSchema).optional()
  });
  var BaseMetadataSchema = object({
    name: string2(),
    title: string2().optional()
  });
  var ImplementationSchema = BaseMetadataSchema.extend({
    ...BaseMetadataSchema.shape,
    ...IconsSchema.shape,
    version: string2(),
    websiteUrl: string2().optional(),
    description: string2().optional()
  });
  var FormElicitationCapabilitySchema = intersection(object({
    applyDefaults: boolean2().optional()
  }), record(string2(), unknown()));
  var ElicitationCapabilitySchema = preprocess((value) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      if (Object.keys(value).length === 0) {
        return { form: {} };
      }
    }
    return value;
  }, intersection(object({
    form: FormElicitationCapabilitySchema.optional(),
    url: AssertObjectSchema.optional()
  }), record(string2(), unknown()).optional()));
  var ClientTasksCapabilitySchema = looseObject({
    list: AssertObjectSchema.optional(),
    cancel: AssertObjectSchema.optional(),
    requests: looseObject({
      sampling: looseObject({
        createMessage: AssertObjectSchema.optional()
      }).optional(),
      elicitation: looseObject({
        create: AssertObjectSchema.optional()
      }).optional()
    }).optional()
  });
  var ServerTasksCapabilitySchema = looseObject({
    list: AssertObjectSchema.optional(),
    cancel: AssertObjectSchema.optional(),
    requests: looseObject({
      tools: looseObject({
        call: AssertObjectSchema.optional()
      }).optional()
    }).optional()
  });
  var ClientCapabilitiesSchema = object({
    experimental: record(string2(), AssertObjectSchema).optional(),
    sampling: object({
      context: AssertObjectSchema.optional(),
      tools: AssertObjectSchema.optional()
    }).optional(),
    elicitation: ElicitationCapabilitySchema.optional(),
    roots: object({
      listChanged: boolean2().optional()
    }).optional(),
    tasks: ClientTasksCapabilitySchema.optional(),
    extensions: record(string2(), AssertObjectSchema).optional()
  });
  var InitializeRequestParamsSchema = BaseRequestParamsSchema.extend({
    protocolVersion: string2(),
    capabilities: ClientCapabilitiesSchema,
    clientInfo: ImplementationSchema
  });
  var InitializeRequestSchema = RequestSchema.extend({
    method: literal("initialize"),
    params: InitializeRequestParamsSchema
  });
  var ServerCapabilitiesSchema = object({
    experimental: record(string2(), AssertObjectSchema).optional(),
    logging: AssertObjectSchema.optional(),
    completions: AssertObjectSchema.optional(),
    prompts: object({
      listChanged: boolean2().optional()
    }).optional(),
    resources: object({
      subscribe: boolean2().optional(),
      listChanged: boolean2().optional()
    }).optional(),
    tools: object({
      listChanged: boolean2().optional()
    }).optional(),
    tasks: ServerTasksCapabilitySchema.optional(),
    extensions: record(string2(), AssertObjectSchema).optional()
  });
  var InitializeResultSchema = ResultSchema.extend({
    protocolVersion: string2(),
    capabilities: ServerCapabilitiesSchema,
    serverInfo: ImplementationSchema,
    instructions: string2().optional()
  });
  var InitializedNotificationSchema = NotificationSchema.extend({
    method: literal("notifications/initialized"),
    params: NotificationsParamsSchema.optional()
  });
  var PingRequestSchema = RequestSchema.extend({
    method: literal("ping"),
    params: BaseRequestParamsSchema.optional()
  });
  var ProgressSchema = object({
    progress: number2(),
    total: optional(number2()),
    message: optional(string2())
  });
  var ProgressNotificationParamsSchema = object({
    ...NotificationsParamsSchema.shape,
    ...ProgressSchema.shape,
    progressToken: ProgressTokenSchema
  });
  var ProgressNotificationSchema = NotificationSchema.extend({
    method: literal("notifications/progress"),
    params: ProgressNotificationParamsSchema
  });
  var PaginatedRequestParamsSchema = BaseRequestParamsSchema.extend({
    cursor: CursorSchema.optional()
  });
  var PaginatedRequestSchema = RequestSchema.extend({
    params: PaginatedRequestParamsSchema.optional()
  });
  var PaginatedResultSchema = ResultSchema.extend({
    nextCursor: CursorSchema.optional()
  });
  var TaskStatusSchema = _enum2(["working", "input_required", "completed", "failed", "cancelled"]);
  var TaskSchema = object({
    taskId: string2(),
    status: TaskStatusSchema,
    ttl: union([number2(), _null3()]),
    createdAt: string2(),
    lastUpdatedAt: string2(),
    pollInterval: optional(number2()),
    statusMessage: optional(string2())
  });
  var CreateTaskResultSchema = ResultSchema.extend({
    task: TaskSchema
  });
  var TaskStatusNotificationParamsSchema = NotificationsParamsSchema.merge(TaskSchema);
  var TaskStatusNotificationSchema = NotificationSchema.extend({
    method: literal("notifications/tasks/status"),
    params: TaskStatusNotificationParamsSchema
  });
  var GetTaskRequestSchema = RequestSchema.extend({
    method: literal("tasks/get"),
    params: BaseRequestParamsSchema.extend({
      taskId: string2()
    })
  });
  var GetTaskResultSchema = ResultSchema.merge(TaskSchema);
  var GetTaskPayloadRequestSchema = RequestSchema.extend({
    method: literal("tasks/result"),
    params: BaseRequestParamsSchema.extend({
      taskId: string2()
    })
  });
  var GetTaskPayloadResultSchema = ResultSchema.loose();
  var ListTasksRequestSchema = PaginatedRequestSchema.extend({
    method: literal("tasks/list")
  });
  var ListTasksResultSchema = PaginatedResultSchema.extend({
    tasks: array(TaskSchema)
  });
  var CancelTaskRequestSchema = RequestSchema.extend({
    method: literal("tasks/cancel"),
    params: BaseRequestParamsSchema.extend({
      taskId: string2()
    })
  });
  var CancelTaskResultSchema = ResultSchema.merge(TaskSchema);
  var ResourceContentsSchema = object({
    uri: string2(),
    mimeType: optional(string2()),
    _meta: record(string2(), unknown()).optional()
  });
  var TextResourceContentsSchema = ResourceContentsSchema.extend({
    text: string2()
  });
  var Base64Schema = string2().refine((val) => {
    try {
      atob(val);
      return true;
    } catch {
      return false;
    }
  }, { message: "Invalid Base64 string" });
  var BlobResourceContentsSchema = ResourceContentsSchema.extend({
    blob: Base64Schema
  });
  var RoleSchema = _enum2(["user", "assistant"]);
  var AnnotationsSchema = object({
    audience: array(RoleSchema).optional(),
    priority: number2().min(0).max(1).optional(),
    lastModified: exports_iso.datetime({ offset: true }).optional()
  });
  var ResourceSchema = object({
    ...BaseMetadataSchema.shape,
    ...IconsSchema.shape,
    uri: string2(),
    description: optional(string2()),
    mimeType: optional(string2()),
    size: optional(number2()),
    annotations: AnnotationsSchema.optional(),
    _meta: optional(looseObject({}))
  });
  var ResourceTemplateSchema = object({
    ...BaseMetadataSchema.shape,
    ...IconsSchema.shape,
    uriTemplate: string2(),
    description: optional(string2()),
    mimeType: optional(string2()),
    annotations: AnnotationsSchema.optional(),
    _meta: optional(looseObject({}))
  });
  var ListResourcesRequestSchema = PaginatedRequestSchema.extend({
    method: literal("resources/list")
  });
  var ListResourcesResultSchema = PaginatedResultSchema.extend({
    resources: array(ResourceSchema)
  });
  var ListResourceTemplatesRequestSchema = PaginatedRequestSchema.extend({
    method: literal("resources/templates/list")
  });
  var ListResourceTemplatesResultSchema = PaginatedResultSchema.extend({
    resourceTemplates: array(ResourceTemplateSchema)
  });
  var ResourceRequestParamsSchema = BaseRequestParamsSchema.extend({
    uri: string2()
  });
  var ReadResourceRequestParamsSchema = ResourceRequestParamsSchema;
  var ReadResourceRequestSchema = RequestSchema.extend({
    method: literal("resources/read"),
    params: ReadResourceRequestParamsSchema
  });
  var ReadResourceResultSchema = ResultSchema.extend({
    contents: array(union([TextResourceContentsSchema, BlobResourceContentsSchema]))
  });
  var ResourceListChangedNotificationSchema = NotificationSchema.extend({
    method: literal("notifications/resources/list_changed"),
    params: NotificationsParamsSchema.optional()
  });
  var SubscribeRequestParamsSchema = ResourceRequestParamsSchema;
  var SubscribeRequestSchema = RequestSchema.extend({
    method: literal("resources/subscribe"),
    params: SubscribeRequestParamsSchema
  });
  var UnsubscribeRequestParamsSchema = ResourceRequestParamsSchema;
  var UnsubscribeRequestSchema = RequestSchema.extend({
    method: literal("resources/unsubscribe"),
    params: UnsubscribeRequestParamsSchema
  });
  var ResourceUpdatedNotificationParamsSchema = NotificationsParamsSchema.extend({
    uri: string2()
  });
  var ResourceUpdatedNotificationSchema = NotificationSchema.extend({
    method: literal("notifications/resources/updated"),
    params: ResourceUpdatedNotificationParamsSchema
  });
  var PromptArgumentSchema = object({
    name: string2(),
    description: optional(string2()),
    required: optional(boolean2())
  });
  var PromptSchema = object({
    ...BaseMetadataSchema.shape,
    ...IconsSchema.shape,
    description: optional(string2()),
    arguments: optional(array(PromptArgumentSchema)),
    _meta: optional(looseObject({}))
  });
  var ListPromptsRequestSchema = PaginatedRequestSchema.extend({
    method: literal("prompts/list")
  });
  var ListPromptsResultSchema = PaginatedResultSchema.extend({
    prompts: array(PromptSchema)
  });
  var GetPromptRequestParamsSchema = BaseRequestParamsSchema.extend({
    name: string2(),
    arguments: record(string2(), string2()).optional()
  });
  var GetPromptRequestSchema = RequestSchema.extend({
    method: literal("prompts/get"),
    params: GetPromptRequestParamsSchema
  });
  var TextContentSchema = object({
    type: literal("text"),
    text: string2(),
    annotations: AnnotationsSchema.optional(),
    _meta: record(string2(), unknown()).optional()
  });
  var ImageContentSchema = object({
    type: literal("image"),
    data: Base64Schema,
    mimeType: string2(),
    annotations: AnnotationsSchema.optional(),
    _meta: record(string2(), unknown()).optional()
  });
  var AudioContentSchema = object({
    type: literal("audio"),
    data: Base64Schema,
    mimeType: string2(),
    annotations: AnnotationsSchema.optional(),
    _meta: record(string2(), unknown()).optional()
  });
  var ToolUseContentSchema = object({
    type: literal("tool_use"),
    name: string2(),
    id: string2(),
    input: record(string2(), unknown()),
    _meta: record(string2(), unknown()).optional()
  });
  var EmbeddedResourceSchema = object({
    type: literal("resource"),
    resource: union([TextResourceContentsSchema, BlobResourceContentsSchema]),
    annotations: AnnotationsSchema.optional(),
    _meta: record(string2(), unknown()).optional()
  });
  var ResourceLinkSchema = ResourceSchema.extend({
    type: literal("resource_link")
  });
  var ContentBlockSchema = union([
    TextContentSchema,
    ImageContentSchema,
    AudioContentSchema,
    ResourceLinkSchema,
    EmbeddedResourceSchema
  ]);
  var PromptMessageSchema = object({
    role: RoleSchema,
    content: ContentBlockSchema
  });
  var GetPromptResultSchema = ResultSchema.extend({
    description: string2().optional(),
    messages: array(PromptMessageSchema)
  });
  var PromptListChangedNotificationSchema = NotificationSchema.extend({
    method: literal("notifications/prompts/list_changed"),
    params: NotificationsParamsSchema.optional()
  });
  var ToolAnnotationsSchema = object({
    title: string2().optional(),
    readOnlyHint: boolean2().optional(),
    destructiveHint: boolean2().optional(),
    idempotentHint: boolean2().optional(),
    openWorldHint: boolean2().optional()
  });
  var ToolExecutionSchema = object({
    taskSupport: _enum2(["required", "optional", "forbidden"]).optional()
  });
  var ToolSchema = object({
    ...BaseMetadataSchema.shape,
    ...IconsSchema.shape,
    description: string2().optional(),
    inputSchema: object({
      type: literal("object"),
      properties: record(string2(), AssertObjectSchema).optional(),
      required: array(string2()).optional()
    }).catchall(unknown()),
    outputSchema: object({
      type: literal("object"),
      properties: record(string2(), AssertObjectSchema).optional(),
      required: array(string2()).optional()
    }).catchall(unknown()).optional(),
    annotations: ToolAnnotationsSchema.optional(),
    execution: ToolExecutionSchema.optional(),
    _meta: record(string2(), unknown()).optional()
  });
  var ListToolsRequestSchema = PaginatedRequestSchema.extend({
    method: literal("tools/list")
  });
  var ListToolsResultSchema = PaginatedResultSchema.extend({
    tools: array(ToolSchema)
  });
  var CallToolResultSchema = ResultSchema.extend({
    content: array(ContentBlockSchema).default([]),
    structuredContent: record(string2(), unknown()).optional(),
    isError: boolean2().optional()
  });
  var CompatibilityCallToolResultSchema = CallToolResultSchema.or(ResultSchema.extend({
    toolResult: unknown()
  }));
  var CallToolRequestParamsSchema = TaskAugmentedRequestParamsSchema.extend({
    name: string2(),
    arguments: record(string2(), unknown()).optional()
  });
  var CallToolRequestSchema = RequestSchema.extend({
    method: literal("tools/call"),
    params: CallToolRequestParamsSchema
  });
  var ToolListChangedNotificationSchema = NotificationSchema.extend({
    method: literal("notifications/tools/list_changed"),
    params: NotificationsParamsSchema.optional()
  });
  var ListChangedOptionsBaseSchema = object({
    autoRefresh: boolean2().default(true),
    debounceMs: number2().int().nonnegative().default(300)
  });
  var LoggingLevelSchema = _enum2(["debug", "info", "notice", "warning", "error", "critical", "alert", "emergency"]);
  var SetLevelRequestParamsSchema = BaseRequestParamsSchema.extend({
    level: LoggingLevelSchema
  });
  var SetLevelRequestSchema = RequestSchema.extend({
    method: literal("logging/setLevel"),
    params: SetLevelRequestParamsSchema
  });
  var LoggingMessageNotificationParamsSchema = NotificationsParamsSchema.extend({
    level: LoggingLevelSchema,
    logger: string2().optional(),
    data: unknown()
  });
  var LoggingMessageNotificationSchema = NotificationSchema.extend({
    method: literal("notifications/message"),
    params: LoggingMessageNotificationParamsSchema
  });
  var ModelHintSchema = object({
    name: string2().optional()
  });
  var ModelPreferencesSchema = object({
    hints: array(ModelHintSchema).optional(),
    costPriority: number2().min(0).max(1).optional(),
    speedPriority: number2().min(0).max(1).optional(),
    intelligencePriority: number2().min(0).max(1).optional()
  });
  var ToolChoiceSchema = object({
    mode: _enum2(["auto", "required", "none"]).optional()
  });
  var ToolResultContentSchema = object({
    type: literal("tool_result"),
    toolUseId: string2().describe("The unique identifier for the corresponding tool call."),
    content: array(ContentBlockSchema).default([]),
    structuredContent: object({}).loose().optional(),
    isError: boolean2().optional(),
    _meta: record(string2(), unknown()).optional()
  });
  var SamplingContentSchema = discriminatedUnion("type", [TextContentSchema, ImageContentSchema, AudioContentSchema]);
  var SamplingMessageContentBlockSchema = discriminatedUnion("type", [
    TextContentSchema,
    ImageContentSchema,
    AudioContentSchema,
    ToolUseContentSchema,
    ToolResultContentSchema
  ]);
  var SamplingMessageSchema = object({
    role: RoleSchema,
    content: union([SamplingMessageContentBlockSchema, array(SamplingMessageContentBlockSchema)]),
    _meta: record(string2(), unknown()).optional()
  });
  var CreateMessageRequestParamsSchema = TaskAugmentedRequestParamsSchema.extend({
    messages: array(SamplingMessageSchema),
    modelPreferences: ModelPreferencesSchema.optional(),
    systemPrompt: string2().optional(),
    includeContext: _enum2(["none", "thisServer", "allServers"]).optional(),
    temperature: number2().optional(),
    maxTokens: number2().int(),
    stopSequences: array(string2()).optional(),
    metadata: AssertObjectSchema.optional(),
    tools: array(ToolSchema).optional(),
    toolChoice: ToolChoiceSchema.optional()
  });
  var CreateMessageRequestSchema = RequestSchema.extend({
    method: literal("sampling/createMessage"),
    params: CreateMessageRequestParamsSchema
  });
  var CreateMessageResultSchema = ResultSchema.extend({
    model: string2(),
    stopReason: optional(_enum2(["endTurn", "stopSequence", "maxTokens"]).or(string2())),
    role: RoleSchema,
    content: SamplingContentSchema
  });
  var CreateMessageResultWithToolsSchema = ResultSchema.extend({
    model: string2(),
    stopReason: optional(_enum2(["endTurn", "stopSequence", "maxTokens", "toolUse"]).or(string2())),
    role: RoleSchema,
    content: union([SamplingMessageContentBlockSchema, array(SamplingMessageContentBlockSchema)])
  });
  var BooleanSchemaSchema = object({
    type: literal("boolean"),
    title: string2().optional(),
    description: string2().optional(),
    default: boolean2().optional()
  });
  var StringSchemaSchema = object({
    type: literal("string"),
    title: string2().optional(),
    description: string2().optional(),
    minLength: number2().optional(),
    maxLength: number2().optional(),
    format: _enum2(["email", "uri", "date", "date-time"]).optional(),
    default: string2().optional()
  });
  var NumberSchemaSchema = object({
    type: _enum2(["number", "integer"]),
    title: string2().optional(),
    description: string2().optional(),
    minimum: number2().optional(),
    maximum: number2().optional(),
    default: number2().optional()
  });
  var UntitledSingleSelectEnumSchemaSchema = object({
    type: literal("string"),
    title: string2().optional(),
    description: string2().optional(),
    enum: array(string2()),
    default: string2().optional()
  });
  var TitledSingleSelectEnumSchemaSchema = object({
    type: literal("string"),
    title: string2().optional(),
    description: string2().optional(),
    oneOf: array(object({
      const: string2(),
      title: string2()
    })),
    default: string2().optional()
  });
  var LegacyTitledEnumSchemaSchema = object({
    type: literal("string"),
    title: string2().optional(),
    description: string2().optional(),
    enum: array(string2()),
    enumNames: array(string2()).optional(),
    default: string2().optional()
  });
  var SingleSelectEnumSchemaSchema = union([UntitledSingleSelectEnumSchemaSchema, TitledSingleSelectEnumSchemaSchema]);
  var UntitledMultiSelectEnumSchemaSchema = object({
    type: literal("array"),
    title: string2().optional(),
    description: string2().optional(),
    minItems: number2().optional(),
    maxItems: number2().optional(),
    items: object({
      type: literal("string"),
      enum: array(string2())
    }),
    default: array(string2()).optional()
  });
  var TitledMultiSelectEnumSchemaSchema = object({
    type: literal("array"),
    title: string2().optional(),
    description: string2().optional(),
    minItems: number2().optional(),
    maxItems: number2().optional(),
    items: object({
      anyOf: array(object({
        const: string2(),
        title: string2()
      }))
    }),
    default: array(string2()).optional()
  });
  var MultiSelectEnumSchemaSchema = union([UntitledMultiSelectEnumSchemaSchema, TitledMultiSelectEnumSchemaSchema]);
  var EnumSchemaSchema = union([LegacyTitledEnumSchemaSchema, SingleSelectEnumSchemaSchema, MultiSelectEnumSchemaSchema]);
  var PrimitiveSchemaDefinitionSchema = union([EnumSchemaSchema, BooleanSchemaSchema, StringSchemaSchema, NumberSchemaSchema]);
  var ElicitRequestFormParamsSchema = TaskAugmentedRequestParamsSchema.extend({
    mode: literal("form").optional(),
    message: string2(),
    requestedSchema: object({
      type: literal("object"),
      properties: record(string2(), PrimitiveSchemaDefinitionSchema),
      required: array(string2()).optional()
    })
  });
  var ElicitRequestURLParamsSchema = TaskAugmentedRequestParamsSchema.extend({
    mode: literal("url"),
    message: string2(),
    elicitationId: string2(),
    url: string2().url()
  });
  var ElicitRequestParamsSchema = union([ElicitRequestFormParamsSchema, ElicitRequestURLParamsSchema]);
  var ElicitRequestSchema = RequestSchema.extend({
    method: literal("elicitation/create"),
    params: ElicitRequestParamsSchema
  });
  var ElicitationCompleteNotificationParamsSchema = NotificationsParamsSchema.extend({
    elicitationId: string2()
  });
  var ElicitationCompleteNotificationSchema = NotificationSchema.extend({
    method: literal("notifications/elicitation/complete"),
    params: ElicitationCompleteNotificationParamsSchema
  });
  var ElicitResultSchema = ResultSchema.extend({
    action: _enum2(["accept", "decline", "cancel"]),
    content: preprocess((val) => val === null ? undefined : val, record(string2(), union([string2(), number2(), boolean2(), array(string2())])).optional())
  });
  var ResourceTemplateReferenceSchema = object({
    type: literal("ref/resource"),
    uri: string2()
  });
  var PromptReferenceSchema = object({
    type: literal("ref/prompt"),
    name: string2()
  });
  var CompleteRequestParamsSchema = BaseRequestParamsSchema.extend({
    ref: union([PromptReferenceSchema, ResourceTemplateReferenceSchema]),
    argument: object({
      name: string2(),
      value: string2()
    }),
    context: object({
      arguments: record(string2(), string2()).optional()
    }).optional()
  });
  var CompleteRequestSchema = RequestSchema.extend({
    method: literal("completion/complete"),
    params: CompleteRequestParamsSchema
  });
  var CompleteResultSchema = ResultSchema.extend({
    completion: looseObject({
      values: array(string2()).max(100),
      total: optional(number2().int()),
      hasMore: optional(boolean2())
    })
  });
  var RootSchema = object({
    uri: string2().startsWith("file://"),
    name: string2().optional(),
    _meta: record(string2(), unknown()).optional()
  });
  var ListRootsRequestSchema = RequestSchema.extend({
    method: literal("roots/list"),
    params: BaseRequestParamsSchema.optional()
  });
  var ListRootsResultSchema = ResultSchema.extend({
    roots: array(RootSchema)
  });
  var RootsListChangedNotificationSchema = NotificationSchema.extend({
    method: literal("notifications/roots/list_changed"),
    params: NotificationsParamsSchema.optional()
  });
  var ClientRequestSchema = union([
    PingRequestSchema,
    InitializeRequestSchema,
    CompleteRequestSchema,
    SetLevelRequestSchema,
    GetPromptRequestSchema,
    ListPromptsRequestSchema,
    ListResourcesRequestSchema,
    ListResourceTemplatesRequestSchema,
    ReadResourceRequestSchema,
    SubscribeRequestSchema,
    UnsubscribeRequestSchema,
    CallToolRequestSchema,
    ListToolsRequestSchema,
    GetTaskRequestSchema,
    GetTaskPayloadRequestSchema,
    ListTasksRequestSchema,
    CancelTaskRequestSchema
  ]);
  var ClientNotificationSchema = union([
    CancelledNotificationSchema,
    ProgressNotificationSchema,
    InitializedNotificationSchema,
    RootsListChangedNotificationSchema,
    TaskStatusNotificationSchema
  ]);
  var ClientResultSchema = union([
    EmptyResultSchema,
    CreateMessageResultSchema,
    CreateMessageResultWithToolsSchema,
    ElicitResultSchema,
    ListRootsResultSchema,
    GetTaskResultSchema,
    ListTasksResultSchema,
    CreateTaskResultSchema
  ]);
  var ServerRequestSchema = union([
    PingRequestSchema,
    CreateMessageRequestSchema,
    ElicitRequestSchema,
    ListRootsRequestSchema,
    GetTaskRequestSchema,
    GetTaskPayloadRequestSchema,
    ListTasksRequestSchema,
    CancelTaskRequestSchema
  ]);
  var ServerNotificationSchema = union([
    CancelledNotificationSchema,
    ProgressNotificationSchema,
    LoggingMessageNotificationSchema,
    ResourceUpdatedNotificationSchema,
    ResourceListChangedNotificationSchema,
    ToolListChangedNotificationSchema,
    PromptListChangedNotificationSchema,
    TaskStatusNotificationSchema,
    ElicitationCompleteNotificationSchema
  ]);
  var ServerResultSchema = union([
    EmptyResultSchema,
    InitializeResultSchema,
    CompleteResultSchema,
    GetPromptResultSchema,
    ListPromptsResultSchema,
    ListResourcesResultSchema,
    ListResourceTemplatesResultSchema,
    ReadResourceResultSchema,
    CallToolResultSchema,
    ListToolsResultSchema,
    GetTaskResultSchema,
    ListTasksResultSchema,
    CreateTaskResultSchema
  ]);

  class McpError extends Error {
    constructor(code, message, data) {
      super(`MCP error ${code}: ${message}`);
      this.code = code;
      this.data = data;
      this.name = "McpError";
    }
    static fromError(code, message, data) {
      if (code === ErrorCode.UrlElicitationRequired && data) {
        const errorData = data;
        if (errorData.elicitations) {
          return new UrlElicitationRequiredError(errorData.elicitations, message);
        }
      }
      return new McpError(code, message, data);
    }
  }

  class UrlElicitationRequiredError extends McpError {
    constructor(elicitations, message = `URL elicitation${elicitations.length > 1 ? "s" : ""} required`) {
      super(ErrorCode.UrlElicitationRequired, message, {
        elicitations
      });
    }
    get elicitations() {
      return this.data?.elicitations ?? [];
    }
  }

  // node_modules/zod/v4/mini/parse.js
  init_core2();

  // node_modules/@modelcontextprotocol/sdk/dist/esm/server/zod-compat.js
  function isZ4Schema(s) {
    const schema = s;
    return !!schema._zod;
  }
  function safeParse3(schema, data) {
    if (isZ4Schema(schema)) {
      const result2 = safeParse(schema, data);
      return result2;
    }
    const v3Schema = schema;
    const result = v3Schema.safeParse(data);
    return result;
  }
  function getObjectShape(schema) {
    if (!schema)
      return;
    let rawShape2;
    if (isZ4Schema(schema)) {
      const v4Schema = schema;
      rawShape2 = v4Schema._zod?.def?.shape;
    } else {
      const v3Schema = schema;
      rawShape2 = v3Schema.shape;
    }
    if (!rawShape2)
      return;
    if (typeof rawShape2 === "function") {
      try {
        return rawShape2();
      } catch {
        return;
      }
    }
    return rawShape2;
  }
  function getLiteralValue(schema) {
    if (isZ4Schema(schema)) {
      const v4Schema = schema;
      const def2 = v4Schema._zod?.def;
      if (def2) {
        if (def2.value !== undefined)
          return def2.value;
        if (Array.isArray(def2.values) && def2.values.length > 0) {
          return def2.values[0];
        }
      }
    }
    const v3Schema = schema;
    const def = v3Schema._def;
    if (def) {
      if (def.value !== undefined)
        return def.value;
      if (Array.isArray(def.values) && def.values.length > 0) {
        return def.values[0];
      }
    }
    const directValue = schema.value;
    if (directValue !== undefined)
      return directValue;
    return;
  }

  // node_modules/@modelcontextprotocol/sdk/dist/esm/experimental/tasks/interfaces.js
  function isTerminal(status) {
    return status === "completed" || status === "failed" || status === "cancelled";
  }

  // node_modules/zod-to-json-schema/dist/esm/Options.js
  var ignoreOverride = Symbol("Let zodToJsonSchema decide on which parser to use");
  // node_modules/zod-to-json-schema/dist/esm/parsers/string.js
  var ALPHA_NUMERIC = new Set("ABCDEFGHIJKLMNOPQRSTUVXYZabcdefghijklmnopqrstuvxyz0123456789");
  // node_modules/@modelcontextprotocol/sdk/dist/esm/server/zod-json-schema-compat.js
  function getMethodLiteral(schema) {
    const shape = getObjectShape(schema);
    const methodSchema = shape?.method;
    if (!methodSchema) {
      throw new Error("Schema is missing a method literal");
    }
    const value = getLiteralValue(methodSchema);
    if (typeof value !== "string") {
      throw new Error("Schema method literal must be a string");
    }
    return value;
  }
  function parseWithCompat(schema, data) {
    const result = safeParse3(schema, data);
    if (!result.success) {
      throw result.error;
    }
    return result.data;
  }

  // node_modules/@modelcontextprotocol/sdk/dist/esm/shared/protocol.js
  var DEFAULT_REQUEST_TIMEOUT_MSEC = 60000;

  class Protocol {
    constructor(_options) {
      this._options = _options;
      this._requestMessageId = 0;
      this._requestHandlers = new Map;
      this._requestHandlerAbortControllers = new Map;
      this._notificationHandlers = new Map;
      this._responseHandlers = new Map;
      this._progressHandlers = new Map;
      this._timeoutInfo = new Map;
      this._pendingDebouncedNotifications = new Set;
      this._taskProgressTokens = new Map;
      this._requestResolvers = new Map;
      this.setNotificationHandler(CancelledNotificationSchema, (notification) => {
        this._oncancel(notification);
      });
      this.setNotificationHandler(ProgressNotificationSchema, (notification) => {
        this._onprogress(notification);
      });
      this.setRequestHandler(PingRequestSchema, (_request) => ({}));
      this._taskStore = _options?.taskStore;
      this._taskMessageQueue = _options?.taskMessageQueue;
      if (this._taskStore) {
        this.setRequestHandler(GetTaskRequestSchema, async (request, extra) => {
          const task = await this._taskStore.getTask(request.params.taskId, extra.sessionId);
          if (!task) {
            throw new McpError(ErrorCode.InvalidParams, "Failed to retrieve task: Task not found");
          }
          return {
            ...task
          };
        });
        this.setRequestHandler(GetTaskPayloadRequestSchema, async (request, extra) => {
          const handleTaskResult = async () => {
            const taskId = request.params.taskId;
            if (!await this._taskStore.getTask(taskId, extra.sessionId)) {
              throw new McpError(ErrorCode.InvalidParams, `Task not found: ${taskId}`);
            }
            if (this._taskMessageQueue) {
              let queuedMessage;
              while (queuedMessage = await this._taskMessageQueue.dequeue(taskId, extra.sessionId)) {
                if (queuedMessage.type === "response" || queuedMessage.type === "error") {
                  const message = queuedMessage.message;
                  const requestId = message.id;
                  const resolver = this._requestResolvers.get(requestId);
                  if (resolver) {
                    this._requestResolvers.delete(requestId);
                    if (queuedMessage.type === "response") {
                      resolver(message);
                    } else {
                      const errorMessage = message;
                      const error62 = new McpError(errorMessage.error.code, errorMessage.error.message, errorMessage.error.data);
                      resolver(error62);
                    }
                  } else {
                    const messageType = queuedMessage.type === "response" ? "Response" : "Error";
                    this._onerror(new Error(`${messageType} handler missing for request ${requestId}`));
                  }
                  continue;
                }
                await this._transport?.send(queuedMessage.message, { relatedRequestId: extra.requestId });
              }
            }
            const task = await this._taskStore.getTask(taskId, extra.sessionId);
            if (!task) {
              throw new McpError(ErrorCode.InvalidParams, `Task not found: ${taskId}`);
            }
            if (!isTerminal(task.status)) {
              await this._waitForTaskUpdate(taskId, extra.signal, extra.sessionId);
              return await handleTaskResult();
            }
            if (isTerminal(task.status)) {
              const result = await this._taskStore.getTaskResult(taskId, extra.sessionId);
              this._clearTaskQueue(taskId, extra.sessionId);
              return {
                ...result,
                _meta: {
                  ...result._meta,
                  [RELATED_TASK_META_KEY]: {
                    taskId
                  }
                }
              };
            }
            return await handleTaskResult();
          };
          return await handleTaskResult();
        });
        this.setRequestHandler(ListTasksRequestSchema, async (request, extra) => {
          try {
            const { tasks, nextCursor } = await this._taskStore.listTasks(request.params?.cursor, extra.sessionId);
            return {
              tasks,
              nextCursor,
              _meta: {}
            };
          } catch (error62) {
            throw new McpError(ErrorCode.InvalidParams, `Failed to list tasks: ${error62 instanceof Error ? error62.message : String(error62)}`);
          }
        });
        this.setRequestHandler(CancelTaskRequestSchema, async (request, extra) => {
          try {
            const task = await this._taskStore.getTask(request.params.taskId, extra.sessionId);
            if (!task) {
              throw new McpError(ErrorCode.InvalidParams, `Task not found: ${request.params.taskId}`);
            }
            if (isTerminal(task.status)) {
              throw new McpError(ErrorCode.InvalidParams, `Cannot cancel task in terminal status: ${task.status}`);
            }
            await this._taskStore.updateTaskStatus(request.params.taskId, "cancelled", "Client cancelled task execution.", extra.sessionId);
            this._clearTaskQueue(request.params.taskId, extra.sessionId);
            const cancelledTask = await this._taskStore.getTask(request.params.taskId, extra.sessionId);
            if (!cancelledTask) {
              throw new McpError(ErrorCode.InvalidParams, `Task not found after cancellation: ${request.params.taskId}`);
            }
            return {
              _meta: {},
              ...cancelledTask
            };
          } catch (error62) {
            if (error62 instanceof McpError) {
              throw error62;
            }
            throw new McpError(ErrorCode.InvalidRequest, `Failed to cancel task: ${error62 instanceof Error ? error62.message : String(error62)}`);
          }
        });
      }
    }
    async _oncancel(notification) {
      if (!notification.params.requestId) {
        return;
      }
      const controller = this._requestHandlerAbortControllers.get(notification.params.requestId);
      controller?.abort(notification.params.reason);
    }
    _setupTimeout(messageId, timeout, maxTotalTimeout, onTimeout, resetTimeoutOnProgress = false) {
      this._timeoutInfo.set(messageId, {
        timeoutId: setTimeout(onTimeout, timeout),
        startTime: Date.now(),
        timeout,
        maxTotalTimeout,
        resetTimeoutOnProgress,
        onTimeout
      });
    }
    _resetTimeout(messageId) {
      const info = this._timeoutInfo.get(messageId);
      if (!info)
        return false;
      const totalElapsed = Date.now() - info.startTime;
      if (info.maxTotalTimeout && totalElapsed >= info.maxTotalTimeout) {
        this._timeoutInfo.delete(messageId);
        throw McpError.fromError(ErrorCode.RequestTimeout, "Maximum total timeout exceeded", {
          maxTotalTimeout: info.maxTotalTimeout,
          totalElapsed
        });
      }
      clearTimeout(info.timeoutId);
      info.timeoutId = setTimeout(info.onTimeout, info.timeout);
      return true;
    }
    _cleanupTimeout(messageId) {
      const info = this._timeoutInfo.get(messageId);
      if (info) {
        clearTimeout(info.timeoutId);
        this._timeoutInfo.delete(messageId);
      }
    }
    async connect(transport) {
      if (this._transport) {
        throw new Error("Already connected to a transport. Call close() before connecting to a new transport, or use a separate Protocol instance per connection.");
      }
      this._transport = transport;
      const _onclose = this.transport?.onclose;
      this._transport.onclose = () => {
        _onclose?.();
        this._onclose();
      };
      const _onerror = this.transport?.onerror;
      this._transport.onerror = (error62) => {
        _onerror?.(error62);
        this._onerror(error62);
      };
      const _onmessage = this._transport?.onmessage;
      this._transport.onmessage = (message, extra) => {
        _onmessage?.(message, extra);
        if (isJSONRPCResultResponse(message) || isJSONRPCErrorResponse(message)) {
          this._onresponse(message);
        } else if (isJSONRPCRequest(message)) {
          this._onrequest(message, extra);
        } else if (isJSONRPCNotification(message)) {
          this._onnotification(message);
        } else {
          this._onerror(new Error(`Unknown message type: ${JSON.stringify(message)}`));
        }
      };
      await this._transport.start();
    }
    _onclose() {
      const responseHandlers = this._responseHandlers;
      this._responseHandlers = new Map;
      this._progressHandlers.clear();
      this._taskProgressTokens.clear();
      this._pendingDebouncedNotifications.clear();
      for (const info of this._timeoutInfo.values()) {
        clearTimeout(info.timeoutId);
      }
      this._timeoutInfo.clear();
      for (const controller of this._requestHandlerAbortControllers.values()) {
        controller.abort();
      }
      this._requestHandlerAbortControllers.clear();
      const error62 = McpError.fromError(ErrorCode.ConnectionClosed, "Connection closed");
      this._transport = undefined;
      this.onclose?.();
      for (const handler of responseHandlers.values()) {
        handler(error62);
      }
    }
    _onerror(error62) {
      this.onerror?.(error62);
    }
    _onnotification(notification) {
      const handler = this._notificationHandlers.get(notification.method) ?? this.fallbackNotificationHandler;
      if (handler === undefined) {
        return;
      }
      Promise.resolve().then(() => handler(notification)).catch((error62) => this._onerror(new Error(`Uncaught error in notification handler: ${error62}`)));
    }
    _onrequest(request, extra) {
      const handler = this._requestHandlers.get(request.method) ?? this.fallbackRequestHandler;
      const capturedTransport = this._transport;
      const relatedTaskId = request.params?._meta?.[RELATED_TASK_META_KEY]?.taskId;
      const sessionId = capturedTransport?.sessionId;
      const store = this._taskStore;
      let relatedTaskFound = true;
      let relatedTaskLookup;
      if (relatedTaskId && store && this._taskMessageQueue && sessionId !== undefined) {
        relatedTaskFound = false;
        relatedTaskLookup = (async () => {
          if (!await store.getTask(relatedTaskId, sessionId)) {
            throw new McpError(ErrorCode.InvalidParams, `Task not found: ${relatedTaskId}`);
          }
          relatedTaskFound = true;
        })();
      }
      if (handler === undefined) {
        const errorResponse = {
          jsonrpc: "2.0",
          id: request.id,
          error: {
            code: ErrorCode.MethodNotFound,
            message: "Method not found"
          }
        };
        if (relatedTaskId && relatedTaskLookup) {
          const queuedError = { type: "error", message: errorResponse, timestamp: Date.now() };
          relatedTaskLookup.then(() => this._enqueueTaskMessage(relatedTaskId, queuedError, sessionId), () => capturedTransport?.send(errorResponse)).catch((error62) => this._onerror(new Error(`Failed to send an error response: ${error62}`)));
        } else if (relatedTaskId && this._taskMessageQueue) {
          this._enqueueTaskMessage(relatedTaskId, {
            type: "error",
            message: errorResponse,
            timestamp: Date.now()
          }, capturedTransport?.sessionId).catch((error62) => this._onerror(new Error(`Failed to enqueue error response: ${error62}`)));
        } else {
          capturedTransport?.send(errorResponse).catch((error62) => this._onerror(new Error(`Failed to send an error response: ${error62}`)));
        }
        return;
      }
      const abortController = new AbortController;
      this._requestHandlerAbortControllers.set(request.id, abortController);
      const taskCreationParams = isTaskAugmentedRequestParams(request.params) ? request.params.task : undefined;
      const taskStore = this._taskStore ? this.requestTaskStore(request, capturedTransport?.sessionId) : undefined;
      const fullExtra = {
        signal: abortController.signal,
        sessionId: capturedTransport?.sessionId,
        _meta: request.params?._meta,
        sendNotification: async (notification) => {
          if (abortController.signal.aborted)
            return;
          const notificationOptions = { relatedRequestId: request.id };
          if (relatedTaskId) {
            notificationOptions.relatedTask = { taskId: relatedTaskId };
          }
          await this.notification(notification, notificationOptions);
        },
        sendRequest: async (r, resultSchema, options) => {
          if (abortController.signal.aborted) {
            throw new McpError(ErrorCode.ConnectionClosed, "Request was cancelled");
          }
          const requestOptions = { ...options, relatedRequestId: request.id };
          if (relatedTaskId && !requestOptions.relatedTask) {
            requestOptions.relatedTask = { taskId: relatedTaskId };
          }
          const effectiveTaskId = requestOptions.relatedTask?.taskId ?? relatedTaskId;
          if (effectiveTaskId && taskStore) {
            await taskStore.updateTaskStatus(effectiveTaskId, "input_required");
          }
          return await this.request(r, resultSchema, requestOptions);
        },
        authInfo: extra?.authInfo,
        requestId: request.id,
        requestInfo: extra?.requestInfo,
        taskId: relatedTaskId,
        taskStore,
        taskRequestedTtl: taskCreationParams?.ttl,
        closeSSEStream: extra?.closeSSEStream,
        closeStandaloneSSEStream: extra?.closeStandaloneSSEStream
      };
      (relatedTaskLookup ?? Promise.resolve()).then(() => {
        if (relatedTaskLookup && abortController.signal.aborted) {
          throw new McpError(ErrorCode.ConnectionClosed, "Request was cancelled");
        }
        if (taskCreationParams) {
          this.assertTaskHandlerCapability(request.method);
        }
      }).then(() => handler(request, fullExtra)).then(async (result) => {
        if (abortController.signal.aborted) {
          return;
        }
        const response = {
          result,
          jsonrpc: "2.0",
          id: request.id
        };
        if (relatedTaskId && this._taskMessageQueue) {
          await this._enqueueTaskMessage(relatedTaskId, {
            type: "response",
            message: response,
            timestamp: Date.now()
          }, capturedTransport?.sessionId);
        } else {
          await capturedTransport?.send(response);
        }
      }, async (error62) => {
        if (abortController.signal.aborted) {
          return;
        }
        const errorResponse = {
          jsonrpc: "2.0",
          id: request.id,
          error: {
            code: Number.isSafeInteger(error62["code"]) ? error62["code"] : ErrorCode.InternalError,
            message: error62.message ?? "Internal error",
            ...error62["data"] !== undefined && { data: error62["data"] }
          }
        };
        if (relatedTaskId && this._taskMessageQueue && relatedTaskFound) {
          await this._enqueueTaskMessage(relatedTaskId, {
            type: "error",
            message: errorResponse,
            timestamp: Date.now()
          }, capturedTransport?.sessionId);
        } else {
          await capturedTransport?.send(errorResponse);
        }
      }).catch((error62) => this._onerror(new Error(`Failed to send response: ${error62}`))).finally(() => {
        if (this._requestHandlerAbortControllers.get(request.id) === abortController) {
          this._requestHandlerAbortControllers.delete(request.id);
        }
      });
    }
    _onprogress(notification) {
      const { progressToken, ...params } = notification.params;
      const messageId = Number(progressToken);
      const handler = this._progressHandlers.get(messageId);
      if (!handler) {
        this._onerror(new Error(`Received a progress notification for an unknown token: ${JSON.stringify(notification)}`));
        return;
      }
      const responseHandler = this._responseHandlers.get(messageId);
      const timeoutInfo = this._timeoutInfo.get(messageId);
      if (timeoutInfo && responseHandler && timeoutInfo.resetTimeoutOnProgress) {
        try {
          this._resetTimeout(messageId);
        } catch (error62) {
          this._responseHandlers.delete(messageId);
          this._progressHandlers.delete(messageId);
          this._cleanupTimeout(messageId);
          responseHandler(error62);
          return;
        }
      }
      handler(params);
    }
    _onresponse(response) {
      const messageId = Number(response.id);
      const resolver = this._requestResolvers.get(messageId);
      if (resolver) {
        this._requestResolvers.delete(messageId);
        if (isJSONRPCResultResponse(response)) {
          resolver(response);
        } else {
          const error62 = new McpError(response.error.code, response.error.message, response.error.data);
          resolver(error62);
        }
        return;
      }
      const handler = this._responseHandlers.get(messageId);
      if (handler === undefined) {
        this._onerror(new Error(`Received a response for an unknown message ID: ${JSON.stringify(response)}`));
        return;
      }
      this._responseHandlers.delete(messageId);
      this._cleanupTimeout(messageId);
      let isTaskResponse = false;
      if (isJSONRPCResultResponse(response) && response.result && typeof response.result === "object") {
        const result = response.result;
        if (result.task && typeof result.task === "object") {
          const task = result.task;
          if (typeof task.taskId === "string") {
            isTaskResponse = true;
            this._taskProgressTokens.set(task.taskId, messageId);
          }
        }
      }
      if (!isTaskResponse) {
        this._progressHandlers.delete(messageId);
      }
      if (isJSONRPCResultResponse(response)) {
        handler(response);
      } else {
        const error62 = McpError.fromError(response.error.code, response.error.message, response.error.data);
        handler(error62);
      }
    }
    get transport() {
      return this._transport;
    }
    async close() {
      await this._transport?.close();
    }
    async* requestStream(request, resultSchema, options) {
      const { task } = options ?? {};
      if (!task) {
        try {
          const result = await this.request(request, resultSchema, options);
          yield { type: "result", result };
        } catch (error62) {
          yield {
            type: "error",
            error: error62 instanceof McpError ? error62 : new McpError(ErrorCode.InternalError, String(error62))
          };
        }
        return;
      }
      let taskId;
      try {
        const createResult = await this.request(request, CreateTaskResultSchema, options);
        if (createResult.task) {
          taskId = createResult.task.taskId;
          yield { type: "taskCreated", task: createResult.task };
        } else {
          throw new McpError(ErrorCode.InternalError, "Task creation did not return a task");
        }
        while (true) {
          const task2 = await this.getTask({ taskId }, options);
          yield { type: "taskStatus", task: task2 };
          if (isTerminal(task2.status)) {
            if (task2.status === "completed") {
              const result = await this.getTaskResult({ taskId }, resultSchema, options);
              yield { type: "result", result };
            } else if (task2.status === "failed") {
              yield {
                type: "error",
                error: new McpError(ErrorCode.InternalError, `Task ${taskId} failed`)
              };
            } else if (task2.status === "cancelled") {
              yield {
                type: "error",
                error: new McpError(ErrorCode.InternalError, `Task ${taskId} was cancelled`)
              };
            }
            return;
          }
          if (task2.status === "input_required") {
            const result = await this.getTaskResult({ taskId }, resultSchema, options);
            yield { type: "result", result };
            return;
          }
          const pollInterval = task2.pollInterval ?? this._options?.defaultTaskPollInterval ?? 1000;
          await new Promise((resolve) => setTimeout(resolve, pollInterval));
          options?.signal?.throwIfAborted();
        }
      } catch (error62) {
        yield {
          type: "error",
          error: error62 instanceof McpError ? error62 : new McpError(ErrorCode.InternalError, String(error62))
        };
      }
    }
    request(request, resultSchema, options) {
      const { relatedRequestId, resumptionToken, onresumptiontoken, task, relatedTask } = options ?? {};
      return new Promise((resolve, reject) => {
        const earlyReject = (error62) => {
          reject(error62);
        };
        if (!this._transport) {
          earlyReject(new Error("Not connected"));
          return;
        }
        if (this._options?.enforceStrictCapabilities === true) {
          try {
            this.assertCapabilityForMethod(request.method);
            if (task) {
              this.assertTaskCapability(request.method);
            }
          } catch (e) {
            earlyReject(e);
            return;
          }
        }
        options?.signal?.throwIfAborted();
        const messageId = this._requestMessageId++;
        const jsonrpcRequest = {
          ...request,
          jsonrpc: "2.0",
          id: messageId
        };
        if (options?.onprogress) {
          this._progressHandlers.set(messageId, options.onprogress);
          jsonrpcRequest.params = {
            ...request.params,
            _meta: {
              ...request.params?._meta || {},
              progressToken: messageId
            }
          };
        }
        if (task) {
          jsonrpcRequest.params = {
            ...jsonrpcRequest.params,
            task
          };
        }
        if (relatedTask) {
          jsonrpcRequest.params = {
            ...jsonrpcRequest.params,
            _meta: {
              ...jsonrpcRequest.params?._meta || {},
              [RELATED_TASK_META_KEY]: relatedTask
            }
          };
        }
        const cancel = (reason) => {
          this._responseHandlers.delete(messageId);
          this._progressHandlers.delete(messageId);
          this._cleanupTimeout(messageId);
          this._transport?.send({
            jsonrpc: "2.0",
            method: "notifications/cancelled",
            params: {
              requestId: messageId,
              reason: String(reason)
            }
          }, { relatedRequestId, resumptionToken, onresumptiontoken }).catch((error63) => this._onerror(new Error(`Failed to send cancellation: ${error63}`)));
          const error62 = reason instanceof McpError ? reason : new McpError(ErrorCode.RequestTimeout, String(reason));
          reject(error62);
        };
        this._responseHandlers.set(messageId, (response) => {
          if (options?.signal?.aborted) {
            return;
          }
          if (response instanceof Error) {
            return reject(response);
          }
          try {
            const parseResult = safeParse3(resultSchema, response.result);
            if (!parseResult.success) {
              reject(parseResult.error);
            } else {
              resolve(parseResult.data);
            }
          } catch (error62) {
            reject(error62);
          }
        });
        options?.signal?.addEventListener("abort", () => {
          cancel(options?.signal?.reason);
        });
        const timeout = options?.timeout ?? DEFAULT_REQUEST_TIMEOUT_MSEC;
        const timeoutHandler = () => cancel(McpError.fromError(ErrorCode.RequestTimeout, "Request timed out", { timeout }));
        this._setupTimeout(messageId, timeout, options?.maxTotalTimeout, timeoutHandler, options?.resetTimeoutOnProgress ?? false);
        const relatedTaskId = relatedTask?.taskId;
        if (relatedTaskId) {
          const responseResolver = (response) => {
            const handler = this._responseHandlers.get(messageId);
            if (handler) {
              handler(response);
            } else {
              this._onerror(new Error(`Response handler missing for side-channeled request ${messageId}`));
            }
          };
          this._requestResolvers.set(messageId, responseResolver);
          this._enqueueTaskMessage(relatedTaskId, {
            type: "request",
            message: jsonrpcRequest,
            timestamp: Date.now()
          }).catch((error62) => {
            this._cleanupTimeout(messageId);
            reject(error62);
          });
        } else {
          this._transport.send(jsonrpcRequest, { relatedRequestId, resumptionToken, onresumptiontoken }).catch((error62) => {
            this._cleanupTimeout(messageId);
            reject(error62);
          });
        }
      });
    }
    async getTask(params, options) {
      return this.request({ method: "tasks/get", params }, GetTaskResultSchema, options);
    }
    async getTaskResult(params, resultSchema, options) {
      return this.request({ method: "tasks/result", params }, resultSchema, options);
    }
    async listTasks(params, options) {
      return this.request({ method: "tasks/list", params }, ListTasksResultSchema, options);
    }
    async cancelTask(params, options) {
      return this.request({ method: "tasks/cancel", params }, CancelTaskResultSchema, options);
    }
    async notification(notification, options) {
      if (!this._transport) {
        throw new Error("Not connected");
      }
      this.assertNotificationCapability(notification.method);
      const relatedTaskId = options?.relatedTask?.taskId;
      if (relatedTaskId) {
        const jsonrpcNotification2 = {
          ...notification,
          jsonrpc: "2.0",
          params: {
            ...notification.params,
            _meta: {
              ...notification.params?._meta || {},
              [RELATED_TASK_META_KEY]: options.relatedTask
            }
          }
        };
        await this._enqueueTaskMessage(relatedTaskId, {
          type: "notification",
          message: jsonrpcNotification2,
          timestamp: Date.now()
        });
        return;
      }
      const debouncedMethods = this._options?.debouncedNotificationMethods ?? [];
      const canDebounce = debouncedMethods.includes(notification.method) && !notification.params && !options?.relatedRequestId && !options?.relatedTask;
      if (canDebounce) {
        if (this._pendingDebouncedNotifications.has(notification.method)) {
          return;
        }
        this._pendingDebouncedNotifications.add(notification.method);
        Promise.resolve().then(() => {
          this._pendingDebouncedNotifications.delete(notification.method);
          if (!this._transport) {
            return;
          }
          let jsonrpcNotification2 = {
            ...notification,
            jsonrpc: "2.0"
          };
          if (options?.relatedTask) {
            jsonrpcNotification2 = {
              ...jsonrpcNotification2,
              params: {
                ...jsonrpcNotification2.params,
                _meta: {
                  ...jsonrpcNotification2.params?._meta || {},
                  [RELATED_TASK_META_KEY]: options.relatedTask
                }
              }
            };
          }
          this._transport?.send(jsonrpcNotification2, options).catch((error62) => this._onerror(error62));
        });
        return;
      }
      let jsonrpcNotification = {
        ...notification,
        jsonrpc: "2.0"
      };
      if (options?.relatedTask) {
        jsonrpcNotification = {
          ...jsonrpcNotification,
          params: {
            ...jsonrpcNotification.params,
            _meta: {
              ...jsonrpcNotification.params?._meta || {},
              [RELATED_TASK_META_KEY]: options.relatedTask
            }
          }
        };
      }
      await this._transport.send(jsonrpcNotification, options);
    }
    setRequestHandler(requestSchema, handler) {
      const method = getMethodLiteral(requestSchema);
      this.assertRequestHandlerCapability(method);
      this._requestHandlers.set(method, (request, extra) => {
        const parsed = parseWithCompat(requestSchema, request);
        return Promise.resolve(handler(parsed, extra));
      });
    }
    removeRequestHandler(method) {
      this._requestHandlers.delete(method);
    }
    assertCanSetRequestHandler(method) {
      if (this._requestHandlers.has(method)) {
        throw new Error(`A request handler for ${method} already exists, which would be overridden`);
      }
    }
    setNotificationHandler(notificationSchema, handler) {
      const method = getMethodLiteral(notificationSchema);
      this._notificationHandlers.set(method, (notification) => {
        const parsed = parseWithCompat(notificationSchema, notification);
        return Promise.resolve(handler(parsed));
      });
    }
    removeNotificationHandler(method) {
      this._notificationHandlers.delete(method);
    }
    _cleanupTaskProgressHandler(taskId) {
      const progressToken = this._taskProgressTokens.get(taskId);
      if (progressToken !== undefined) {
        this._progressHandlers.delete(progressToken);
        this._taskProgressTokens.delete(taskId);
      }
    }
    async _enqueueTaskMessage(taskId, message, sessionId) {
      if (!this._taskStore || !this._taskMessageQueue) {
        throw new Error("Cannot enqueue task message: taskStore and taskMessageQueue are not configured");
      }
      const maxQueueSize = this._options?.maxTaskQueueSize;
      await this._taskMessageQueue.enqueue(taskId, message, sessionId ?? this._transport?.sessionId, maxQueueSize);
    }
    async _clearTaskQueue(taskId, sessionId) {
      if (this._taskMessageQueue) {
        const messages = await this._taskMessageQueue.dequeueAll(taskId, sessionId);
        for (const message of messages) {
          if (message.type === "request" && isJSONRPCRequest(message.message)) {
            const requestId = message.message.id;
            const resolver = this._requestResolvers.get(requestId);
            if (resolver) {
              resolver(new McpError(ErrorCode.InternalError, "Task cancelled or completed"));
              this._requestResolvers.delete(requestId);
            } else {
              this._onerror(new Error(`Resolver missing for request ${requestId} during task ${taskId} cleanup`));
            }
          }
        }
      }
    }
    async _waitForTaskUpdate(taskId, signal, sessionId) {
      let interval = this._options?.defaultTaskPollInterval ?? 1000;
      try {
        const task = await this._taskStore?.getTask(taskId, sessionId);
        if (task?.pollInterval) {
          interval = task.pollInterval;
        }
      } catch {}
      return new Promise((resolve, reject) => {
        if (signal.aborted) {
          reject(new McpError(ErrorCode.InvalidRequest, "Request cancelled"));
          return;
        }
        const timeoutId = setTimeout(resolve, interval);
        signal.addEventListener("abort", () => {
          clearTimeout(timeoutId);
          reject(new McpError(ErrorCode.InvalidRequest, "Request cancelled"));
        }, { once: true });
      });
    }
    requestTaskStore(request, sessionId) {
      const taskStore = this._taskStore;
      if (!taskStore) {
        throw new Error("No task store configured");
      }
      return {
        createTask: async (taskParams) => {
          if (!request) {
            throw new Error("No request provided");
          }
          return await taskStore.createTask(taskParams, request.id, {
            method: request.method,
            params: request.params
          }, sessionId);
        },
        getTask: async (taskId) => {
          const task = await taskStore.getTask(taskId, sessionId);
          if (!task) {
            throw new McpError(ErrorCode.InvalidParams, "Failed to retrieve task: Task not found");
          }
          return task;
        },
        storeTaskResult: async (taskId, status, result) => {
          await taskStore.storeTaskResult(taskId, status, result, sessionId);
          const task = await taskStore.getTask(taskId, sessionId);
          if (task) {
            const notification = TaskStatusNotificationSchema.parse({
              method: "notifications/tasks/status",
              params: task
            });
            await this.notification(notification);
            if (isTerminal(task.status)) {
              this._cleanupTaskProgressHandler(taskId);
            }
          }
        },
        getTaskResult: (taskId) => {
          return taskStore.getTaskResult(taskId, sessionId);
        },
        updateTaskStatus: async (taskId, status, statusMessage) => {
          const task = await taskStore.getTask(taskId, sessionId);
          if (!task) {
            throw new McpError(ErrorCode.InvalidParams, `Task "${taskId}" not found - it may have been cleaned up`);
          }
          if (isTerminal(task.status)) {
            throw new McpError(ErrorCode.InvalidParams, `Cannot update task "${taskId}" from terminal status "${task.status}" to "${status}". Terminal states (completed, failed, cancelled) cannot transition to other states.`);
          }
          await taskStore.updateTaskStatus(taskId, status, statusMessage, sessionId);
          const updatedTask = await taskStore.getTask(taskId, sessionId);
          if (updatedTask) {
            const notification = TaskStatusNotificationSchema.parse({
              method: "notifications/tasks/status",
              params: updatedTask
            });
            await this.notification(notification);
            if (isTerminal(updatedTask.status)) {
              this._cleanupTaskProgressHandler(taskId);
            }
          }
        },
        listTasks: (cursor) => {
          return taskStore.listTasks(cursor, sessionId);
        }
      };
    }
  }
  function isPlainObject2(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }
  function mergeCapabilities(base, additional) {
    const result = { ...base };
    for (const key in additional) {
      const k = key;
      const addValue = additional[k];
      if (addValue === undefined)
        continue;
      const baseValue = result[k];
      if (isPlainObject2(baseValue) && isPlainObject2(addValue)) {
        result[k] = { ...baseValue, ...addValue };
      } else {
        result[k] = addValue;
      }
    }
    return result;
  }

  // node_modules/@modelcontextprotocol/ext-apps/dist/src/app-bridge.js
  init_v4();
  init_v4();
  var ZQ = ((X) => "function" < "u" ? __require : typeof Proxy < "u" ? new Proxy(X, { get: (Y, Z) => ("function" < "u" ? __require : Y)[Z] }) : X)(function(X) {
    if ("function" < "u")
      return __require.apply(this, arguments);
    throw Error('Dynamic require of "' + X + '" is not supported');
  });

  class _ extends Protocol {
    _registeredMethods = new Set;
    _eventSlots = new Map;
    onEventDispatch(X, Y) {}
    _ensureEventSlot(X) {
      let Y = this._eventSlots.get(X);
      if (!Y) {
        let Z = this.eventSchemas[X];
        if (!Z)
          throw Error(`Unknown event: ${String(X)}`);
        Y = { listeners: [] }, this._eventSlots.set(X, Y);
        let $ = Z.shape.method.value;
        this._registeredMethods.add($);
        let J = Y;
        super.setNotificationHandler(Z, (K) => {
          let D = K.params;
          this.onEventDispatch(X, D), J.onHandler?.(D);
          for (let G of [...J.listeners])
            G(D);
        });
      }
      return Y;
    }
    setEventHandler(X, Y) {
      let Z = this._ensureEventSlot(X);
      if (Z.onHandler && Y)
        console.warn(`[MCP Apps] on${String(X)} handler replaced. Use addEventListener("${String(X)}", …) to add multiple listeners without replacing.`);
      Z.onHandler = Y;
    }
    getEventHandler(X) {
      return this._eventSlots.get(X)?.onHandler;
    }
    addEventListener(X, Y) {
      this._ensureEventSlot(X).listeners.push(Y);
    }
    removeEventListener(X, Y) {
      let Z = this._eventSlots.get(X);
      if (!Z)
        return;
      let $ = Z.listeners.indexOf(Y);
      if ($ !== -1)
        Z.listeners.splice($, 1);
    }
    setRequestHandler = (X, Y) => {
      this._assertMethodNotRegistered(X, "setRequestHandler"), super.setRequestHandler(X, Y);
    };
    setNotificationHandler = (X, Y) => {
      this._assertMethodNotRegistered(X, "setNotificationHandler"), super.setNotificationHandler(X, Y);
    };
    warnIfRequestHandlerReplaced(X, Y, Z) {
      if (Y && Z)
        console.warn(`[MCP Apps] ${X} handler replaced. Previous handler will no longer be called.`);
    }
    replaceRequestHandler = (X, Y) => {
      let Z = X.shape.method.value;
      this._registeredMethods.add(Z), super.setRequestHandler(X, Y);
    };
    _assertMethodNotRegistered(X, Y) {
      let Z = X.shape.method.value;
      if (this._registeredMethods.has(Z))
        throw Error(`Handler for "${Z}" already registered (via ${Y}). Use addEventListener() to attach multiple listeners, or the on* setter for replace semantics.`);
      this._registeredMethods.add(Z);
    }
  }
  var j = "2026-01-26";
  var V = "ui/notifications/tool-input-partial";
  var r = exports_external.union([exports_external.literal("light"), exports_external.literal("dark")]).describe("Color theme preference for the host environment.");
  var B = exports_external.union([exports_external.literal("inline"), exports_external.literal("fullscreen"), exports_external.literal("pip")]).describe("Display mode for UI presentation.");
  var HQ = exports_external.union([exports_external.literal("--color-background-primary"), exports_external.literal("--color-background-secondary"), exports_external.literal("--color-background-tertiary"), exports_external.literal("--color-background-inverse"), exports_external.literal("--color-background-ghost"), exports_external.literal("--color-background-info"), exports_external.literal("--color-background-danger"), exports_external.literal("--color-background-success"), exports_external.literal("--color-background-warning"), exports_external.literal("--color-background-disabled"), exports_external.literal("--color-text-primary"), exports_external.literal("--color-text-secondary"), exports_external.literal("--color-text-tertiary"), exports_external.literal("--color-text-inverse"), exports_external.literal("--color-text-ghost"), exports_external.literal("--color-text-info"), exports_external.literal("--color-text-danger"), exports_external.literal("--color-text-success"), exports_external.literal("--color-text-warning"), exports_external.literal("--color-text-disabled"), exports_external.literal("--color-border-primary"), exports_external.literal("--color-border-secondary"), exports_external.literal("--color-border-tertiary"), exports_external.literal("--color-border-inverse"), exports_external.literal("--color-border-ghost"), exports_external.literal("--color-border-info"), exports_external.literal("--color-border-danger"), exports_external.literal("--color-border-success"), exports_external.literal("--color-border-warning"), exports_external.literal("--color-border-disabled"), exports_external.literal("--color-ring-primary"), exports_external.literal("--color-ring-secondary"), exports_external.literal("--color-ring-inverse"), exports_external.literal("--color-ring-info"), exports_external.literal("--color-ring-danger"), exports_external.literal("--color-ring-success"), exports_external.literal("--color-ring-warning"), exports_external.literal("--font-sans"), exports_external.literal("--font-mono"), exports_external.literal("--font-weight-normal"), exports_external.literal("--font-weight-medium"), exports_external.literal("--font-weight-semibold"), exports_external.literal("--font-weight-bold"), exports_external.literal("--font-text-xs-size"), exports_external.literal("--font-text-sm-size"), exports_external.literal("--font-text-md-size"), exports_external.literal("--font-text-lg-size"), exports_external.literal("--font-heading-xs-size"), exports_external.literal("--font-heading-sm-size"), exports_external.literal("--font-heading-md-size"), exports_external.literal("--font-heading-lg-size"), exports_external.literal("--font-heading-xl-size"), exports_external.literal("--font-heading-2xl-size"), exports_external.literal("--font-heading-3xl-size"), exports_external.literal("--font-text-xs-line-height"), exports_external.literal("--font-text-sm-line-height"), exports_external.literal("--font-text-md-line-height"), exports_external.literal("--font-text-lg-line-height"), exports_external.literal("--font-heading-xs-line-height"), exports_external.literal("--font-heading-sm-line-height"), exports_external.literal("--font-heading-md-line-height"), exports_external.literal("--font-heading-lg-line-height"), exports_external.literal("--font-heading-xl-line-height"), exports_external.literal("--font-heading-2xl-line-height"), exports_external.literal("--font-heading-3xl-line-height"), exports_external.literal("--border-radius-xs"), exports_external.literal("--border-radius-sm"), exports_external.literal("--border-radius-md"), exports_external.literal("--border-radius-lg"), exports_external.literal("--border-radius-xl"), exports_external.literal("--border-radius-full"), exports_external.literal("--border-width-regular"), exports_external.literal("--shadow-hairline"), exports_external.literal("--shadow-sm"), exports_external.literal("--shadow-md"), exports_external.literal("--shadow-lg")]).describe("CSS variable keys available to MCP apps for theming.");
  var RQ = exports_external.record(HQ.describe(`Style variables for theming MCP apps.

Individual style keys are optional - hosts may provide any subset of these values.
Values are strings containing CSS values (colors, sizes, font stacks, etc.).

Note: This type uses \`Record<K, string | undefined>\` rather than \`Partial<Record<K, string>>\`
for compatibility with Zod schema generation. Both are functionally equivalent for validation.`), exports_external.union([exports_external.string(), exports_external.undefined()]).describe(`Style variables for theming MCP apps.

Individual style keys are optional - hosts may provide any subset of these values.
Values are strings containing CSS values (colors, sizes, font stacks, etc.).

Note: This type uses \`Record<K, string | undefined>\` rather than \`Partial<Record<K, string>>\`
for compatibility with Zod schema generation. Both are functionally equivalent for validation.`)).describe(`Style variables for theming MCP apps.

Individual style keys are optional - hosts may provide any subset of these values.
Values are strings containing CSS values (colors, sizes, font stacks, etc.).

Note: This type uses \`Record<K, string | undefined>\` rather than \`Partial<Record<K, string>>\`
for compatibility with Zod schema generation. Both are functionally equivalent for validation.`);
  var L = exports_external.object({ method: exports_external.literal("ui/open-link"), params: exports_external.object({ url: exports_external.string().describe("URL to open in the host's browser") }) });
  var P = exports_external.object({ isError: exports_external.boolean().optional().describe("True if the host failed to open the URL (e.g., due to security policy).") }).passthrough();
  var A = exports_external.object({ isError: exports_external.boolean().optional().describe("True if the download failed (e.g., user cancelled or host denied).") }).passthrough();
  var U = exports_external.object({ isError: exports_external.boolean().optional().describe("True if the host rejected or failed to deliver the message.") }).passthrough();
  var w = exports_external.object({ method: exports_external.literal("ui/notifications/sandbox-proxy-ready"), params: exports_external.object({}) });
  var O = exports_external.object({ connectDomains: exports_external.array(exports_external.string()).optional().describe(`Origins for network requests (fetch/XHR/WebSocket).

- Maps to CSP \`connect-src\` directive
- Empty or omitted → no network connections (secure default)`), resourceDomains: exports_external.array(exports_external.string()).optional().describe("Origins for static resources (images, scripts, stylesheets, fonts, media).\n\n- Maps to CSP `img-src`, `script-src`, `style-src`, `font-src`, `media-src` directives\n- Wildcard subdomains supported: `https://*.example.com`\n- Empty or omitted → no network resources (secure default)"), frameDomains: exports_external.array(exports_external.string()).optional().describe("Origins for nested iframes.\n\n- Maps to CSP `frame-src` directive\n- Empty or omitted → no nested iframes allowed (`frame-src 'none'`)"), baseUriDomains: exports_external.array(exports_external.string()).optional().describe("Allowed base URIs for the document.\n\n- Maps to CSP `base-uri` directive\n- Empty or omitted → only same origin allowed (`base-uri 'self'`)") });
  var z2 = exports_external.object({ camera: exports_external.object({}).optional().describe("Request camera access.\n\nMaps to Permission Policy `camera` feature."), microphone: exports_external.object({}).optional().describe("Request microphone access.\n\nMaps to Permission Policy `microphone` feature."), geolocation: exports_external.object({}).optional().describe("Request geolocation access.\n\nMaps to Permission Policy `geolocation` feature."), clipboardWrite: exports_external.object({}).optional().describe("Request clipboard write access.\n\nMaps to Permission Policy `clipboard-write` feature.") });
  var H = exports_external.object({ method: exports_external.literal("ui/notifications/size-changed"), params: exports_external.object({ width: exports_external.number().optional().describe("New width in pixels."), height: exports_external.number().optional().describe("New height in pixels.") }) });
  var R = exports_external.object({ method: exports_external.literal("ui/notifications/tool-input"), params: exports_external.object({ arguments: exports_external.record(exports_external.string(), exports_external.unknown().describe("Complete tool call arguments as key-value pairs.")).optional().describe("Complete tool call arguments as key-value pairs.") }) });
  var T = exports_external.object({ method: exports_external.literal("ui/notifications/tool-input-partial"), params: exports_external.object({ arguments: exports_external.record(exports_external.string(), exports_external.unknown().describe("Partial tool call arguments (incomplete, may change).")).optional().describe("Partial tool call arguments (incomplete, may change).") }) });
  var M = exports_external.object({ method: exports_external.literal("ui/notifications/tool-cancelled"), params: exports_external.object({ reason: exports_external.string().optional().describe('Optional reason for the cancellation (e.g., "user action", "timeout").') }) });
  var o = exports_external.object({ fonts: exports_external.string().optional() });
  var s = exports_external.object({ variables: RQ.optional().describe("CSS variables for theming the app."), css: o.optional().describe("CSS blocks that apps can inject.") });
  var C = exports_external.object({ method: exports_external.literal("ui/resource-teardown"), params: exports_external.object({}) });
  var S = exports_external.record(exports_external.string(), exports_external.unknown());
  var F = exports_external.object({ text: exports_external.object({}).optional().describe("Host supports text content blocks."), image: exports_external.object({}).optional().describe("Host supports image content blocks."), audio: exports_external.object({}).optional().describe("Host supports audio content blocks."), resource: exports_external.object({}).optional().describe("Host supports resource content blocks."), resourceLink: exports_external.object({}).optional().describe("Host supports resource link content blocks."), structuredContent: exports_external.object({}).optional().describe("Host supports structured content.") });
  var q = exports_external.object({ method: exports_external.literal("ui/notifications/request-teardown"), params: exports_external.object({}).optional() });
  var t = exports_external.object({ experimental: exports_external.record(exports_external.string(), exports_external.record(exports_external.string(), exports_external.any()).describe("Experimental features keyed by identifier.")).optional().describe("Experimental features keyed by identifier."), openLinks: exports_external.object({}).optional().describe("Host supports opening external URLs."), downloadFile: exports_external.object({}).optional().describe("Host supports file downloads via ui/download-file."), serverTools: exports_external.object({ listChanged: exports_external.boolean().optional().describe("Host supports tools/list_changed notifications.") }).optional().describe("Host can proxy tool calls to the MCP server."), serverResources: exports_external.object({ listChanged: exports_external.boolean().optional().describe("Host supports resources/list_changed notifications.") }).optional().describe("Host can proxy resource reads to the MCP server."), logging: exports_external.object({}).optional().describe("Host accepts log messages."), sandbox: exports_external.object({ permissions: z2.optional().describe("Permissions granted by the host (camera, microphone, geolocation)."), csp: O.optional().describe("CSP domains approved by the host.") }).optional().describe("Sandbox configuration applied by the host."), updateModelContext: F.optional().describe("Host accepts context updates (ui/update-model-context) to be included in the model's context for future turns."), message: F.optional().describe("Host supports receiving content messages (ui/message) from the view."), sampling: exports_external.object({ tools: exports_external.object({}).optional().describe("Host supports tool use via `tools` and `toolChoice` parameters.") }).optional().describe("Host supports LLM sampling (sampling/createMessage) from the view.\nMirrors the MCP `ClientCapabilities.sampling` shape so hosts can pass it through.") });
  var a = exports_external.object({ experimental: exports_external.record(exports_external.string(), exports_external.record(exports_external.string(), exports_external.any()).describe("Experimental features keyed by identifier.")).optional().describe("Experimental features keyed by identifier."), tools: exports_external.object({ listChanged: exports_external.boolean().optional().describe("App supports tools/list_changed notifications.") }).optional().describe("App exposes MCP-style tools that the host can call."), availableDisplayModes: exports_external.array(B).optional().describe("Display modes the app supports.") });
  var y = exports_external.object({ method: exports_external.literal("ui/notifications/initialized"), params: exports_external.object({}).optional() });
  var TQ = exports_external.object({ csp: O.optional().describe("Content Security Policy configuration for UI resources."), permissions: z2.optional().describe("Sandbox permissions requested by the UI resource."), domain: exports_external.string().optional().describe(`Dedicated origin for view sandbox.

Useful when views need stable, dedicated origins for OAuth callbacks, CORS policies, or API key allowlists.

**Host-dependent:** The format and validation rules for this field are determined by each host. Servers MUST consult host-specific documentation for the expected domain format. Common patterns include:
- Hash-based subdomains (e.g., \`{hash}.claudemcpcontent.com\`)
- URL-derived subdomains (e.g., \`www-example-com.oaiusercontent.com\`)

If omitted, host uses default sandbox origin (typically per-conversation).`), prefersBorder: exports_external.boolean().optional().describe(`Visual boundary preference - true if view prefers a visible border.

Boolean requesting whether a visible border and background is provided by the host. Specifying an explicit value for this is recommended because hosts' defaults may vary.

- \`true\`: request visible border + background
- \`false\`: request no visible border + background
- omitted: host decides border`) });
  var I = exports_external.object({ method: exports_external.literal("ui/request-display-mode"), params: exports_external.object({ mode: B.describe("The display mode being requested.") }) });
  var g = exports_external.object({ mode: B.describe("The display mode that was actually set. May differ from requested if not supported.") }).passthrough();
  var e = exports_external.union([exports_external.literal("model"), exports_external.literal("app")]).describe("Tool visibility scope - who can access the tool.");
  var MQ = exports_external.object({ resourceUri: exports_external.string().optional(), visibility: exports_external.array(e).optional().describe(`Who can access this tool. Default: ["model", "app"]
- "model": Tool visible to and callable by the agent
- "app": Tool callable by the app from this server only`), csp: exports_external.never().optional(), permissions: exports_external.never().optional() });
  var OX = exports_external.object({ mimeTypes: exports_external.array(exports_external.string()).optional().describe('Array of supported MIME types for UI resources.\nMust include `"text/html;profile=mcp-app"` for MCP Apps support.') });
  var f = exports_external.object({ method: exports_external.literal("ui/download-file"), params: exports_external.object({ contents: exports_external.array(exports_external.union([EmbeddedResourceSchema, ResourceLinkSchema])).describe("Resource contents to download — embedded (inline data) or linked (host fetches). Uses standard MCP resource types.") }) });
  var k = exports_external.object({ method: exports_external.literal("ui/message"), params: exports_external.object({ role: exports_external.literal("user").describe('Message role, currently only "user" is supported.'), content: exports_external.array(ContentBlockSchema).describe("Message content blocks (text, image, etc.).") }) });
  var CQ = exports_external.object({ method: exports_external.literal("ui/notifications/sandbox-resource-ready"), params: exports_external.object({ html: exports_external.string().describe("HTML content to load into the inner iframe."), sandbox: exports_external.string().optional().describe("Optional override for the inner iframe's sandbox attribute."), csp: O.optional().describe("CSP configuration from resource metadata."), permissions: z2.optional().describe("Sandbox permissions from resource metadata.") }) });
  var v = exports_external.object({ method: exports_external.literal("ui/notifications/tool-result"), params: CallToolResultSchema.describe("Standard MCP tool execution result.") });
  var x = exports_external.object({ toolInfo: exports_external.object({ id: RequestIdSchema.optional().describe("JSON-RPC id of the tools/call request."), tool: ToolSchema.describe("Tool definition including name, inputSchema, etc.") }).optional().describe("Metadata of the tool call that instantiated this App."), theme: r.optional().describe("Current color theme preference."), styles: s.optional().describe("Style configuration for theming the app."), displayMode: B.optional().describe("How the UI is currently displayed."), availableDisplayModes: exports_external.array(B).optional().describe("Display modes the host supports."), containerDimensions: exports_external.union([exports_external.object({ height: exports_external.number().describe("Fixed container height in pixels.") }), exports_external.object({ maxHeight: exports_external.union([exports_external.number(), exports_external.undefined()]).optional().describe("Maximum container height in pixels.") })]).and(exports_external.union([exports_external.object({ width: exports_external.number().describe("Fixed container width in pixels.") }), exports_external.object({ maxWidth: exports_external.union([exports_external.number(), exports_external.undefined()]).optional().describe("Maximum container width in pixels.") })])).optional().describe(`Container dimensions. Represents the dimensions of the iframe or other
container holding the app. Specify either width or maxWidth, and either height or maxHeight.`), locale: exports_external.string().optional().describe("User's language and region preference in BCP 47 format."), timeZone: exports_external.string().optional().describe("User's timezone in IANA format."), userAgent: exports_external.string().optional().describe("Host application identifier."), platform: exports_external.union([exports_external.literal("web"), exports_external.literal("desktop"), exports_external.literal("mobile")]).optional().describe("Platform type for responsive design decisions."), deviceCapabilities: exports_external.object({ touch: exports_external.boolean().optional().describe("Whether the device supports touch input."), hover: exports_external.boolean().optional().describe("Whether the device supports hover interactions.") }).optional().describe("Device input capabilities."), safeAreaInsets: exports_external.object({ top: exports_external.number().describe("Top safe area inset in pixels."), right: exports_external.number().describe("Right safe area inset in pixels."), bottom: exports_external.number().describe("Bottom safe area inset in pixels."), left: exports_external.number().describe("Left safe area inset in pixels.") }).optional().describe("Mobile safe area boundaries in pixels.") }).passthrough();
  var b = exports_external.object({ method: exports_external.literal("ui/notifications/host-context-changed"), params: x.describe("Partial context update containing only changed fields.") });
  var d = exports_external.object({ method: exports_external.literal("ui/update-model-context"), params: exports_external.object({ content: exports_external.array(ContentBlockSchema).optional().describe("Context content blocks (text, image, etc.)."), structuredContent: exports_external.record(exports_external.string(), exports_external.unknown().describe("Structured content for machine-readable context data.")).optional().describe("Structured content for machine-readable context data.") }) });
  var u = exports_external.object({ method: exports_external.literal("ui/initialize"), params: exports_external.object({ appInfo: ImplementationSchema.describe("App identification (name and version)."), appCapabilities: a.describe("Features and capabilities this app provides."), protocolVersion: exports_external.string().describe("Protocol version this app supports.") }) });
  var h = exports_external.object({ protocolVersion: exports_external.string().describe('Negotiated protocol version string (e.g., "2025-11-21").'), hostInfo: ImplementationSchema.describe("Host application identification and version."), hostCapabilities: t.describe("Features and capabilities provided by the host."), hostContext: x.describe("Rich context about the host environment.") }).passthrough();

  class E {
    eventTarget;
    eventSource;
    messageListener;
    constructor(X = window.parent, Y) {
      this.eventTarget = X;
      this.eventSource = Y;
      this.messageListener = (Z) => {
        if (Y && Z.source !== this.eventSource) {
          console.debug("Ignoring message from unknown source", Z);
          return;
        }
        let $ = JSONRPCMessageSchema.safeParse(Z.data);
        if ($.success)
          console.debug("Parsed message", $.data), this.onmessage?.($.data);
        else if (Z.data?.jsonrpc !== "2.0")
          console.debug("Ignoring non-JSON-RPC message", $.error.message, Z);
        else
          console.error("Failed to parse message", $.error.message, Z), this.onerror?.(Error("Invalid JSON-RPC message received: " + $.error.message));
      };
    }
    async start() {
      window.addEventListener("message", this.messageListener);
    }
    async send(X, Y) {
      if (X.method !== V)
        console.debug("Sending message", X);
      this.eventTarget.postMessage(X, "*");
    }
    async close() {
      window.removeEventListener("message", this.messageListener), this.onclose?.();
    }
    onclose;
    onerror;
    onmessage;
    sessionId;
    setProtocolVersion;
  }
  var qQ = { target: "draft-2020-12" };
  async function m(X, Y) {
    let Z = X["~standard"];
    if (Z.jsonSchema)
      return Z.jsonSchema[Y](qQ);
    if (Z.vendor === "zod") {
      let { z: $ } = await Promise.resolve().then(() => (init_v4(), exports_v4));
      return $.toJSONSchema(X, { io: Y });
    }
    throw Error(`Schema (vendor: ${Z.vendor}) does not implement Standard JSON Schema (~standard.jsonSchema). Use a library that does (zod v4, ArkType, Valibot) or wrap your schema accordingly.`);
  }
  async function p(X, Y, Z = "") {
    let $ = await X["~standard"].validate(Y);
    if ($.issues) {
      let J = $.issues.map((K) => {
        let D = K.path?.map((G) => typeof G === "object" ? G.key : G).join(".");
        return D ? `${D}: ${K.message}` : K.message;
      }).join("; ");
      throw Error(Z + J);
    }
    return $.value;
  }
  class QQ extends _ {
    _appInfo;
    _capabilities;
    options;
    _hostCapabilities;
    _hostInfo;
    _hostContext;
    _registeredTools = {};
    _initializedSent = false;
    _assertInitialized(X) {
      if (this._initializedSent)
        return;
      let Y = `[ext-apps] App.${X}() called before connect() completed the ui/initialize handshake. Await app.connect() before calling this method, or move data loading to an ontoolresult handler.`;
      if (this.options?.strict)
        throw Error(Y);
      console.warn(`${Y}. This will throw in a future release.`);
    }
    eventSchemas = { toolinput: R, toolinputpartial: T, toolresult: v, toolcancelled: M, hostcontextchanged: b };
    static ONE_SHOT_EVENTS = new Set(["toolinput", "toolinputpartial", "toolresult", "toolcancelled"]);
    _everHadListener = new Set;
    _assertHandlerTiming(X) {
      if (!QQ.ONE_SHOT_EVENTS.has(X) || this._everHadListener.has(X))
        return;
      if (this._everHadListener.add(X), !this._initializedSent)
        return;
      let Y = `[ext-apps] "${String(X)}" handler registered after connect() completed the ui/initialize handshake. The host may have already sent this notification. Register handlers before calling app.connect().`;
      if (this.options?.strict)
        throw Error(Y);
      console.warn(Y);
    }
    setEventHandler(X, Y) {
      if (Y)
        this._assertHandlerTiming(X);
      super.setEventHandler(X, Y);
    }
    addEventListener(X, Y) {
      this._assertHandlerTiming(X), super.addEventListener(X, Y);
    }
    onEventDispatch(X, Y) {
      if (X === "hostcontextchanged")
        this._hostContext = { ...this._hostContext, ...Y };
    }
    constructor(X, Y = {}, Z = { autoResize: true }) {
      super(Z);
      this._appInfo = X;
      this._capabilities = Y;
      this.options = Z;
      if (!Z.allowUnsafeEval)
        exports_external.config({ jitless: true });
      this.setRequestHandler(PingRequestSchema, ($) => {
        return console.log("Received ping:", $.params), {};
      }), this.setEventHandler("hostcontextchanged", undefined);
    }
    registerCapabilities(X) {
      if (this.transport)
        throw Error("Cannot register capabilities after transport is established");
      this._capabilities = mergeCapabilities(this._capabilities, X);
    }
    registerTool(X, Y, Z) {
      if (this._registeredTools[X])
        throw Error(`Tool ${X} is already registered`);
      let $ = this, J = () => {
        if ($._initializedSent && $._capabilities.tools?.listChanged)
          $.sendToolListChanged();
      }, K = Y.inputSchema !== undefined, D = { title: Y.title, description: Y.description, inputSchema: Y.inputSchema, outputSchema: Y.outputSchema, annotations: Y.annotations, _meta: Y._meta, enabled: true, enable() {
        this.enabled = true, J();
      }, disable() {
        this.enabled = false, J();
      }, update(G) {
        Object.assign(this, G), J();
      }, remove() {
        if ($._registeredTools[X] !== D)
          return;
        delete $._registeredTools[X], J();
      }, handler: async (G, N) => {
        if (!D.enabled)
          throw Error(`Tool ${X} is disabled`);
        let W;
        if (K) {
          let n = D.inputSchema, YQ = n ? await p(n, G ?? {}, `Invalid input for tool ${X}: `) : G ?? {};
          W = await Z(YQ, N);
        } else
          W = await Z(N);
        if (D.outputSchema && !W.isError)
          W.structuredContent = await p(D.outputSchema, W.structuredContent, `Invalid output for tool ${X}: `);
        return W;
      } };
      if (this._registeredTools[X] = D, !this._capabilities.tools && !this.transport)
        this.registerCapabilities({ tools: { listChanged: true } });
      return this.ensureToolHandlersInitialized(), J(), D;
    }
    _toolHandlersInitialized = false;
    ensureToolHandlersInitialized() {
      if (this._toolHandlersInitialized)
        return;
      this._toolHandlersInitialized = true, this.oncalltool = async (X, Y) => {
        let Z = this._registeredTools[X.name];
        if (!Z)
          throw Error(`Tool ${X.name} not found`);
        return Z.handler(X.arguments, Y);
      }, this.onlisttools = async (X, Y) => {
        return { tools: await Promise.all(Object.entries(this._registeredTools).filter(([$, J]) => J.enabled).map(async ([$, J]) => {
          let K = { name: $, title: J.title, description: J.description, inputSchema: J.inputSchema ? await m(J.inputSchema, "input") : { type: "object", properties: {} } };
          if (J.outputSchema)
            K.outputSchema = await m(J.outputSchema, "output");
          if (J.annotations)
            K.annotations = J.annotations;
          if (J._meta)
            K._meta = J._meta;
          return K;
        })) };
      };
    }
    async sendToolListChanged(X = {}) {
      this._assertInitialized("sendToolListChanged"), await this.notification({ method: "notifications/tools/list_changed", params: X });
    }
    getHostCapabilities() {
      return this._hostCapabilities;
    }
    getHostVersion() {
      return this._hostInfo;
    }
    getHostContext() {
      return this._hostContext;
    }
    get ontoolinput() {
      return this.getEventHandler("toolinput");
    }
    set ontoolinput(X) {
      this.setEventHandler("toolinput", X);
    }
    get ontoolinputpartial() {
      return this.getEventHandler("toolinputpartial");
    }
    set ontoolinputpartial(X) {
      this.setEventHandler("toolinputpartial", X);
    }
    get ontoolresult() {
      return this.getEventHandler("toolresult");
    }
    set ontoolresult(X) {
      this.setEventHandler("toolresult", X);
    }
    get ontoolcancelled() {
      return this.getEventHandler("toolcancelled");
    }
    set ontoolcancelled(X) {
      this.setEventHandler("toolcancelled", X);
    }
    get onhostcontextchanged() {
      return this.getEventHandler("hostcontextchanged");
    }
    set onhostcontextchanged(X) {
      this.setEventHandler("hostcontextchanged", X);
    }
    _onteardown;
    get onteardown() {
      return this._onteardown;
    }
    set onteardown(X) {
      this.warnIfRequestHandlerReplaced("onteardown", this._onteardown, X), this._onteardown = X, this.replaceRequestHandler(C, (Y, Z) => {
        if (!this._onteardown)
          throw Error("No onteardown handler set");
        return this._onteardown(Y.params, Z);
      });
    }
    _oncalltool;
    get oncalltool() {
      return this._oncalltool;
    }
    set oncalltool(X) {
      this.warnIfRequestHandlerReplaced("oncalltool", this._oncalltool, X), this._oncalltool = X, this.replaceRequestHandler(CallToolRequestSchema, (Y, Z) => {
        if (!this._oncalltool)
          throw Error("No oncalltool handler set");
        return this._oncalltool(Y.params, Z);
      });
    }
    _onlisttools;
    get onlisttools() {
      return this._onlisttools;
    }
    set onlisttools(X) {
      this.warnIfRequestHandlerReplaced("onlisttools", this._onlisttools, X), this._onlisttools = X, this.replaceRequestHandler(ListToolsRequestSchema, (Y, Z) => {
        if (!this._onlisttools)
          throw Error("No onlisttools handler set");
        return this._onlisttools(Y.params, Z);
      });
    }
    assertCapabilityForMethod(X) {
      switch (X) {
        case "sampling/createMessage":
          if (!this._hostCapabilities?.sampling)
            throw Error(`Host does not support sampling (required for ${X})`);
          break;
      }
    }
    assertRequestHandlerCapability(X) {
      switch (X) {
        case "tools/call":
        case "tools/list":
          if (!this._capabilities.tools)
            throw Error(`Client does not support tool capability (required for ${X})`);
          return;
        case "ping":
        case "ui/resource-teardown":
          return;
        default:
          throw Error(`No handler for method ${X} registered`);
      }
    }
    assertNotificationCapability(X) {}
    assertTaskCapability(X) {
      throw Error("Tasks are not supported in MCP Apps");
    }
    assertTaskHandlerCapability(X) {
      throw Error("Task handlers are not supported in MCP Apps");
    }
    async callServerTool(X, Y) {
      if (this._assertInitialized("callServerTool"), typeof X === "string")
        throw Error(`callServerTool() expects an object as its first argument, but received a string ("${X}"). Did you mean: callServerTool({ name: "${X}", arguments: { ... } })?`);
      return await this.request({ method: "tools/call", params: X }, CallToolResultSchema, { onprogress: () => {}, resetTimeoutOnProgress: true, ...Y });
    }
    async readServerResource(X, Y) {
      return this._assertInitialized("readServerResource"), await this.request({ method: "resources/read", params: X }, ReadResourceResultSchema, Y);
    }
    async listServerResources(X, Y) {
      return this._assertInitialized("listServerResources"), await this.request({ method: "resources/list", params: X }, ListResourcesResultSchema, Y);
    }
    async createSamplingMessage(X, Y) {
      this._assertInitialized("createSamplingMessage");
      let Z = X.tools ? CreateMessageResultWithToolsSchema : CreateMessageResultSchema;
      return await this.request({ method: "sampling/createMessage", params: X }, Z, Y);
    }
    sendMessage(X, Y) {
      return this._assertInitialized("sendMessage"), this.request({ method: "ui/message", params: X }, U, Y);
    }
    sendLog(X) {
      return this.notification({ method: "notifications/message", params: X });
    }
    updateModelContext(X, Y) {
      return this._assertInitialized("updateModelContext"), this.request({ method: "ui/update-model-context", params: X }, EmptyResultSchema, Y);
    }
    openLink(X, Y) {
      return this._assertInitialized("openLink"), this.request({ method: "ui/open-link", params: X }, P, Y);
    }
    sendOpenLink = this.openLink;
    downloadFile(X, Y) {
      return this._assertInitialized("downloadFile"), this.request({ method: "ui/download-file", params: X }, A, Y);
    }
    requestTeardown(X = {}) {
      return this.notification({ method: "ui/notifications/request-teardown", params: X });
    }
    requestDisplayMode(X, Y) {
      return this._assertInitialized("requestDisplayMode"), this.request({ method: "ui/request-display-mode", params: X }, g, Y);
    }
    sendSizeChanged(X) {
      return this.notification({ method: "ui/notifications/size-changed", params: X });
    }
    setupSizeChangedNotifications() {
      let X = false, Y = 0, Z = 0, $ = () => {
        if (X)
          return;
        X = true, requestAnimationFrame(() => {
          X = false;
          let K = document.documentElement, D = K.style.height;
          K.style.height = "max-content";
          let G = Math.ceil(K.getBoundingClientRect().height);
          K.style.height = D;
          let N = Math.ceil(window.innerWidth);
          if (N !== Y || G !== Z)
            Y = N, Z = G, this.sendSizeChanged({ width: N, height: G });
        });
      };
      $();
      let J = new ResizeObserver($);
      return J.observe(document.documentElement), J.observe(document.body), () => J.disconnect();
    }
    async connect(X = new E(window.parent, window.parent), Y) {
      if (this.transport)
        throw Error("App is already connected. Call close() before connecting again.");
      this._initializedSent = false, await super.connect(X);
      try {
        let Z = await this.request({ method: "ui/initialize", params: { appCapabilities: this._capabilities, appInfo: this._appInfo, protocolVersion: j } }, h, Y);
        if (Z === undefined)
          throw Error(`Server sent invalid initialize result: ${Z}`);
        if (this._hostCapabilities = Z.hostCapabilities, this._hostInfo = Z.hostInfo, this._hostContext = Z.hostContext, await this.notification({ method: "ui/notifications/initialized" }), this._initializedSent = true, this.options?.autoResize)
          this.setupSizeChangedNotifications();
      } catch (Z) {
        throw this.close(), Z;
      }
    }
  }
  var KX = [j];

  class DX extends _ {
    _client;
    _hostInfo;
    _capabilities;
    _appCapabilities;
    _hostContext = {};
    _appInfo;
    _initializedReceived = false;
    _baseReplaceRequestHandler = this.replaceRequestHandler;
    replaceRequestHandler = (X, Y) => {
      this._baseReplaceRequestHandler(X, (Z, $) => {
        if (!this._initializedReceived)
          console.warn(`[ext-apps] AppBridge received '${Z.method}' before ui/notifications/initialized. The View is calling host methods before completing the handshake; it should await app.connect() first.`);
        return Y(Z, $);
      });
    };
    eventSchemas = { sizechange: H, sandboxready: w, initialized: y, requestteardown: q, loggingmessage: LoggingMessageNotificationSchema };
    constructor(X, Y, Z, $) {
      super($);
      this._client = X;
      this._hostInfo = Y;
      this._capabilities = Z;
      this.addEventListener("initialized", () => {
        this._initializedReceived = true;
      }), this._hostContext = $?.hostContext || {}, this.setRequestHandler(u, (J) => this._oninitialize(J)), this.setRequestHandler(PingRequestSchema, (J, K) => {
        return this.onping?.(J.params, K), {};
      }), this.replaceRequestHandler(I, (J) => {
        return { mode: this._hostContext.displayMode ?? "inline" };
      });
    }
    getAppCapabilities() {
      return this._appCapabilities;
    }
    getAppVersion() {
      return this._appInfo;
    }
    onping;
    get onsizechange() {
      return this.getEventHandler("sizechange");
    }
    set onsizechange(X) {
      this.setEventHandler("sizechange", X);
    }
    get onsandboxready() {
      return this.getEventHandler("sandboxready");
    }
    set onsandboxready(X) {
      this.setEventHandler("sandboxready", X);
    }
    get oninitialized() {
      return this.getEventHandler("initialized");
    }
    set oninitialized(X) {
      this.setEventHandler("initialized", X);
    }
    _onmessage;
    get onmessage() {
      return this._onmessage;
    }
    set onmessage(X) {
      this.warnIfRequestHandlerReplaced("onmessage", this._onmessage, X), this._onmessage = X, this.replaceRequestHandler(k, async (Y, Z) => {
        if (!this._onmessage)
          throw Error("No onmessage handler set");
        return this._onmessage(Y.params, Z);
      });
    }
    _onopenlink;
    get onopenlink() {
      return this._onopenlink;
    }
    set onopenlink(X) {
      this.warnIfRequestHandlerReplaced("onopenlink", this._onopenlink, X), this._onopenlink = X, this.replaceRequestHandler(L, async (Y, Z) => {
        if (!this._onopenlink)
          throw Error("No onopenlink handler set");
        return this._onopenlink(Y.params, Z);
      });
    }
    _ondownloadfile;
    get ondownloadfile() {
      return this._ondownloadfile;
    }
    set ondownloadfile(X) {
      this.warnIfRequestHandlerReplaced("ondownloadfile", this._ondownloadfile, X), this._ondownloadfile = X, this.replaceRequestHandler(f, async (Y, Z) => {
        if (!this._ondownloadfile)
          throw Error("No ondownloadfile handler set");
        return this._ondownloadfile(Y.params, Z);
      });
    }
    get onrequestteardown() {
      return this.getEventHandler("requestteardown");
    }
    set onrequestteardown(X) {
      this.setEventHandler("requestteardown", X);
    }
    _onrequestdisplaymode;
    get onrequestdisplaymode() {
      return this._onrequestdisplaymode;
    }
    set onrequestdisplaymode(X) {
      this.warnIfRequestHandlerReplaced("onrequestdisplaymode", this._onrequestdisplaymode, X), this._onrequestdisplaymode = X, this.replaceRequestHandler(I, async (Y, Z) => {
        if (!this._onrequestdisplaymode)
          throw Error("No onrequestdisplaymode handler set");
        return this._onrequestdisplaymode(Y.params, Z);
      });
    }
    get onloggingmessage() {
      return this.getEventHandler("loggingmessage");
    }
    set onloggingmessage(X) {
      this.setEventHandler("loggingmessage", X);
    }
    _onupdatemodelcontext;
    get onupdatemodelcontext() {
      return this._onupdatemodelcontext;
    }
    set onupdatemodelcontext(X) {
      this.warnIfRequestHandlerReplaced("onupdatemodelcontext", this._onupdatemodelcontext, X), this._onupdatemodelcontext = X, this.replaceRequestHandler(d, async (Y, Z) => {
        if (!this._onupdatemodelcontext)
          throw Error("No onupdatemodelcontext handler set");
        return this._onupdatemodelcontext(Y.params, Z);
      });
    }
    _oncalltool;
    get oncalltool() {
      return this._oncalltool;
    }
    set oncalltool(X) {
      this.warnIfRequestHandlerReplaced("oncalltool", this._oncalltool, X), this._oncalltool = X, this.replaceRequestHandler(CallToolRequestSchema, async (Y, Z) => {
        if (!this._oncalltool)
          throw Error("No oncalltool handler set");
        return this._oncalltool(Y.params, Z);
      });
    }
    set oncreatesamplingmessage(X) {
      this.setRequestHandler(CreateMessageRequestSchema, async (Y, Z) => {
        return X(Y.params, Z);
      });
    }
    sendToolListChanged(X = {}) {
      return this.notification({ method: "notifications/tools/list_changed", params: X });
    }
    _onlistresources;
    get onlistresources() {
      return this._onlistresources;
    }
    set onlistresources(X) {
      this.warnIfRequestHandlerReplaced("onlistresources", this._onlistresources, X), this._onlistresources = X, this.replaceRequestHandler(ListResourcesRequestSchema, async (Y, Z) => {
        if (!this._onlistresources)
          throw Error("No onlistresources handler set");
        return this._onlistresources(Y.params, Z);
      });
    }
    _onlistresourcetemplates;
    get onlistresourcetemplates() {
      return this._onlistresourcetemplates;
    }
    set onlistresourcetemplates(X) {
      this.warnIfRequestHandlerReplaced("onlistresourcetemplates", this._onlistresourcetemplates, X), this._onlistresourcetemplates = X, this.replaceRequestHandler(ListResourceTemplatesRequestSchema, async (Y, Z) => {
        if (!this._onlistresourcetemplates)
          throw Error("No onlistresourcetemplates handler set");
        return this._onlistresourcetemplates(Y.params, Z);
      });
    }
    _onreadresource;
    get onreadresource() {
      return this._onreadresource;
    }
    set onreadresource(X) {
      this.warnIfRequestHandlerReplaced("onreadresource", this._onreadresource, X), this._onreadresource = X, this.replaceRequestHandler(ReadResourceRequestSchema, async (Y, Z) => {
        if (!this._onreadresource)
          throw Error("No onreadresource handler set");
        return this._onreadresource(Y.params, Z);
      });
    }
    sendResourceListChanged(X = {}) {
      return this.notification({ method: "notifications/resources/list_changed", params: X });
    }
    _onlistprompts;
    get onlistprompts() {
      return this._onlistprompts;
    }
    set onlistprompts(X) {
      this.warnIfRequestHandlerReplaced("onlistprompts", this._onlistprompts, X), this._onlistprompts = X, this.replaceRequestHandler(ListPromptsRequestSchema, async (Y, Z) => {
        if (!this._onlistprompts)
          throw Error("No onlistprompts handler set");
        return this._onlistprompts(Y.params, Z);
      });
    }
    sendPromptListChanged(X = {}) {
      return this.notification({ method: "notifications/prompts/list_changed", params: X });
    }
    assertCapabilityForMethod(X) {}
    assertRequestHandlerCapability(X) {}
    assertNotificationCapability(X) {}
    assertTaskCapability(X) {
      throw Error("Tasks are not supported in MCP Apps");
    }
    assertTaskHandlerCapability(X) {
      throw Error("Task handlers are not supported in MCP Apps");
    }
    getCapabilities() {
      return this._capabilities;
    }
    async _oninitialize(X) {
      let Y = X.params.protocolVersion;
      if (this._appInfo !== undefined)
        console.warn("[ext-apps] AppBridge received a second ui/initialize. The View may be double-mounting (e.g. React StrictMode in dev) without closing the previous App instance. Responding normally; the latest appInfo/appCapabilities replace the previous values.");
      return this._appCapabilities = X.params.appCapabilities, this._appInfo = X.params.appInfo, { protocolVersion: KX.includes(Y) ? Y : j, hostCapabilities: this.getCapabilities(), hostInfo: this._hostInfo, hostContext: this._hostContext };
    }
    setHostContext(X) {
      let Y = {}, Z = false;
      for (let $ of Object.keys(X)) {
        let J = this._hostContext[$], K = X[$];
        if (GX(J, K))
          continue;
        Y[$] = K, Z = true;
      }
      if (Z)
        this._hostContext = X, this.sendHostContextChange(Y);
    }
    sendHostContextChange(X) {
      return this.notification({ method: "ui/notifications/host-context-changed", params: X });
    }
    sendToolInput(X) {
      return this.notification({ method: "ui/notifications/tool-input", params: X });
    }
    sendToolInputPartial(X) {
      return this.notification({ method: "ui/notifications/tool-input-partial", params: X });
    }
    sendToolResult(X) {
      return this.notification({ method: "ui/notifications/tool-result", params: X });
    }
    sendToolCancelled(X) {
      return this.notification({ method: "ui/notifications/tool-cancelled", params: X });
    }
    sendSandboxResourceReady(X) {
      return this.notification({ method: "ui/notifications/sandbox-resource-ready", params: X });
    }
    teardownResource(X, Y) {
      return this.request({ method: "ui/resource-teardown", params: X }, S, Y);
    }
    sendResourceTeardown = this.teardownResource;
    callTool(X, Y) {
      return this.request({ method: "tools/call", params: X }, CallToolResultSchema, Y);
    }
    listTools(X, Y) {
      return this.request({ method: "tools/list", params: X }, ListToolsResultSchema, Y);
    }
    async connect(X) {
      if (this.transport)
        throw Error("AppBridge is already connected. Call close() before connecting again.");
      if (this._initializedReceived = false, this._client) {
        let Y = this._client.getServerCapabilities();
        if (!Y)
          throw Error("Client server capabilities not available");
        if (Y.tools) {
          if (this.oncalltool = async (Z, $) => {
            return this._client.request({ method: "tools/call", params: Z }, CallToolResultSchema, { signal: $.signal });
          }, Y.tools.listChanged)
            this._client.setNotificationHandler(ToolListChangedNotificationSchema, (Z) => this.sendToolListChanged(Z.params));
        }
        if (Y.resources) {
          if (this.onlistresources = async (Z, $) => {
            return this._client.request({ method: "resources/list", params: Z }, ListResourcesResultSchema, { signal: $.signal });
          }, this.onlistresourcetemplates = async (Z, $) => {
            return this._client.request({ method: "resources/templates/list", params: Z }, ListResourceTemplatesResultSchema, { signal: $.signal });
          }, this.onreadresource = async (Z, $) => {
            return this._client.request({ method: "resources/read", params: Z }, ReadResourceResultSchema, { signal: $.signal });
          }, Y.resources.listChanged)
            this._client.setNotificationHandler(ResourceListChangedNotificationSchema, (Z) => this.sendResourceListChanged(Z.params));
        }
        if (Y.prompts) {
          if (this.onlistprompts = async (Z, $) => {
            return this._client.request({ method: "prompts/list", params: Z }, ListPromptsResultSchema, { signal: $.signal });
          }, Y.prompts.listChanged)
            this._client.setNotificationHandler(PromptListChangedNotificationSchema, (Z) => this.sendPromptListChanged(Z.params));
        }
      }
      return super.connect(X);
    }
  }
  function GX(X, Y) {
    return JSON.stringify(X) === JSON.stringify(Y);
  }

  // host/host.ts
  var bridge;
  var ready = false;
  var later = {};
  var args = {};
  var frame;
  var context = {};
  var bordered = false;
  var fixedHeight = 0;
  var contentHeight = 120;
  var sized = false;
  var UNSIZED_MS = 400;
  var MAX_PAGE_HEIGHT = 8000;
  var MIN_SCALE = 0.6;
  var fit = false;
  var scale = 1;
  var regrowths = 0;
  var MAX_REGROWTHS = 3;
  var width = 0;
  var room = 0;
  function place() {
    const box = fixedHeight || room;
    if (fit && contentHeight * scale > box + 0.5) {
      const s2 = box / contentHeight;
      scale = s2 >= MIN_SCALE ? Math.min(scale, s2) : 1;
    } else if (fit && scale < 1 && regrowths < MAX_REGROWTHS && contentHeight * scale < box * 0.97) {
      regrowths++;
      scale = Math.min(1, box / contentHeight);
    }
    if (frame) {
      frame.style.width = `${width / scale}px`;
      frame.style.height = `${fixedHeight ? fixedHeight / scale : contentHeight}px`;
      frame.style.transformOrigin = "0 0";
      frame.style.transform = scale === 1 ? "" : `scale(${scale})`;
    }
    return fixedHeight || Math.ceil(contentHeight * scale);
  }
  function handled(mode) {
    const declared = bridge?.getAppCapabilities()?.availableDisplayModes;
    return declared && !declared.includes(mode) ? "inline" : mode;
  }
  function dimensions() {
    return fixedHeight ? { width: width / scale, height: fixedHeight / scale } : { width: width / scale, maxHeight: room / scale };
  }
  window.__openView = async (options) => {
    const iframe = document.createElement("iframe");
    frame = iframe;
    fit = options.fit;
    width = options.width;
    room = options.maxHeight;
    args = options.toolInput ? { whole: options.toolInput } : { partial: options.partialInput };
    iframe.setAttribute("sandbox", options.sandbox);
    iframe.style.width = `${options.width}px`;
    iframe.style.height = "120px";
    bordered = options.border;
    frameLook(options.styles);
    document.body.appendChild(iframe);
    const modalities = { text: {}, ...options.pi && options.images ? { image: {} } : {} };
    bridge = new DX(null, { name: "mcp-apps-cli", version: "0.1.0" }, {
      ...options.pi && !options.actions ? {} : {
        openLinks: {},
        downloadFile: {},
        message: modalities,
        ...options.modelContext === false ? {} : { updateModelContext: { ...modalities, ...options.pi ? { structuredContent: {} } : {} } }
      },
      ...options.serverTools ? { serverTools: options.changes?.tools ? { listChanged: true } : {} } : {},
      ...options.resources === false ? {} : { serverResources: options.changes?.resources ? { listChanged: true } : {} },
      ...options.prompts ? { serverPrompts: options.changes?.prompts ? { listChanged: true } : {} } : {},
      logging: {},
      sandbox: { csp: options.csp, ...options.clipboard ? { permissions: { clipboardWrite: {} } } : {} }
    }, {
      hostContext: context = {
        ...options.tool ? { toolInfo: { tool: options.tool } } : {},
        theme: options.theme,
        platform: "desktop",
        locale: options.locale,
        timeZone: options.timeZone,
        userAgent: options.userAgent,
        deviceCapabilities: { touch: false, hover: options.hover ?? !options.pi },
        safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 },
        displayMode: "inline",
        availableDisplayModes: options.pi ? ["inline", ...options.fullscreen ? ["fullscreen"] : [], ...options.pip ? ["pip"] : []] : ["inline", "fullscreen", "pip"],
        containerDimensions: {
          width: options.width,
          maxHeight: options.maxHeight
        },
        styles: { variables: options.styles }
      }
    });
    bridge.onrequestdisplaymode = async ({ mode }) => {
      const current = context.displayMode;
      const declared = bridge.getAppCapabilities()?.availableDisplayModes;
      if (declared && !declared.includes(mode))
        return { mode: current };
      const answer = await window.__cliHost("ui/request-display-mode", { mode });
      return { mode: answer?.mode ?? current };
    };
    const call = (kind) => async (params) => await window.__cliHost(kind, params);
    if (options.pi && options.serverTools)
      bridge.setRequestHandler(ListToolsRequestSchema, (req) => call("tools/list")(req.params));
    if (options.prompts)
      bridge.onlistprompts = call("prompts/list");
    if (options.pi)
      bridge.onrequestteardown = () => {
        window.__cliHost("ui/request-teardown", {});
      };
    if (options.serverTools)
      bridge.oncalltool = call("tools/call");
    bridge.onreadresource = call("resources/read");
    bridge.onlistresources = call("resources/list");
    bridge.onlistresourcetemplates = call("resources/templates/list");
    if (!options.pi || options.actions) {
      bridge.onmessage = call("ui/message");
      bridge.onopenlink = call("ui/open-link");
      bridge.ondownloadfile = call("ui/download-file");
      bridge.onupdatemodelcontext = async (params) => {
        await window.__cliHost("ui/update-model-context", params);
        return {};
      };
    }
    bridge.onloggingmessage = (params) => {
      window.__cliHost("log", params);
    };
    bridge.onsizechange = ({ height }) => {
      if (typeof height === "number" && height > 0) {
        sized = true;
        contentHeight = Math.min(Math.ceil(height), MAX_PAGE_HEIGHT);
        const before = scale;
        const shown = place();
        if (scale !== before) {
          context = { ...context, containerDimensions: dimensions() };
          updateContext();
        }
        if (fixedHeight && scale === before)
          return;
        window.__cliHost("size", { height: shown, scale });
      }
    };
    bridge.oninitialized = () => {
      ready = true;
      const mode = context.displayMode;
      if (handled(mode) !== mode)
        window.__setContainer(mode, width, fixedHeight, fit);
      else
        updateContext();
      if (args.whole)
        bridge.sendToolInput({ arguments: args.whole });
      else if (args.partial)
        bridge.sendToolInputPartial({ arguments: args.partial });
      const result = options.toolResult ?? later.result;
      if (result)
        bridge.sendToolResult(result);
      else if (later.cancelled !== undefined)
        bridge.sendToolCancelled({ reason: later.cancelled });
      window.__cliHost("initialized", { modes: bridge.getAppCapabilities()?.availableDisplayModes });
      setTimeout(() => {
        if (sized || fixedHeight)
          return;
        contentHeight = Math.min(room, MAX_PAGE_HEIGHT);
        window.__cliHost("size", { height: place(), scale });
      }, UNSIZED_MS);
    };
    if (options.clipboard) {
      window.addEventListener("message", (event) => {
        const data = event.data;
        if (event.source === iframe.contentWindow && data?.type === "mcp-apps-cli/copy") {
          window.__cliHost("copy", { text: String(data.text ?? "") });
        }
      });
    }
    const target = iframe.contentWindow;
    window.addEventListener("message", ({ source, data }) => {
      if (source === target && data?.method === "ui/message" && data.params?.content?.type === "text") {
        data.params.content = [data.params.content];
      }
    });
    await bridge.connect(new E(target, target));
    if (options.proxy) {
      let onProxy = function(event) {
        if (event.origin !== origin || event.source !== target || event.data?.method !== "ui/notifications/sandbox-proxy-ready")
          return;
        window.removeEventListener("message", onProxy);
        target.postMessage({
          jsonrpc: "2.0",
          method: "ui/notifications/sandbox-resource-ready",
          params: { html: options.proxy.html, sandbox: options.sandbox, csp: options.csp }
        }, origin);
      };
      const origin = new URL(options.proxy.url).origin;
      window.addEventListener("message", (event) => {
        if (event.source === target && event.origin === origin && event.data?.jsonrpc === "2.0" && typeof event.data.method === "string")
          window.__cliHost("audit", { method: event.data.method });
      });
      window.addEventListener("message", onProxy);
      iframe.src = options.proxy.url;
    } else
      iframe.src = options.src;
  };
  window.__toolArgs = (next, partial2) => {
    if (args.whole)
      return;
    args = partial2 ? { partial: next } : { whole: next };
    if (!ready)
      return;
    if (partial2)
      bridge?.sendToolInputPartial({ arguments: next });
    else
      bridge?.sendToolInput({ arguments: next });
  };
  window.__toolResult = (result) => {
    if (ready)
      bridge?.sendToolResult(result);
    else
      later = { result };
  };
  window.__toolCancelled = (reason) => {
    if (ready)
      bridge?.sendToolCancelled({ reason });
    else
      later = { cancelled: reason };
  };
  window.__setContainer = (wanted, newWidth, height, newFit) => {
    const mode = handled(wanted);
    fixedHeight = mode === "inline" ? 0 : height;
    width = newWidth;
    if (!fixedHeight)
      room = height;
    fit = newFit;
    scale = 1;
    regrowths = 0;
    const shown = place();
    context = { ...context, displayMode: mode, containerDimensions: dimensions() };
    updateContext();
    window.__cliHost("size", { height: shown, scale });
  };
  window.__setShown = (shown) => {
    if (!frame)
      return;
    frame.style.position = "relative";
    frame.style.left = shown ? "0px" : "-20000px";
  };
  function frameLook(styles) {
    if (!frame || !bordered)
      return;
    frame.style.boxSizing = "border-box";
    frame.style.border = `1px solid ${styles["--color-border-primary"] ?? "#4a4a4a"}`;
    frame.style.borderRadius = "8px";
    frame.style.background = styles["--color-background-secondary"] ?? "transparent";
  }
  window.__setTheme = (theme, styles, background) => {
    document.documentElement.style.background = background;
    document.body.style.background = background;
    document.documentElement.style.colorScheme = theme;
    frameLook(styles);
    context = { ...context, theme, styles: { variables: styles } };
    updateContext();
  };
  function updateContext() {
    if (ready)
      bridge?.setHostContext(context);
  }
  window.__serverChange = (kind) => {
    if (!ready || !bridge)
      return;
    if (kind === "tools")
      bridge.sendToolListChanged();
    if (kind === "resources")
      bridge.sendResourceListChanged();
    if (kind === "prompts")
      bridge.sendPromptListChanged();
  };
  window.__viewTools = async () => {
    if (!ready || !bridge?.getAppCapabilities()?.tools)
      return [];
    const tools = [];
    let cursor;
    const seen = new Set;
    do {
      const page = await bridge.listTools({ cursor }, { timeout: 5000 });
      tools.push(...page.tools);
      cursor = page.nextCursor;
      if (tools.length > 256 || cursor && seen.has(cursor))
        throw Error("App tool catalog is too large.");
      if (cursor)
        seen.add(cursor);
    } while (cursor);
    return tools;
  };
  window.__callViewTool = async (name, args2) => {
    if (!ready || !bridge?.getAppCapabilities()?.tools)
      throw Error("The view has no tools.");
    return bridge.callTool({ name, arguments: args2 }, { timeout: 240000 });
  };
  window.__teardown = async () => {
    if (!ready)
      return;
    try {
      await bridge?.teardownResource({});
    } catch {}
  };
})();
