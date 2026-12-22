import { runChecks } from "../../../tools/formal-verification/check.mjs";

runChecks(import.meta.dirname, [
  ["bounded.cfg", "SessionTasks.tla", "holds"],
  ["control.cfg", "SessionTasks.tla", "SessionIsolation"],
  ["witness.cfg", "SessionTasks.tla", "NoResult"],
  ["pair.cfg", "PairedTools.tla", "holds"],
  ["pair-server.cfg", "PairedTools.tla", "OnlyOwnServer"],
  ["pair-form.cfg", "PairedTools.tla", "OnlyLiveApproval"],
  ["pair-withdraw.cfg", "PairedTools.tla", "OnlyLiveApproval"],
  ["pair-witness.cfg", "PairedTools.tla", "NoBoth"],
  ["creation.cfg", "Creation.tla", "holds"],
  ["creation-tool.cfg", "Creation.tla", "ApprovedOnlyOnce"],
  ["creation-session.cfg", "Creation.tla", "ApprovedOnlyOnce"],
  ["creation-retry.cfg", "Creation.tla", "ApprovedOnlyOnce"],
  ["creation-witness.cfg", "Creation.tla", "NoTwoRoundCompletion"],
  ["streams.cfg", "Subscriptions.tla", "holds"],
  ["streams-route.cfg", "Subscriptions.tla", "Bound"],
  ["streams-live.cfg", "Subscriptions.tla", "Once"],
  ["streams-push.cfg", "Subscriptions.tla", "NoPush"],
  ["streams-poll.cfg", "Subscriptions.tla", "NoFallback"],
  ["polling.cfg", "Polling.tla", "holds"],
  ["poll-control.cfg", "Polling.tla", "CancelledStaysCancelled"],
  ["stop-control.cfg", "Polling.tla", "NoLateWake"],
  ["poll-witness.cfg", "Polling.tla", "NoCompletion"],
  ["telling.cfg", "Telling.tla", "holds"],
  ["telling-owner.cfg", "Telling.tla", "UsedWindowCanTell"],
  ["telling-claim.cfg", "Telling.tla", "ToldOnce"],
  ["telling-look.cfg", "Telling.tla", "ToldOnce"],
  ["telling-close.cfg", "Telling.tla", "ToldOnce"],
  ["telling-read.cfg", "Telling.tla", "NotLost"],
  ["telling-witness.cfg", "Telling.tla", "NeverTold"],
]);

if (process.argv.slice(2).every(arg => arg === '--trace')) {
    console.log('Muse typed answers');
    await import('../muse/model/check.mjs');
}
