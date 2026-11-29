---- MODULE SessionTasks ----
EXTENDS Naturals
CONSTANT SeparateStores
\* Two sessions can independently assign the same short local ID to different
\* remote tasks. A lookup after reopening uses only the current session's file.
Sessions == {1, 2}
VARIABLES disk, created, lastReader, lastResult
vars == <<disk, created, lastReader, lastResult>>
Slot(s) == IF SeparateStores THEN s ELSE 1
Init == /\ disk = [s \in Sessions |-> 0] /\ created = {} /\ lastReader = 0 /\ lastResult = 0
Start(s) == /\ s \notin created /\ disk' = [disk EXCEPT ![Slot(s)] = s]
            /\ created' = created \cup {s} /\ UNCHANGED <<lastReader, lastResult>>
Lookup(s) == /\ lastReader' = s /\ lastResult' = disk[Slot(s)] /\ UNCHANGED <<disk, created>>
Next == \E s \in Sessions: Start(s) \/ Lookup(s)
Spec == Init /\ [][Next]_vars
SessionIsolation == lastResult = 0 \/ lastResult = lastReader
DurableHandle == \A s \in created: disk[Slot(s)] = s
NoResult == lastResult = 0
====
