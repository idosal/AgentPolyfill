// Both Codex adapters use the same publisher session and consent protocol.
import {runChecks} from '../../../../tools/formal-verification/check.mjs';

runChecks(import.meta.dirname, [
    ['Normal.cfg', 'PublisherLogin.tla', 'holds'],
    ['IgnoredDecline.cfg', 'PublisherLogin.tla', 'GrantedWithConsent'],
    ['UnattendedOrLocked.cfg', 'PublisherLogin.tla', 'BrowserNeedsApprovalAndKeychain'],
    ['WrongBinding.cfg', 'PublisherLogin.tla', 'ScopedSend'],
    ['DeliveryWitness.cfg', 'PublisherLogin.tla', 'NoDelivery']
]);
