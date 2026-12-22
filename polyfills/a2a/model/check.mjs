import { runChecks } from "../../../tools/formal-verification/check.mjs";

runChecks(import.meta.dirname, [
  ["grok.cfg", "A2AReplay.tla", "holds"],
  ["tagged.cfg", "A2AReplay.tla", "holds"],
  ["deduplicating.cfg", "A2AReplay.tla", "holds"],
  ["no-id.cfg", "A2AReplay.tla", "NoWrongQuestion"],
  ["no-remote-dedup.cfg", "A2AReplay.tla", "AtMostOneEffect"],
  ["release-uncertain.cfg", "A2AReplay.tla", "AtMostOneEffect"],
]);
