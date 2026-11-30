------------------------ MODULE RememberPublisher ------------------------
EXTENDS Integers
CONSTANT Fault
VARIABLES typed, draft, row, cache, route, witnessed, verified
vars == <<typed,draft,row,cache,route,witnessed,verified>>
Sites == {1,2}
Init == /\ typed = 0 /\ draft = 0 /\ row = 0 /\ cache = 0
        /\ route = 0 /\ witnessed = {} /\ verified = FALSE
Enter == /\ row = 0 /\ \E s \in Sites : typed' = s
         /\ draft' = typed' /\ UNCHANGED <<row,cache,route,witnessed,verified>>
\* An unchanged full inventory after the form closes discards the pending input.
Cancel == /\ row = 0 /\ typed' = 0 /\ draft' = IF Fault = "keep-cancelled" THEN draft ELSE 0
          /\ UNCHANGED <<row,cache,route,witnessed,verified>>
\* One matching newly connected row; its Website may have a different origin.
Install == /\ row = 0 /\ \E s \in Sites : row' = s
           /\ witnessed' = IF typed = row' THEN {row'} ELSE {}
           /\ typed' = 0 /\ UNCHANGED <<draft,cache,route,verified>>
Inspect == /\ row \in Sites
           /\ cache' = IF draft = row \/ (Fault = "ignore-origin" /\ draft # 0) THEN draft ELSE cache
           /\ route' = IF cache' = row THEN row ELSE 0
           /\ draft' = 0 /\ verified' = TRUE /\ UNCHANGED <<typed,row,witnessed>>
Restart == /\ typed' = 0 /\ draft' = 0
           /\ route' = IF Fault = "activate-on-restart" THEN cache ELSE 0
           /\ verified' = FALSE /\ UNCHANGED <<row,cache,witnessed>>
Remove == /\ row' = 0 /\ cache' = 0 /\ route' = 0 /\ typed' = 0 /\ draft' = 0
          /\ witnessed' = {} /\ verified' = FALSE
Next == Enter \/ Cancel \/ Install \/ Inspect \/ Restart \/ Remove
ConfirmedCache == cache = 0 \/ cache \in witnessed
ValidRoute == route = 0 \/ (verified /\ route = row /\ route = cache)
=============================================================================
