// Check the bounded TLA+ models with Everystate. Each configuration must give its expected verdict.
//   node model/check.mjs [--trace] [configuration prefix ...]

import { runChecks } from "../../../../tools/formal-verification/check.mjs";

const RUNS = [
  // wake.qnt, 0.5.1
  ["WakeKept.cfg", "MCWake.tla", "holds"],
  // delivery.qnt, 0.5.1
  ["Poll.cfg", "MCDelivery.tla", "holds"],
  ["Push.cfg", "MCDelivery.tla", "holds"],
  ["Webhook.cfg", "MCDelivery.tla", "holds"],
  ["WebhookTwo.cfg", "MCDelivery.tla", "holds"],
  ["WebhookLying.cfg", "MCDelivery.tla", "holds"],
  // Where TLC found violations on 0.5.0's models (README.md): each holds in 0.5.1.
  ["WakeNotice.cfg", "MCWake.tla", "holds"],
  ["PollSeenForgotten.cfg", "MCDelivery.tla", "holds"],
  ["PushSeenForgotten.cfg", "MCDelivery.tla", "holds"],
  ["WebhookSeenForgotten.cfg", "MCDelivery.tla", "holds"],
  ["PollCarriedTwice.cfg", "MCDelivery.tla", "holds"],
  // relay.qnt, 0.7.0: one mailbox per MCP server
  ["RelayOwn.cfg", "Relay.tla", "holds"],
  ["RelayMigrating.cfg", "Relay.tla", "holds"],
  // Documented limits: AtMostOnce's one exception is reachable; a watch not yet moved to its
  // server's own mailbox is still in the shared one.
  ["Strict.cfg", "MCDelivery.tla", "StrictAtMostOnce"],
  ["RelayMigratingShared.cfg", "Relay.tla", "NoCrossRefusal"],
  // A variant without the drain: the check must see what the drain is for.
  ["RelayNoDrain.cfg", "Relay.tla", "NothingLost"],
  // 0.4.1, the defects the Quint scenarios show: TLC must find each.
  ["WakeBefore.cfg", "MCWake.tla", "Gap"],
  ["WakeBeforeHour.cfg", "MCWake.tla", "WithinHour"],
  ["WakeBeforeNotice.cfg", "MCWake.tla", "OneNotice"],
  ["PollBefore.cfg", "MCDelivery.tla", "AtMostOnce"],
  ["PushBeforeStored.cfg", "MCDelivery.tla", "AtMostOnce"],
  ["PollBeforeStranded.cfg", "MCDelivery.tla", "NoneStranded"],
  ["WebhookBeforeB1.cfg", "MCDelivery.tla", "NoAckBeforeStore"],
  ["WebhookBeforeB1Cursor.cfg", "MCDelivery.tla", "CursorSafe"],
  // 0.6.0: one mailbox for a project's watches.
  ["RelayShared.cfg", "Relay.tla", "NoCrossRefusal"],
  // wakeCodex.qnt, mcp-events for Codex 0.1.3 (README.md, "wakeCodex.qnt").
  ["WakeCodexKept.cfg", "MCWakeCodex.tla", "holds"],
  ["WakeCodexLong.cfg", "MCWakeCodex.tla", "holds"],
  // 0.1.2 without the one step TLC found its violations through.
  ["WakeCodexHeard.cfg", "MCWakeCodex.tla", "holds"],
  // Found in 0.1.2, fixed in 0.1.3: a wake codex queue took and the helper never heard of goes
  // uncounted and is handed over again; a notice codex queue did not take pauses a new helper.
  ["WakeCodexHour.cfg", "MCWakeCodex.tla", "WithinHour"],
  ["WakeCodexGap.cfg", "MCWakeCodex.tla", "Gap"],
  ["WakeCodexTwice.cfg", "MCWakeCodex.tla", "AtMostOnce"],
  ["WakeCodexStale.cfg", "MCWakeCodex.tla", "NoStalePause"],
  // Documented limits: delivery is at most once (a batch the helper never heard back about is
  // counted as handed over); a session codex queue cannot reach is tried once more by a new helper.
  ["WakeCodexSkipped.cfg", "MCWakeCodex.tla", "NothingLost"],
  ["WakeCodexRetried.cfg", "MCWakeCodex.tla", "NeverRetried"],
  // 0.1.0's rule and pause, and a pause that lifts too soon: the check must see what each is for.
  ["WakeCodexBefore.cfg", "MCWakeCodex.tla", "OnlyThePerson"],
  ["WakeCodexBeforeHour.cfg", "MCWakeCodex.tla", "WithinHour"],
  ["WakeCodexShortLift.cfg", "MCWakeCodex.tla", "WithinHour"],
  // WakeHermes.tla, mcp-events for Hermes 0.1.0 (README.md, "WakeHermes.tla").
  ["WakeHermesKept.cfg", "MCWakeHermes.tla", "holds"],
  ["WakeHermesDrops.cfg", "MCWakeHermes.tla", "holds"],
  // Documented limits: a message the gateway took and dropped; turns another plugin or Hermes
  // starts count as the person's; delivery is at most once.
  ["WakeHermesDropped.cfg", "MCWakeHermes.tla", "OnlyUnheardNotDropped"],
  ["WakeHermesOthers.cfg", "MCWakeHermes.tla", "OnlyThePerson"],
  ["WakeHermesOthersHour.cfg", "MCWakeHermes.tla", "WithinHour"],
  ["WakeHermesSkipped.cfg", "MCWakeHermes.tla", "NothingLost"],
  // The write-ahead record taken out: the check must see what it is for.
  ["WakeHermesNoRecord.cfg", "MCWakeHermes.tla", "WithinHour"],
];

runChecks(import.meta.dirname, RUNS);
