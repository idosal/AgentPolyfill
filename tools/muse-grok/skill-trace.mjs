import { checkModel } from './model/everystate.mjs';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The packaged-adapter test records the same ordered actions after observing each result.
export const actions = ['Ask', 'Decline', 'Ask', 'Allow', 'ReadFile', 'Change', 'Reopen', 'Ask', 'Allow', 'ReadFile'];

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const cwd = mkdtempSync(join(tmpdir(), 'skill-approval-replay-'));
    try {
        const file = process.env.MUSE_GROK_TEST_KIT ? join(process.env.MUSE_GROK_TEST_KIT, 'tools/muse-grok/model/SkillApproval.tla') : new URL('./model/SkillApproval.tla', import.meta.url);
        copyFileSync(file, join(cwd, 'SkillApproval.tla'));
        const constraints = ["request'[1] = 1", 'grants[1] = None', "request'[1] = 2", "grants'[2] = <<1,1>>",
            "disclosed' = {<<<<1,1>>,<<1,1>>,TRUE,TRUE>>}", "version' = 2 /\\ target' = 1", "grants'[2] = None",
            "request'[1] = 2", "grants'[2] = <<1,2>>", "disclosed' = {<<<<1,2>>,<<1,2>>,TRUE,TRUE>>}"];
        const steps = actions.map((a,i) => `    \\/ /\\ step = ${i} /\\ ${a} /\\ ${constraints[i]} /\\ step' = step + 1`);
        writeFileSync(join(cwd,'SkillReplay.tla'), ['---- MODULE SkillReplay ----','EXTENDS SkillApproval','VARIABLE step',
            'Start == Init /\\ step = 0','Advance ==',...steps,`Unreached == step # ${actions.length}`,'===='].join('\n'));
        writeFileSync(join(cwd,'SkillReplay.cfg'),'INIT Start\nNEXT Advance\nCONSTANT Fault = "none"\nINVARIANT ScopedVerifiedFile Unreached\nCHECK_DEADLOCK FALSE\n');
        checkModel(cwd, 'SkillReplay', 'SkillReplay.cfg', 'Unreached');
        console.log('SkillApproval reached a decline, a session-scoped verified read, a manifest change and a new verified read after reopening.');
    } finally { rmSync(cwd,{recursive:true,force:true}); }
}
