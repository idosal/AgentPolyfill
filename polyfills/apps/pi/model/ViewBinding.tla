---- MODULE ViewBinding ----
EXTENDS Naturals
CONSTANT CheckConnection
\* One receipt captures the native client and resource URI of the originating call.
\* A second connection can publish the same URI, or a refresh can replace it.
Ids == {1, 2}
VARIABLES client, uri, connected, origin, resource, read, correct
vars == <<client, uri, connected, origin, resource, read, correct>>
Init == /\ client = 1 /\ uri = 1 /\ connected = TRUE /\ origin = 0 /\ resource = 0
        /\ read = FALSE /\ correct = TRUE
Open == /\ origin = 0 /\ connected /\ origin' = client /\ resource' = uri
        /\ UNCHANGED <<client, uri, connected, read, correct>>
Replace(c) == /\ client' = c /\ UNCHANGED <<uri, connected, origin, resource, read, correct>>
Refresh(u) == /\ uri' = u /\ UNCHANGED <<client, connected, origin, resource, read, correct>>
Connect(b) == /\ connected' = b /\ UNCHANGED <<client, uri, origin, resource, read, correct>>
Use == /\ origin # 0 /\ connected /\ uri = resource /\ (~CheckConnection \/ client = origin)
       /\ read' = TRUE /\ correct' = (correct /\ client = origin /\ uri = resource)
       /\ UNCHANGED <<client, uri, connected, origin, resource>>
Next == Open \/ Use \/ (\E x \in Ids: Replace(x) \/ Refresh(x)) \/ (\E b \in BOOLEAN: Connect(b))
Spec == Init /\ [][Next]_vars
OriginalView == correct
NeverRead == ~read
====
