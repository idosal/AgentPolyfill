// Check the bounded TLA+ models with Everystate. Each configuration must give its expected verdict.
//   node model/check.mjs [--trace] [configuration prefix ...]

import { runChecks } from "../../../../tools/formal-verification/check.mjs";

const RUNS = [
  ["Live.cfg", "MCAppsOne.tla", "holds"],
  ["Reopen.cfg", "MCAppsViews.tla", "holds"],
  ["Race.cfg", "MCAppsViews.tla", "holds"],
  ["Traffic.cfg", "MCAppsViews.tla", "holds"],
  ["TrafficShared.cfg", "MCAppsViews.tla", "holds"],
  ["Instance.cfg", "MCAppsViews.tla", "holds"],
  ["ReopenTraffic.cfg", "MCAppsViews.tla", "holds"],
  ["Token.cfg", "MCAppsViews.tla", "holds"],
  ["ConsentRules.cfg", "AppsConsent.tla", "holds"],
  ["ConsentAsk.cfg", "AppsConsent.tla", "holds"],
  ["ConsentAllow.cfg", "AppsConsent.tla", "holds"],
  ["ConsentOther.cfg", "AppsConsent.tla", "holds"],
  // 0.1.1, before the fixes the model found.
  ["RaceBefore.cfg", "MCAppsViews.tla", "NoOrphanPages"],
  ["RaceBeforeDead.cfg", "MCAppsViews.tla", "NoDeadViews"],
  ["TrafficBefore.cfg", "MCAppsViews.tla", "GatedSends"],
  ["TrafficBeforeNo.cfg", "MCAppsViews.tla", "NoSendAfterNo"],
  // 0.1.2, before the fixes of 0.1.3 (the two windows 0.1.2 documented).
  ["WindowBefore.cfg", "MCAppsViews.tla", "SendsOnlyWhileUsed"],
  ["CancelBefore.cfg", "MCAppsViews.tla", "NoAnswerAfterNo"],
  ["InstanceBefore.cfg", "MCAppsViews.tla", "SameInstance"],
  // Generations without the one-at-a-time order of /open and /close: a late
  // /open of an earlier generation replaces the newer page, so the order stays.
  ["RaceGen.cfg", "MCAppsViews.tla", "NoDeadViews"],
  // Witnesses: each outcome the consent properties judge does happen.
  ["WitnessNothingRuns.cfg", "AppsConsent.tla", "NothingRuns"],
  ["WitnessNothingSent.cfg", "AppsConsent.tla", "NothingSent"],
  ["WitnessNothingOpens.cfg", "AppsConsent.tla", "NothingOpens"],
  ["WitnessNothingSaved.cfg", "AppsConsent.tla", "NothingSaved"],
];

runChecks(import.meta.dirname, RUNS, { workers: "auto" });
