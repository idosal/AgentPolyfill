---------------------------- MODULE TaskChoice -------------------------------
EXTENDS Integers
CONSTANT Fault
\* One upstream question key on one handle. The publisher may change its meaning
\* before delivery. A write may reach it even when the acknowledgement is lost.
VARIABLES version, shown, attempted, deliveries, stale
vars == <<version, shown, attempted, deliveries, stale>>
Init == /\ version = 1 /\ shown = 0 /\ attempted = FALSE /\ deliveries = 0 /\ stale = FALSE
Present == /\ version > 0 /\ ~attempted /\ shown' = version
           /\ UNCHANGED <<version, attempted, deliveries, stale>>
Change == /\ version = 1 /\ version' = 2 /\ UNCHANGED <<shown, attempted, deliveries, stale>>
Expire == /\ version > 0 /\ version' = 0 /\ UNCHANGED <<shown, attempted, deliveries, stale>>
Send == \E acknowledged \in BOOLEAN :
        /\ shown > 0 /\ deliveries < 2
        /\ (version = shown \/ Fault = "skip-refresh")
        /\ (~attempted \/ Fault = "reuse")
        /\ deliveries' = deliveries + 1
        /\ attempted' = (acknowledged \/ Fault # "claim-after-ack")
        /\ stale' = (version # shown)
        /\ UNCHANGED <<version, shown>>
Next == Present \/ Change \/ Expire \/ Send
FreshQuestion == ~stale
AtMostOnce == deliveries <= 1
NeverAnswered == deliveries = 0
=============================================================================
