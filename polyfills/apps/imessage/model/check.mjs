import { runChecks } from "../../../../tools/formal-verification/check.mjs";

runChecks(import.meta.dirname, [
  ["NativeDirect.cfg", "NativeDirect.tla", "holds"],
  ["NativeDirectControl.cfg", "NativeDirect.tla", "BoundDelivery"],
  ["NativeDirectWitness.cfg", "NativeDirect.tla", "NeverOpened"],
  ["NativeBatch.cfg", "NativeBatch.tla", "holds"],
  ["NativeBatchControl.cfg", "NativeBatch.tla", "NoResend"],
  ["NativeBatchWitness.cfg", "NativeBatch.tla", "NeverAllAccepted"],
]);
