import { runChecks } from "../../../../tools/formal-verification/check.mjs";

runChecks(import.meta.dirname, [
  ["bounded.cfg", "MuseConfirmation.tla", "holds"],
  ["control-require-yes.cfg", "MuseConfirmation.tla", "CurrentUnrevokedYes"],
  ["control-revoke.cfg", "MuseConfirmation.tla", "CurrentUnrevokedYes"],
  ["control-consume-expired.cfg", "MuseConfirmation.tla", "CurrentUnrevokedYes"],
  ["control-binding.cfg", "MuseConfirmation.tla", "SameBinding"],
  ["control-reuse.cfg", "MuseConfirmation.tla", "SingleUse"],
  ["control-display.cfg", "MuseConfirmation.tla", "OnlyCurrentPhraseApproves"],
  ["control-phrase.cfg", "MuseConfirmation.tla", "OnlyCurrentPhraseApproves"],
  ["control-expired-phrase.cfg", "MuseConfirmation.tla", "OnlyCurrentPhraseApproves"],
  ["control-code.cfg", "MuseConfirmation.tla", "PreviouslyUnusedCode"],
  ["control-permit.cfg", "MuseConfirmation.tla", "CurrentUnrevokedYes"],
  ["control-purge.cfg", "MuseConfirmation.tla", "CurrentUnrevokedYes"],
  ["control-earlier-instance.cfg", "MuseConfirmation.tla", "NoEarlierInstanceApproval"],
  ["control-sweep.cfg", "MuseConfirmation.tla", "SweepPreservesFresh"],
  ["control-stale-ready.cfg", "MuseConfirmation.tla", "SameQuestion"],
  ["witness.cfg", "MuseConfirmation.tla", "NeverCalled"],
]);
