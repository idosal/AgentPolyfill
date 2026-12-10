---- MODULE CardInstall ----
EXTENDS Naturals
CONSTANT ReplanAfterApproval
\* One proposed add, two valid endpoints for the same identifier. Discovery can refresh
\* the displayed card while the host waits for a decision or for the write.
Plans == {1, 2}
VARIABLES offered, review, approved, written, phase
vars == <<offered, review, approved, written, phase>>
Init == /\ offered = 0 /\ review = 0 /\ approved = 0 /\ written = 0 /\ phase = "idle"
Discover(p) == /\ offered' = p /\ UNCHANGED <<review, approved, written, phase>>
Prepare == /\ phase = "idle" /\ offered \in Plans /\ review' = offered /\ phase' = "ask"
           /\ UNCHANGED <<offered, approved, written>>
Answer(yes) == /\ phase = "ask" /\ approved' = IF yes THEN review ELSE 0
               /\ phase' = (IF yes THEN "ready" ELSE "done") /\ UNCHANGED <<offered, review, written>>
Write == /\ phase = "ready" /\ written' = IF ReplanAfterApproval THEN offered ELSE review
         /\ phase' = "done" /\ UNCHANGED <<offered, review, approved>>
Next == (\E p \in Plans: Discover(p)) \/ Prepare \/ (\E yes \in BOOLEAN: Answer(yes)) \/ Write
Spec == Init /\ [][Next]_vars
OnlyReviewedPlan == written = 0 \/ (written = review /\ written = approved)
NeverWritten == written = 0
====
