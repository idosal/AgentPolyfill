import { runChecks } from '../../../../tools/formal-verification/check.mjs';

runChecks(import.meta.dirname, [
    ['bounded.cfg', 'TypedAnswer.tla', 'holds'],
    ['control.cfg', 'TypedAnswer.tla', 'PersonTyped'],
    ['control-session.cfg', 'TypedAnswer.tla', 'PersonTyped'],
    ['control-replay.cfg', 'TypedAnswer.tla', 'AtMostOnce'],
    ['witness.cfg', 'TypedAnswer.tla', 'NeverSent']
]);
