---- MODULE InProcess ----
EXTENDS Naturals, FiniteSets
CONSTANT Fault
Owners == {1, 2}
VARIABLES members, ask, atStart, granted, full, separate, newer, routes, phase, previous, newGrant

Init ==
    /\ members = {} /\ ask \in BOOLEAN /\ atStart \in [Owners -> {"none", "on", "off"}]
    /\ granted = (atStart[2] = "on") /\ full \in BOOLEAN
    /\ separate \in BOOLEAN /\ newer \in BOOLEAN
    /\ routes = {} /\ phase = "ready" /\ previous = {} /\ newGrant = FALSE

\* Each pair is a serving copy and a declaring owner in the same session.
Asks(p) == p = 2 /\ ask
Eligible == {p \in members : (~Asks(p) \/ granted) /\
    (atStart[p] # "off" \/ (~Asks(p) /\ Fault = "ignore-automatic-off"))}
Combined == IF separate THEN Eligible \ {2} ELSE Eligible
Leader == IF 2 \in Combined /\ (newer \/ 1 \notin Combined) THEN 2 ELSE 1
Target == IF full THEN {} ELSE
    {<<IF p \in Combined THEN Leader ELSE p, p>> : p \in Eligible}

Change(m, g, f) ==
    /\ phase = "ready"
    /\ members' = m /\ granted' = g /\ full' = f
    /\ previous' = routes /\ newGrant' = (g /\ ~granted) /\ phase' = "retire"
    /\ UNCHANGED <<ask, atStart, separate, newer, routes>>

Retire ==
    /\ phase = "retire" /\ phase' = "publish"
    /\ routes' = CASE Fault = "keep-departed" -> routes \cap
                         (Target \cup {r \in routes : r[1] \notin members \/ r[2] \notin members})
                  [] Fault = "publish-first" -> routes \cup Target
                  [] Fault = "pin-leader" /\ ~full -> routes \cap (Eligible \X Eligible)
                  [] OTHER -> routes \cap Target
    /\ UNCHANGED <<members, ask, atStart, granted, full, separate, newer, previous, newGrant>>

Publish ==
    /\ phase = "publish" /\ phase' = "ready"
    /\ routes' = IF Fault = "pin-leader" THEN
              routes \cup {r \in Target : ~(\E old \in routes : old[2] = r[2])}
              ELSE routes \cup Target
    /\ UNCHANGED <<members, ask, atStart, granted, full, separate, newer, previous, newGrant>>

\* Closing the whole registry also discards a refresh in progress.
CloseRegistry ==
    /\ phase # "closed"
    /\ members' = {} /\ previous' = routes /\ phase' = "closed"
    /\ routes' = IF Fault = "keep-departed" THEN routes ELSE {}
    /\ UNCHANGED <<ask, atStart, granted, full, separate, newer, newGrant>>

Next ==
    \/ \E c \in Owners \ members : Change(members \cup {c}, granted, full)
    \/ \E c \in members : Change(members \ {c}, granted, full)
    \/ ask /\ atStart[2] # "off" /\ Change(members, ~granted, full)
    \/ ~full /\ Change(members, granted, TRUE)
    \/ Retire \/ Publish \/ CloseRegistry

ExclusiveService == \A p \in Owners : Cardinality({r \in routes : r[2] = p}) <= 1
NoStaleClaim == phase = "retire" \/ routes \subseteq (members \X members)
ConsentRequired == phase = "retire" \/ granted \/ \A r \in routes : ~Asks(r[1]) /\ ~Asks(r[2])
SavedOffExcluded == \A r \in routes : atStart[r[2]] # "off"
SeparateServesItself == ~separate \/ \A r \in routes : 2 \notin {r[1], r[2]} \/ r[1] = r[2]
FullStandsDown == phase = "retire" \/ ~full \/ routes = {}
PreferredCopy == phase = "ready" => \A r \in routes : r[2] \in Combined =>
    /\ r[1] \in Combined
    /\ (newer /\ 2 \in Combined => r[1] = 2)
    /\ (~newer /\ 1 \in Combined => r[1] = 1)
StartupCoverage == phase # "ready" \/ full \/ \A p \in Eligible : \E r \in routes : r[2] = p

NeverClearedOnClose == ~(phase = "closed" /\ previous # {} /\ routes = {})
NeverHandedOver == ~(phase = "ready" /\ newGrant /\ \E old \in previous, now \in routes :
    old[2] = now[2] /\ old[1] # now[1] /\ old[1] \in members)
NeverReplacedDeparted == ~(phase = "ready" /\ \E old \in previous, now \in routes :
    old[2] = now[2] /\ old[1] \notin members)
NeverYieldedToFull == ~(phase = "ready" /\ full /\ previous # {} /\ routes = {})
NeverExcludedPeer == ~(phase = "ready" /\ members = Owners /\ newer /\ ~separate /\
    atStart[1] = "off" /\ routes = {<<2, 2>>})
====
