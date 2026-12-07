import { runChecks } from '../../../../tools/formal-verification/check.mjs';

runChecks(import.meta.dirname, [
    ['bounded.cfg', 'CounterView.tla', 'holds'],
    ['control.cfg', 'CounterView.tla', 'SameReceipt'],
    ['witness.cfg', 'CounterView.tla', 'NeverIncremented']
]);
