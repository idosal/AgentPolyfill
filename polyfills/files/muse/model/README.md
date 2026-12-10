# Muse Files confirmation

A successful `Consume` represents one committed consent handoff. The session must
have approved its current question, the code prepared for dispatch must still identify
it, the policy digest must still match, and the permit must still be live. The deadline
includes the instant 15 minutes after issue. A different prompt after approval revokes
it. Before approval, an explicit decline clears the question. The trusted display must present the current question before a phrase can approve it. A prompt delivered
while off can only withdraw consent. A server observation of off clears all
outstanding questions. Startup clears approvals given under an earlier live instance
and preserves unanswered questions and approvals given with no live instance.

## Bounds and controls

One session represents one projection of a plugin database. Two digests represent
the question, server entry and Files settings. Three representative integers model
the seven-digit code space. The set of reserved codes survives replacement, dispatch,
purge and sweep. The packaged tests cover collisions between sessions that share one
database. The model covers attempts within the available code set. In the implementation
64 unsuccessful random draws make the request unavailable.

Two alternating nonzero instance numbers distinguish successive startups. Zero
denotes an approval with no live server or a question awaiting approval. Stopping
the server leaves the approval's recorded instance intact. The model covers one
live registration at a time. The process tests cover overlapping registrations, clean
unregistration and dead PIDs.

The model treats each SQLite write transaction as atomic. A held writer blocks other
writers. Release represents commit, rollback or process death. A timed-out hook can
withdraw the session's permit independently. A stored approval can therefore remain
visible in SQLite while it is already unusable. Prepare and dispatch are separate
actions. Expiry, a different question, a changed policy, purge or a failed prompt can
intervene. A sweep can remove an expired row while retaining the code history.

| Invariant | Negative controls |
|---|---|
| `CurrentUnrevokedYes` | Skip approval, keep a withdrawn approval, consume after expiry, ignore the independent permit, ignore purge |
| `SameBinding`, `SameQuestion` | Ignore the final binding or dispatch using a different question's code |
| `SingleUse` | Keep approval after dispatch |
| `OnlyCurrentPhraseApproves` | Skip display, accept other text or an expired phrase |
| `PreviouslyUnusedCode` | Reissue a reserved code |
| `SweepPreservesFresh` | Sweep a fresh question |
| `NoEarlierInstanceApproval` | Keep an approval stamped with the previous instance across startup |

The witness violates `NeverCalled` by reaching a successful handoff. The production
observations read the SQLite row, reservation history and permit after real store
operations, including the registered process and the approval's stored instance ID.
The lifecycle traces cover approval after stop followed by dispatch, and approval
before stop followed by a new question. Other traces cover phrase matching, both
sides of the deadline, repeat and stale dispatches, changes to arguments, server
entry and settings, purge, sweep, writer contention and independent withdrawal.
[Observation driver](observe.mjs)

The bound assumes SQLite's transaction and filesystem guarantees. Real concurrent
writers, process death, a racing sweep and fixture call counts have separate process
tests. The model ends at handoff and makes no claim about delivery after a crash,
network I/O, physical disk failure or same-user modification of the store.
[Process tests](../test/plugin-test.ts)
