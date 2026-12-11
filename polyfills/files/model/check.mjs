import { runChecks } from "../../../tools/formal-verification/check.mjs";

runChecks(import.meta.dirname, [
  ["upload-witness.cfg", "Upload.tla", "NeverRetried"],
  ["upload-control-batch.cfg", "Upload.tla", "OnlyCompleteBatch"],
  ["upload-control-consent.cfg", "Upload.tla", "OnlyAfterConsent"],
  ["upload-control-replay.cfg", "Upload.tla", "AtMostOnce"],
  ["upload-witness-download.cfg", "Upload.tla", "NeverSavedAfterUpload"],
  ["upload.cfg", "Upload.tla", "holds"],
  ["bounded.cfg", "DownloadSave.tla", "holds"],
  ["control-ask.cfg", "DownloadSave.tla", "OnlyAfterYes"],
  ["control-check.cfg", "DownloadSave.tla", "OnlyCheckedFiles"],
  ["witness.cfg", "DownloadSave.tla", "NeverBothSaved"],
]);
