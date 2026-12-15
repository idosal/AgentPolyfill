---- MODULE PairedTools ----
EXTENDS Naturals
\* One launcher, two families, two requests and two servers with the same tool
\* name. Only server 1 belongs to this launcher. Each request gets a unique
\* form and may be cancelled while its sibling remains live.
CONSTANT BindServer, BindForm, CheckActive
Families == {1, 2}
Requests == {1, 2}
Servers == {1, 2}
VARIABLES active, family, server, pending, approved, done, wrong
vars == <<active, family, server, pending, approved, done, wrong>>
Init == /\ active = Families
        /\ family = [r \in Requests |-> 0]
        /\ server = [r \in Requests |-> 0]
        /\ pending = {} /\ approved = {} /\ done = {} /\ wrong = FALSE
Open(r,f,s) == /\ family[r] = 0 /\ f \in active
               /\ (~BindServer \/ s = 1)
               /\ family' = [family EXCEPT ![r] = f]
               /\ server' = [server EXCEPT ![r] = s]
               /\ pending' = pending \cup {r}
               /\ UNCHANGED <<active, approved, done, wrong>>
Approve(r) == /\ r \in pending /\ r \notin approved
              /\ approved' = approved \cup {r}
              /\ UNCHANGED <<family, server, pending, active, done, wrong>>
Cancel(r) == /\ r \in pending /\ pending' = pending \ {r}
             /\ approved' = approved \ {r}
             /\ UNCHANGED <<family, server, active, done, wrong>>
Native(f) == /\ f \in active /\ active' = active \ {f}
             /\ UNCHANGED <<family, server, pending, approved, done, wrong>>
Dispatch(r) == /\ r \in pending /\ (IF BindForm THEN r \in approved ELSE approved /= {})
               /\ (~CheckActive \/ family[r] \in active)
               /\ wrong' = (wrong \/ r \notin approved \/ family[r] \notin active \/ r \in done)
               /\ pending' = pending \ {r} /\ approved' = approved \ {r}
               /\ done' = done \cup {r}
               /\ UNCHANGED <<family, server, active>>
Next == \/ \E r \in Requests, f \in Families, s \in Servers: Open(r,f,s)
        \/ \E r \in Requests: Approve(r) \/ Cancel(r) \/ Dispatch(r)
        \/ \E f \in Families: Native(f)
Spec == Init /\ [][Next]_vars
OnlyOwnServer == \A r \in done: server[r] = 1
OnlyLiveApproval == ~wrong
NoBoth == done /= Requests
====
