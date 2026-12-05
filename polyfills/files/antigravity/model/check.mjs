import { runChecks } from "../../../../tools/formal-verification/check.mjs";

runChecks(import.meta.dirname, [
  ["bounded.cfg", "AntigravityTicket.tla", "holds"],
  ["control-ticket.cfg", "AntigravityTicket.tla", "OnlyWithTicket"],
  ["control-binding.cfg", "AntigravityTicket.tla", "OnlyMatchingCall"],
  ["control-expiry.cfg", "AntigravityTicket.tla", "OnlyFreshTicket"],
  ["control-reuse.cfg", "AntigravityTicket.tla", "SingleUse"],
  ["witness.cfg", "AntigravityTicket.tla", "NeverCalled"],
]);
