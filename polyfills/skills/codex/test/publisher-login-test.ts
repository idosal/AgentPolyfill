import test from 'node:test';
// @ts-expect-error The fixture exercises the helper as a separate process.
import { exercise } from '../../../skills/grok-bot/owner-login/test-fixtures/adapter.mjs';

test('publisher sign-in, decline, refresh, sign-out, refusal and unavailable Keychain', () => exercise('skills'));
