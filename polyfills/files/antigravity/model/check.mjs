import { runChecks } from "../../../../tools/formal-verification/check.mjs";

runChecks(import.meta.dirname, [
  ["bundled-owners.cfg", "BundledTickets.tla", "holds"],
  ["bundled-shared.cfg", "BundledTickets.tla", "TicketBoundToOwner"],
  ["bundled-witness.cfg", "BundledTickets.tla", "NeverUsed"],
  ["bounded.cfg", "AntigravityTicket.tla", "holds"],
  ["control-ticket.cfg", "AntigravityTicket.tla", "OnlyWithTicket"],
  ["control-binding.cfg", "AntigravityTicket.tla", "OnlyMatchingCall"],
  ["control-expiry.cfg", "AntigravityTicket.tla", "OnlyFreshTicket"],
  ["control-reuse.cfg", "AntigravityTicket.tla", "SingleUse"],
  ["witness.cfg", "AntigravityTicket.tla", "NeverCalled"],
]);
