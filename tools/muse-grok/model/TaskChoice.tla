---------------------------- MODULE TaskChoice -------------------------------
EXTENDS Integers
CONSTANT Fault
\* One upstream question key on one handle. The publisher may change its meaning
\* before delivery. A write may reach it even when the acknowledgement is lost.
VARIABLES version, shown, attempted, deliveries, stale, cancelled
vars == <<version, shown, attempted, deliveries, stale, cancelled>>
Init == /\ version = 1 /\ shown = 0 /\ attempted = FALSE /\ deliveries = 0 /\ stale = FALSE /\ cancelled = FALSE
Present == /\ version > 0 /\ ~cancelled /\ ~attempted /\ shown' = version
           /\ UNCHANGED <<version, attempted, deliveries, stale, cancelled>>
Change == /\ version = 1 /\ version' = 2 /\ UNCHANGED <<shown, attempted, deliveries, stale, cancelled>>
Expire == /\ version > 0 /\ version' = 0 /\ UNCHANGED <<shown, attempted, deliveries, stale, cancelled>>
\* The publisher may continue to report the identical question after cancellation.
Cancel == /\ ~cancelled /\ cancelled' = TRUE /\ UNCHANGED <<version, shown, attempted, deliveries, stale>>
Send == \E acknowledged \in BOOLEAN :
        /\ shown > 0 /\ deliveries < 2 /\ (~cancelled \/ Fault = "ignore-cancel")
        /\ (version = shown \/ Fault = "skip-refresh")
        /\ (~attempted \/ Fault = "reuse")
        /\ deliveries' = deliveries + 1
        /\ attempted' = (acknowledged \/ Fault # "claim-after-ack")
        /\ stale' = (version # shown \/ cancelled)
        /\ UNCHANGED <<version, shown, cancelled>>
Next == Present \/ Change \/ Expire \/ Cancel \/ Send
FreshQuestion == ~stale
AtMostOnce == deliveries <= 1
NeverAnswered == deliveries = 0
=============================================================================
