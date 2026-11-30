--------------------- MODULE SavedPublisherRecovery ----------------------
EXTENDS Integers
CONSTANT Fault
VARIABLES saved, cache, route, proof
vars == <<saved,cache,route,proof>>
Publishers == {"A","B"}
Endpoints == {1,2}
Empty == [p \in Publishers |-> 0]
Init == /\ saved = Empty /\ cache = Empty /\ route = Empty /\ proof = Empty

\* An observed change in the complete installed inventory invalidates that row.
Change(p, s) ==
    /\ saved[p] # s
    /\ saved' = [saved EXCEPT ![p] = s]
    /\ route' = IF Fault = "keep-removed" THEN route ELSE [route EXCEPT ![p] = 0]
    /\ proof' = [proof EXCEPT ![p] = 0]
    /\ cache' = IF s = 0 THEN [cache EXCEPT ![p] = 0] ELSE cache

\* A deliberate inspection of the exact saved URL can enroll a new publisher.
Confirm(p) ==
    /\ saved[p] # 0
    /\ cache' = [cache EXCEPT ![p] = saved[p]]
    /\ route' = [route EXCEPT ![p] = saved[p]]
    /\ proof' = [proof EXCEPT ![p] = saved[p]]
    /\ UNCHANGED saved
Restart ==
    /\ route' = IF Fault = "route-from-hint" THEN cache ELSE Empty
    /\ proof' = Empty /\ UNCHANGED <<saved,cache>>

\* Startup can inspect a remembered row. A title and a Website alone carry no URL proof.
Recheck(p) ==
    /\ cache[p] # 0 /\ saved[p] # 0
    /\ LET target == IF cache[p] = saved[p] \/ Fault = "trust-old-address" THEN cache[p] ELSE 0 IN
        /\ route' = [route EXCEPT ![p] = target]
        /\ cache' = [cache EXCEPT ![p] = target]
        /\ proof' = [proof EXCEPT ![p] = IF target = saved[p] THEN target ELSE 0]
    /\ UNCHANGED saved
Next == Restart \/ \E p \in Publishers :
    Confirm(p) \/ Recheck(p) \/ (\E s \in (Endpoints \cup {0}) : Change(p,s))
FreshRoute == \A p \in Publishers : route[p] = 0 \/ (route[p] = proof[p] /\ route[p] = saved[p])
=============================================================================
