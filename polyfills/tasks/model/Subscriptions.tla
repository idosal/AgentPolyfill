---- MODULE Subscriptions ----
EXTENDS Naturals
CONSTANT CheckRoute, CheckLive
\* A poll may overlap an acknowledged stream. Its reply or a late push may
\* arrive after completion, withdrawal, cancellation or subscription loss.
VARIABLES phase, pending, open, wakes, wrong, closed
vars == <<phase, pending, open, wakes, wrong, closed>>
Init == /\ phase = "awaiting" /\ pending = TRUE /\ open = TRUE
        /\ wakes = 0 /\ wrong = FALSE /\ closed = FALSE
Ack == /\ phase = "awaiting" /\ phase' = "live"
       /\ UNCHANGED <<pending, open, wakes, wrong, closed>>
Drop == /\ phase # "polling" /\ phase' = "polling"
        /\ UNCHANGED <<pending, open, wakes, wrong, closed>>
Cancel == /\ open /\ open' = FALSE /\ closed' = TRUE
          /\ UNCHANGED <<phase, pending, wakes, wrong>>
Finish == /\ wakes < 2 /\ wakes' = wakes + 1 /\ open' = FALSE
Push == \E matches \in BOOLEAN:
           /\ (~CheckRoute \/ (matches /\ phase = "live"))
           /\ (~CheckLive \/ open)
           /\ Finish /\ wrong' = (wrong \/ ~matches \/ phase # "live")
           /\ UNCHANGED <<phase, pending, closed>>
Poll == /\ pending /\ pending' = FALSE
        /\ IF CheckLive /\ ~open THEN UNCHANGED <<wakes, open>> ELSE Finish
        /\ UNCHANGED <<phase, wrong, closed>>
Next == Ack \/ Drop \/ Cancel \/ Push \/ Poll
Spec == Init /\ [][Next]_vars
Bound == ~wrong
Once == wakes <= 1 /\ (closed => wakes = 0)
NoPush == ~(phase = "live" /\ pending /\ wakes = 1)
NoFallback == ~(phase = "polling" /\ ~pending /\ wakes = 1)
====
