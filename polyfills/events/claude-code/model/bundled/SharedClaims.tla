---- MODULE SharedClaims ----
EXTENDS Naturals
CONSTANT Fault
Sessions == {1, 2}
Copies == {1, 2}
Owners == {1, 2}
Slot(s, p) == 2 * (s - 1) + p

\* Four live read results in session and owner order. A dead holder reads as zero.
VARIABLES holders, alive, result, available
Init == /\ holders = <<0, 0, 0, 0>> /\ alive = Copies /\ result = {} /\ available = {}
Take(s, c, batch) ==
    LET requested == IF batch = 3 THEN Owners ELSE {batch}
        free == {p \in requested : holders[Slot(s, p)] = 0}
        taken == IF Fault = "partial-batch" /\ free = Owners THEN {1} ELSE free
    IN /\ c \in alive
       /\ holders' = [i \in 1..4 |-> IF \E p \in taken : Slot(s,p) = i THEN c ELSE holders[i]]
       /\ result' = taken /\ available' = free /\ UNCHANGED alive
Release(s, c, p) ==
    LET owned == holders[Slot(s,p)] = c
    IN /\ c \in alive
       /\ holders' = IF owned THEN [holders EXCEPT ![Slot(s,p)] = 0] ELSE holders
       /\ result' = IF owned THEN {p} ELSE {}
       /\ available' = result' /\ UNCHANGED alive
Exit(c) ==
    /\ c \in alive /\ alive' = alive \ {c}
    /\ holders' = [i \in 1..4 |-> IF holders[i] = c THEN 0 ELSE holders[i]]
    /\ result' = {} /\ available' = {}
Next ==
    \/ \E s \in Sessions, c \in Copies, batch \in 1..3 : Take(s, c, batch)
    \/ \E s \in Sessions, c \in Copies, p \in Owners : Release(s, c, p)
    \/ \E c \in Copies : Exit(c)
BatchAcquisition == result = available
NeverTookBatch == result # Owners
====
