---- MODULE ViewBinding ----
EXTENDS Naturals
CONSTANT CheckConnection
\* One receipt captures the native client and resource URI of the originating call.
\* A second connection can publish the same URI, or a refresh can replace it.
Ids == {1, 2}
\* A bundled receipt also belongs to one serving group. Withdrawal is final for that group.
VARIABLES permitted, client, uri, connected, origin, resource, read, correct
vars == <<permitted, client, uri, connected, origin, resource, read, correct>>
Init == /\ permitted = TRUE /\ client = 1 /\ uri = 1 /\ connected = TRUE /\ origin = 0 /\ resource = 0
        /\ read = FALSE /\ correct = TRUE
Open == /\ permitted /\ origin = 0 /\ connected /\ origin' = client /\ resource' = uri
        /\ UNCHANGED <<permitted, client, uri, connected, read, correct>>
Replace(c) == /\ client' = c /\ UNCHANGED <<permitted, uri, connected, origin, resource, read, correct>>
Refresh(u) == /\ uri' = u /\ UNCHANGED <<permitted, client, connected, origin, resource, read, correct>>
Connect(b) == /\ connected' = b /\ UNCHANGED <<permitted, client, uri, origin, resource, read, correct>>
Use == /\ permitted /\ origin # 0 /\ connected /\ uri = resource /\ (~CheckConnection \/ client = origin)
       /\ read' = TRUE /\ correct' = (correct /\ permitted /\ client = origin /\ uri = resource)
       /\ UNCHANGED <<permitted, client, uri, connected, origin, resource>>
Withdraw == /\ permitted /\ permitted' = FALSE
            /\ UNCHANGED <<client, uri, connected, origin, resource, read, correct>>
Next == Open \/ Use \/ Withdraw \/ (\E x \in Ids: Replace(x) \/ Refresh(x)) \/ (\E b \in BOOLEAN: Connect(b))
Spec == Init /\ [][Next]_vars
OriginalView == correct
NeverRead == ~read
====
