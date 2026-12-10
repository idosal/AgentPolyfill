import { runChecks } from "../../../../tools/formal-verification/check.mjs";

runChecks(import.meta.dirname, [
  ["bounded.cfg", "HermesChooser.tla", "holds"],
  ["control-offer.cfg", "HermesChooser.tla", "LastPageOffersCall"],
  ["control-answer.cfg", "HermesChooser.tla", "FinalPageApproved"],
  ["control-pages.cfg", "HermesChooser.tla", "AllPartsShown"],
  ["control-initial-grant.cfg", "HermesChooser.tla", "ConfigurationMatches"],
  ["control-final-grant.cfg", "HermesChooser.tla", "ConfigurationMatches"],
  ["control-deadline.cfg", "HermesChooser.tla", "WithinDeadline"],
  ["witness.cfg", "HermesChooser.tla", "NeverApprovedAllThree"],
  ["control-unoffered-answer.cfg", "HermesChooser.tla", "OfferedAnswer"],
]);
