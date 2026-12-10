import { runChecks } from '../../../../tools/formal-verification/check.mjs';

runChecks(import.meta.dirname, [
    ['bounded.cfg', 'TerminalView.tla', 'holds'],
    ['control.cfg', 'TerminalView.tla', 'SameView'],
    ['witness.cfg', 'TerminalView.tla', 'NeverCalled']
]);
