// Both Codex adapters use the same publisher session and consent protocol.
import {runChecks} from '../../../../tools/formal-verification/check.mjs';

runChecks(import.meta.dirname, [
    ['Account.cfg', 'AccountInventory.tla', 'holds'],
    ['AccountCache.cfg', 'AccountInventory.tla', 'ConfirmedOnly'],
    ['AccountNotify.cfg', 'AccountInventory.tla', 'SupportedRefresh'],
    ['AccountFull.cfg', 'AccountInventory.tla', 'FullTakesOver'],
    ['Normal.cfg', 'PublisherLogin.tla', 'holds'],
    ['IgnoredDecline.cfg', 'PublisherLogin.tla', 'GrantedWithConsent'],
    ['UnattendedOrLocked.cfg', 'PublisherLogin.tla', 'BrowserNeedsApprovalAndKeychain'],
    ['WrongBinding.cfg', 'PublisherLogin.tla', 'ScopedSend'],
    ['DeliveryWitness.cfg', 'PublisherLogin.tla', 'NoDelivery']
]);
