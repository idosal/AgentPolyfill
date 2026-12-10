// Synchronization points for the multi-process store tests. stdin EOF releases a held transaction.
import { readFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { askTyped, consume, CONFIRM_TTL_MS, sweep } from '../src/confirm.ts';

const [op, base, session, value] = process.argv.slice(2);
function line(value) { writeSync(1, JSON.stringify(value) + '\n'); }
function hold() { line('holding'); readFileSync(0); }
switch (op) {
    case 'hold': {
        const db = new DatabaseSync(join(base, 'files-confirmation.sqlite'));
        db.exec('BEGIN IMMEDIATE');
        hold();
        db.close();
        break;
    }
    case 'consume':
        line('started');
        line(consume(base, session, Number(value), () => 'current'));
        break;
    case 'replace':
        line(askTyped(base, session, 'shop', 'orders', 'New question', '', {
            now: () => CONFIRM_TTL_MS + 2,
            drawCode: () => { hold(); return 1000002; }
        }));
        break;
    case 'hold-sweep':
        sweep(base, () => { hold(); return CONFIRM_TTL_MS + 2; });
        line('swept');
        break;
    case 'sweep':
        line('started');
        sweep(base, () => CONFIRM_TTL_MS + 2);
        line('swept');
        break;
    default: throw Error('Unknown worker operation');
}
