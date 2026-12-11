import { runChecks } from '../../../../tools/formal-verification/check.mjs';

runChecks(import.meta.dirname, [
    ['bounded.cfg','MobileGateway.tla','holds'],
    ['replay-control.cfg','MobileGateway.tla','OneClaimPerIssue'],
    ['witness.cfg','MobileGateway.tla','NeverDelivered'],
]);
