---- MODULE CursorOffer ----
EXTENDS Naturals
CONSTANT MatchTarget
\* Two Cursor sessions discover possibly different URLs for one identifier.
Sessions == {1, 2}
Urls == {1, 2}
VARIABLES seen, link, selected, offered
vars == <<seen, link, selected, offered>>
Init == /\ seen = [s \in Sessions |-> 0] /\ link = 0 /\ selected = 0 /\ offered = 0
Discover(s, url) == /\ seen' = [seen EXCEPT ![s] = url] /\ UNCHANGED <<link, selected, offered>>
Prepare(s, url) == /\ seen[s] # 0 /\ (~MatchTarget \/ url = seen[s])
                   /\ link' = seen[s] /\ selected' = url /\ offered' = seen[s] /\ UNCHANGED seen
Next == \E s \in Sessions, url \in Urls: Discover(s, url) \/ Prepare(s, url)
Spec == Init /\ [][Next]_vars
SelectedTarget == link = 0 \/ (link = selected /\ link = offered)
NoLink == link = 0
====
