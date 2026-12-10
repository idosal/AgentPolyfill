---- MODULE TerminalView ----
\* The OpenCode terminal form: a person opens apps from two sessions into the
\* one side panel, switches sessions and closes the panel while an app's tool
\* call waits for approval. After the person approves, the form sends the call
\* only if the app that asked is still the one in the panel, in the session it
\* came from (Recheck). OpenCode then runs it under its own rules.
EXTENDS Naturals
CONSTANT Recheck
Sessions == {"a", "b"}
Views == 1..3
VARIABLES screen, shown, owner, opened, pending, sent, correct
vars == <<screen, shown, owner, opened, pending, sent, correct>>

Current(v) == v # 0 /\ shown = v /\ screen = owner[v]

Init == /\ screen = "a" /\ shown = 0 /\ owner = [v \in Views |-> "a"] /\ opened = 0
        /\ pending = 0 /\ sent = 0 /\ correct = TRUE

\* /mcp-app opens a new view of the screen's session, replacing the panel's.
Open == /\ opened < 3 /\ opened' = opened + 1 /\ shown' = opened + 1
        /\ owner' = [owner EXCEPT ![opened + 1] = screen]
        /\ UNCHANGED <<screen, pending, sent, correct>>
Switch(s) == /\ screen' = s /\ UNCHANGED <<shown, owner, opened, pending, sent, correct>>
Close == /\ shown' = 0 /\ UNCHANGED <<screen, owner, opened, pending, sent, correct>>
\* The view on screen asks to call a tool; the form asks the person.
Ask == /\ pending = 0 /\ Current(shown) /\ pending' = shown
       /\ UNCHANGED <<screen, shown, owner, opened, sent, correct>>
Decline == /\ pending # 0 /\ pending' = 0 /\ UNCHANGED <<screen, shown, owner, opened, sent, correct>>
Approve == /\ pending # 0 /\ (~Recheck \/ Current(pending))
           /\ sent' = sent + 1 /\ correct' = (correct /\ Current(pending))
           /\ pending' = 0 /\ UNCHANGED <<screen, shown, owner, opened>>
\* Approved after the view was replaced or left: nothing is sent.
Drop == /\ pending # 0 /\ ~Current(pending) /\ pending' = 0
        /\ UNCHANGED <<screen, shown, owner, opened, sent, correct>>

Next == Open \/ Close \/ Ask \/ Decline \/ Approve \/ Drop \/ \E s \in Sessions : Switch(s)
Spec == Init /\ [][Next]_vars
StateBound == sent <= 2

\* Every call sent came from the app in the panel, in the session it came from.
SameView == correct
NeverCalled == sent = 0
====
