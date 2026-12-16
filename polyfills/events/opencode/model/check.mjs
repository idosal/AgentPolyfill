import { runChecks } from "../../../../tools/formal-verification/check.mjs";

runChecks(import.meta.dirname, [
  ["bounded.cfg", "NativePush.tla", "holds"],
  ["stale.cfg", "NativePush.tla", "Current"],
  ["lost.cfg", "NativePush.tla", "OneRoute"],
  ["native.cfg", "NativePush.tla", "NoNative"],
  ["fallback.cfg", "NativePush.tla", "NoFallback"],
]);
