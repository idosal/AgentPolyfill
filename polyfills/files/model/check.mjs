import { runChecks } from "../../../tools/formal-verification/check.mjs";

runChecks(import.meta.dirname, [
  ["bounded.cfg", "DownloadSave.tla", "holds"],
  ["control-ask.cfg", "DownloadSave.tla", "OnlyAfterYes"],
  ["control-check.cfg", "DownloadSave.tla", "OnlyCheckedFiles"],
  ["witness.cfg", "DownloadSave.tla", "NeverBothSaved"],
]);
