import { checkModel } from './everystate.mjs';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const models = [
    ['GrokPublicSkillRead', ['ApprovedCurrentFile', 'AtMostOneRead'], {
        'host-forwards-denial': 'ApprovedCurrentFile', 'stale-manifest': 'ApprovedCurrentFile',
        'lost-route': 'ApprovedCurrentFile', 'replay': 'AtMostOneRead' }],
    ['RoutineDelivery', ['NoAutomaticReplay', 'ExactRetryBody', 'OnlyAcceptedReads', 'UnsentRetained', 'RefusalNotDelivery'],
        { 'automatic-retry': 'NoAutomaticReplay', 'rebuilt-retry': 'ExactRetryBody', 'read-held': 'OnlyAcceptedReads',
          'resend-unclear': 'NoAutomaticReplay', 'keep-refusal': 'NoAutomaticReplay', 'accept-refusal': 'RefusalNotDelivery' }],
    ['TaskHandles', ['EnabledOnly', 'BoundHandle'], {
        'global-allowlist': 'EnabledOnly', 'expired-handle': 'BoundHandle', 'wrong-publisher': 'BoundHandle' }],
    ['TaskChoice', ['FreshQuestion', 'AtMostOnce'], {
        'skip-refresh': 'FreshQuestion', 'ignore-cancel': 'FreshQuestion', 'reuse': 'AtMostOnce', 'claim-after-ack': 'AtMostOnce' }],
    ['DiscoveryHandoff', ['DiscoveredEndpoint', 'ReadOnlyPlan'], {
        'unseen-endpoint': 'DiscoveredEndpoint', 'apply-plan': 'ReadOnlyPlan' }],
    ['SavedPublisherRecovery', ['FreshRoute'], {
        'keep-removed': 'FreshRoute', 'route-from-hint': 'FreshRoute', 'trust-old-address': 'FreshRoute' }],
    ['RememberPublisher', ['ConfirmedCache', 'ValidRoute'], {
        'keep-cancelled': 'ConfirmedCache', 'ignore-origin': 'ConfirmedCache', 'activate-on-restart': 'ValidRoute' }],
    ['SkillApproval', ['ScopedVerifiedFile'], {
        'other-session': 'ScopedVerifiedFile', 'wrong-source': 'ScopedVerifiedFile',
        'unlisted-file': 'ScopedVerifiedFile', 'unchecked-bytes': 'ScopedVerifiedFile' }],
    ['NativeSkillRead', ['SingleRequest','ApprovedBytes','LiveRead'], { 'reuse':'SingleRequest','other-file':'ApprovedBytes','stale':'ApprovedBytes','late-click':'LiveRead','old-route':'LiveRead' }],
    ['AttachedMonitor', ['ApprovedPolling', 'UnreadFeedHeld', 'ScopedSingleRead'], {
        'early-poll': 'ApprovedPolling', 'close-on-send': 'UnreadFeedHeld', 'ignore-revocation': 'ScopedSingleRead' }],
    ['CloudRoutineCheck', ['NoFailureWhileUp', 'NoRepeat', 'NoSilentLoss', 'NoFalseAlarm'], {
        'wait-for-publisher': 'NoFailureWhileUp', 'report-waiting': 'NoRepeat', 'notify-early': 'NoFalseAlarm',
        'baseline-on-resave': 'NoSilentLoss' }],
    ['WatchConfirmation', ['OneUseAtNamedEndpoint'], {
        'ignore-endpoint': 'OneUseAtNamedEndpoint', 'keep-confirmation': 'OneUseAtNamedEndpoint' }],
    ['WorkerWakeDelivery', ['NoSecondRun', 'NoFalseDelivery'], {
        'retry-unclear': 'NoSecondRun', 'ignore-read': 'NoSecondRun', 'restart-resend': 'NoSecondRun',
        'late-read': 'NoSecondRun' }]
];
const cwd = mkdtempSync(join(tmpdir(), 'host-kit-models-'));
try {
    for (const [model, invariants, faults] of models) {
        writeFileSync(join(cwd, model + '.tla'), readFileSync(new URL(model + '.tla', import.meta.url)));
        for (const [fault, expected] of [['none', null], ...Object.entries(faults)]) {
            const config = model + '-' + fault + '.cfg';
            writeFileSync(join(cwd, config), ['INIT Init', 'NEXT Next', 'CONSTANT Fault = "' + fault + '"',
                'INVARIANT ' + invariants.join(' '), 'CHECK_DEADLOCK FALSE', ''].join('\n'));
            const count = checkModel(cwd, model, config, expected);
            console.log(model + ' / ' + fault + ' — ' + (expected ? 'detected ' + expected : 'all invariants hold') +
                ' (' + count + ' distinct states)');
        }
    }
    writeFileSync(join(cwd, 'choice-witness.cfg'), 'INIT Init\nNEXT Next\nCONSTANT Fault = "none"\nINVARIANT NeverAnswered\nCHECK_DEADLOCK FALSE\n');
    checkModel(cwd, 'TaskChoice', 'choice-witness.cfg', 'NeverAnswered');
    writeFileSync(join(cwd, 'recovery-witness.cfg'), 'INIT Init\nNEXT Next\nCONSTANT Fault = "none"\nINVARIANT NeverReportsPaused\nCHECK_DEADLOCK FALSE\n');
    checkModel(cwd, 'CloudRoutineCheck', 'recovery-witness.cfg', 'NeverReportsPaused');
    writeFileSync(join(cwd, 'worker-wake-witness.cfg'), 'INIT Init\nNEXT Next\nCONSTANT Fault = "none"\nINVARIANT NeverRecoversAlone\nCHECK_DEADLOCK FALSE\n');
    checkModel(cwd, 'WorkerWakeDelivery', 'worker-wake-witness.cfg', 'NeverRecoversAlone');
    console.log('WorkerWakeDelivery / witness — an unclear batch reaches one run after the wait without the operator');
    writeFileSync(join(cwd, 'EventsGrant.tla'), readFileSync(new URL('EventsGrant.tla', import.meta.url)));
    const grantConfig = readFileSync(new URL('EventsGrant.cfg', import.meta.url), 'utf8');
    for (const [name, contents, expected] of [
        ['normal', grantConfig, null],
        ['disabled-check', grantConfig.replace('CheckAuthorization = TRUE', 'CheckAuthorization = FALSE'), 'NoUnauthorizedDelivery'],
        ['delivery-witness', grantConfig.replace('INVARIANT NoUnauthorizedDelivery', 'INVARIANT NoUnauthorizedDelivery NeverDelivers'), 'NeverDelivers']
    ]) {
        const file = 'EventsGrant-' + name + '.cfg';
        writeFileSync(join(cwd, file), contents);
        console.log('EventsGrant / ' + name + ' (' + checkModel(cwd, 'EventsGrant', file, expected) + ' distinct states)');
    }
    // Replay the same ordered actions asserted by the packaged watcher test, and by the watcher's
    // refusal test. The model must reach the final observation as well as satisfy the ordinary
    // safety invariants on the way.
    const replays = [
        ['LostAckReplay', JSON.parse(readFileSync(new URL('lost-ack.json', import.meta.url))), 'through = 2 /\\ {1} \\in exposed',
            'Lost-ack replay reached the operator-confirmed first batch and accepted second batch.'],
        ['RefusedRestartReplay', ['Append', 'Reserve', 'Post', 'Refuse', 'Crash', 'Restart', 'Resend', 'Post', 'Accept'], 'through = 1 /\\ sends = 2',
            'Refused-restart replay sent the refused batch again after a restart, and it was accepted.']
    ];
    for (const [name, trace, reached, message] of replays) {
        const next = trace.map((action, i) => {
            if (!['Append', 'Reserve', 'Post', 'Refuse', 'Resend', 'Crash', 'Restart', 'Accept', 'Read'].includes(action)) throw Error('Unknown trace action');
            return `    \\/ /\\ step = ${i} /\\ ${action} /\\ step' = step + 1`;
        }).join('\n');
        const replay = ['---- MODULE ' + name + ' ----', 'EXTENDS RoutineDelivery', 'VARIABLE step',
            'Start == Init /\\ step = 0', 'Advance ==', next,
            `Unreached == ~(step = ${trace.length} /\\ ${reached})`, '===='].join('\n');
        writeFileSync(join(cwd, name + '.tla'), replay);
        writeFileSync(join(cwd, name + '.cfg'), 'INIT Start\nNEXT Advance\nCONSTANT Fault = "none"\nINVARIANT NoAutomaticReplay ExactRetryBody OnlyAcceptedReads UnsentRetained RefusalNotDelivery Unreached\nCHECK_DEADLOCK FALSE\n');
        checkModel(cwd, name, name + '.cfg', 'Unreached');
        console.log(message);
    }

} finally {
    rmSync(cwd, { recursive: true, force: true });
}
