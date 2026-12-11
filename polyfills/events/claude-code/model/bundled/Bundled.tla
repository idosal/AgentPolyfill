---- MODULE Bundled ----
EXTENDS Naturals, FiniteSets
CONSTANTS Scenario, Fault

N == IF Scenario \in {"three", "mixed", "saved-off"} THEN 3 ELSE 2
Owners == 1..N
Sessions == IF Scenario \in {"sessions", "remember"} THEN 1..2 ELSE {1}
Ranked == Scenario \in {"two", "three"}
Personal == 0
Unbundled == N + 1
Servers == Owners \cup {Personal, Unbundled}

\* Owner numbers follow ordinal name order. Members of newer share the higher version.
\* partial sees only itself (or one other owner in the three-owner case).
VARIABLES newer, partial, missing, full, separate, disabled, globalOff, ask,
          saved, atStart, soloSessions,
          work, claims, serving, stoppedOnce, usedFallback, tookOver, blockedAcross, turnedOffLeader
Settings == <<newer, partial, missing, full, separate, disabled, globalOff, ask>>
Preferences == <<saved, atStart, soloSessions>>
History == <<stoppedOnce, usedFallback, tookOver, blockedAcross, turnedOffLeader>>
Task(phase, left) == [phase |-> phase, left |-> left]
Empty == [session |-> 0, copy |-> 0, stale |-> FALSE]
Record(s, c) == [session |-> s, copy |-> c, stale |-> FALSE]
Init ==
    /\ newer \in IF Ranked THEN {{}, {N}, {1, N}} ELSE IF Scenario = "mixed" THEN {{2}, {3}} ELSE {{}}
    /\ partial \in IF Ranked THEN 0..N ELSE IF Scenario = "hidden-full" THEN {1} ELSE {0}
    /\ missing \in IF partial = 0 THEN {{}} ELSE (SUBSET (Owners \ {partial})) \ {{}}
    /\ full \in IF Scenario \in {"policy", "two"} THEN BOOLEAN ELSE {Scenario = "hidden-full"}
    /\ separate \in IF Scenario = "policy" THEN BOOLEAN ELSE {Scenario = "mixed"}
    /\ disabled \in IF Scenario = "policy" THEN BOOLEAN ELSE {FALSE}
    /\ globalOff \in IF Scenario = "policy" THEN BOOLEAN ELSE {FALSE}
    /\ ask \in IF Scenario \in {"policy", "mixed", "remember"} THEN BOOLEAN ELSE {FALSE}
    /\ saved \in IF Scenario \in {"policy", "mixed", "remember", "saved-off"} THEN [Owners -> {"none", "on", "off"}]
                 ELSE {[p \in Owners |-> "none"]}
    /\ atStart = [s \in (IF Scenario = "remember" THEN {1} ELSE Sessions) |-> saved]
    /\ soloSessions = {}
    /\ work = [s \in Sessions |-> [c \in Owners |-> Task("new", {})]]
    /\ claims = [s \in Sessions |-> [p \in Owners |-> Empty]]
    /\ serving = {}
    /\ stoppedOnce = FALSE /\ usedFallback = FALSE
    /\ tookOver = FALSE /\ blockedAcross = FALSE /\ turnedOffLeader = FALSE

Enabled(p) == ~globalOff /\ (p # 2 \/ ~disabled)
Asks(p) == p = 2 /\ ask
HasConsent(s, p) == ~Asks(p) \/ atStart[s][p] = "on" \/ s \in soloSessions
Permitted(s, p) == atStart[s][p] # "off" /\ HasConsent(s, p)
CanStart(s, p) == Enabled(p) /\ (Permitted(s, p) \/ Fault = "skip-consent")
Private(p) == separate /\ p = N
Combines(s, p) == (~Private(p) \/ Fault = "ignore-separate") /\ (p # 2 \/ s \notin soloSessions)
Visible(c) == IF partial = c THEN Owners \ missing ELSE Owners
Group(s, c) == IF ~Combines(s, c) THEN {c}
               ELSE {p \in Visible(c) : CanStart(s, p) /\ Combines(s, p)}
Better(p, c) ==
    IF (p \in newer) # (c \in newer) /\ Fault # "ignore-version"
    THEN p \in newer
    ELSE IF Fault = "reverse-tie" THEN p > c ELSE p < c
SeesFull(c) == full /\ ~(Scenario = "hidden-full" /\ c = partial)
Finished(s) == \A c \in Owners : work[s][c].phase \in {"done", "question", "refused"}
Slot(s) == IF Fault = "shared-key" THEN 1 ELSE s
Current(s, p) == claims[Slot(s)][p]

Start(s, c) ==
    /\ s \in DOMAIN atStart /\ work[s][c].phase = "new"
    /\ LET group == Group(s, c)
           offPeers == {p \in Visible(c) : p # c /\ ~Asks(p) /\ atStart[s][p] = "off" /\
                                           Enabled(p) /\ Combines(s, p)}
           task == IF ~Enabled(c) \/ (SeesFull(c) /\ Fault # "skip-full") THEN Task("done", {})
                   ELSE IF ~CanStart(s, c) THEN
                       Task(IF Asks(c) /\ atStart[s][c] = "none" THEN "question" ELSE "refused", {})
                   ELSE IF \E p \in group : Better(p, c) THEN Task("wait", {c})
                   ELSE IF Fault = "claim-off-peer" /\ Combines(s, c) THEN Task("claim", group \cup offPeers)
                   ELSE Task("claim", group)
       IN work' = [work EXCEPT ![s][c] = task]
    /\ UNCHANGED <<Settings, Preferences, claims, serving, History>>

\* A settings command writes only the addressed owner's saved preference.
SetChoice(p, a) ==
    /\ Scenario = "remember" /\ saved[p] # a
    /\ saved' = [saved EXCEPT ![p] = a]
    /\ turnedOffLeader' = (turnedOffLeader \/ (p = 1 /\ a = "off" /\ 2 \notin DOMAIN atStart /\
                                              <<1, 1, 2>> \in serving))
    /\ UNCHANGED <<Settings, atStart, soloSessions, work, claims, serving, stoppedOnce, usedFallback, tookOver, blockedAcross>>

OpenSecond ==
    /\ Scenario = "remember" /\ 2 \notin DOMAIN atStart /\ Finished(1)
    /\ work[1][2].phase # "question" \/ saved[2] # "none"
    /\ atStart' = [s \in Sessions |-> IF s = 1 THEN atStart[1] ELSE saved]
    /\ UNCHANGED <<Settings, saved, soloSessions, work, claims, serving, History>>

\* A new yes starts this owner alone. Later sessions read the saved answer.
Answer(s, a) ==
    /\ work[s][2].phase = "question" /\ saved[2] = "none"
    /\ saved' = IF a = "off" /\ Fault = "forget-refusal" THEN saved ELSE [saved EXCEPT ![2] = a]
    /\ soloSessions' = IF a = "on" THEN soloSessions \cup {s} ELSE soloSessions
    /\ work' = [work EXCEPT ![s][2] = IF a = "on" THEN Task("claim", {2}) ELSE Task("refused", {})]
    /\ UNCHANGED <<Settings, atStart, claims, serving, History>>

\* Codex may reserve its own claim before the form grants access to a server.
ReserveQuestion(s) ==
    /\ work[s][2].phase = "question" /\ Current(s, 2) = Empty
    /\ claims' = [claims EXCEPT ![Slot(s)][2] = Record(s, 2)]
    /\ UNCHANGED <<Settings, Preferences, work, serving, History>>

\* A wait ends on observing the claim or on timeout. The final attempt uses the
\* current slot. Other copies can act between election and any owner's claim.
Attempt(s, c, p) ==
    LET task == work[s][c]
        old == Current(s, p)
        waiting == task.phase = "wait"
        tries == ~waiting \/ Fault # "drop-fallback"
        available == old = Empty \/ old = Record(s, c) \/ (old.stale /\ Fault # "keep-stale")
        wins == tries /\ (available \/ (waiting /\ Fault = "overwrite-live"))
        electionOnly == ~waiting /\ Fault = "election-only"
        opens == wins \/ electionOnly
        upstreams == IF Fault = "unscoped" THEN {p, Personal, Unbundled} ELSE {p}
        left == task.left \ {p}
    IN /\ p \in task.left
       /\ claims' = IF wins /\ ~electionOnly THEN [claims EXCEPT ![Slot(s)][p] = Record(s, c)] ELSE claims
       /\ serving' = IF opens THEN serving \cup {<<s, c, u>> : u \in upstreams} ELSE serving
       /\ work' = [work EXCEPT ![s][c] = Task(IF left = {} THEN "done" ELSE task.phase, left)]
       /\ usedFallback' = (usedFallback \/ (waiting /\ wins))
       /\ tookOver' = (tookOver \/ (wins /\ old.stale /\ old.copy # c))
       /\ blockedAcross' = (blockedAcross \/ (tries /\ ~available /\ ~old.stale /\ old.session # s))
       /\ UNCHANGED <<Settings, Preferences, stoppedOnce, turnedOffLeader>>

\* One holder and its workers exit. Its records survive. A subsequent start
\* in the same session competes with any copies that are still starting.
Stop(s, c) ==
    /\ Scenario = "recovery" /\ ~stoppedOnce /\ work[s][c].phase = "done"
    /\ \E p \in Owners : <<s, c, p>> \in serving
    /\ serving' = {r \in serving : r[1] # s \/ r[2] # c}
    /\ claims' = [claims EXCEPT ![s] = [p \in Owners |->
           IF claims[s][p] = Record(s, c) THEN [claims[s][p] EXCEPT !.stale = TRUE] ELSE claims[s][p]]]
    /\ work' = [work EXCEPT ![s][c] = Task("stopped", {})]
    /\ stoppedOnce' = TRUE
    /\ UNCHANGED <<Settings, Preferences, usedFallback, tookOver, blockedAcross, turnedOffLeader>>
Restart(s, c) ==
    /\ work[s][c].phase = "stopped"
    /\ work' = [work EXCEPT ![s][c] = Task("new", {})]
    /\ UNCHANGED <<Settings, Preferences, claims, serving, History>>

Next ==
    \/ \E s \in Sessions, c \in Owners : Start(s, c)
    \/ \E s \in Sessions, a \in {"on", "off"} : Answer(s, a)
    \/ \E p \in Owners, a \in {"on", "off"} : SetChoice(p, a)
    \/ OpenSecond
    \/ \E s \in Sessions : ReserveQuestion(s)
    \/ \E s \in Sessions, c \in Owners, p \in Owners : Attempt(s, c, p)
    \/ \E s \in Sessions, c \in Owners : Stop(s, c)
    \/ \E s \in Sessions, c \in Owners : Restart(s, c)

ExclusiveService == \A s \in Sessions, u \in Servers :
    Cardinality({c \in Owners : <<s, c, u>> \in serving}) <= 1
ClaimRequired == \A r \in serving : r[3] \in Owners /\ claims[r[1]][r[3]] = Record(r[1], r[2])
ConsentRequired == \A r \in serving : HasConsent(r[1], r[2]) /\ HasConsent(r[1], r[3])
SavedOffExcluded == \A r \in serving : atStart[r[1]][r[3]] # "off"
RefusalRemembered == Scenario = "remember" /\ work[1][2].phase = "refused" =>
    work[2][2].phase \in {"new", "refused"} \/ (2 \in DOMAIN atStart /\ atStart[2][2] = "on")
FullStandsDown == ~(full \/ globalOff) \/ serving = {}
SeparateServesItself == \A r \in serving : (Private(r[2]) \/ Private(r[3])) => r[2] = r[3]
DeclaredServersOnly == \A r \in serving : r[3] \in Owners /\ Enabled(r[3])
SessionIsolation == ~blockedAcross
StartupCoverage == \A s \in Sessions : Finished(s) /\ ~full =>
    \A p \in Owners : (Enabled(p) /\ Permitted(s, p)) => \E c \in Owners : <<s, c, p>> \in serving

\* Only a locally preferred copy serves peers. A follower can own itself.
PreferredCopy == \A r \in serving : r[2] # r[3] =>
    \A p \in Group(r[1], r[2]) :
        /\ p \in newer => r[2] \in newer
        /\ ((p \in newer) = (r[2] \in newer)) => r[2] <= p

NeverCombinedThree == ~(\E s \in Sessions, c \in Owners :
    N = 3 /\ Finished(s) /\ \A p \in Owners : <<s, c, p>> \in serving)
NeverUsedFallback == ~(usedFallback /\ partial # 0 /\ Finished(1) /\
    \A p \in Owners : <<1, p, p>> \in serving)
NeverTookOver == ~(tookOver /\ Finished(1))
NeverServedBothSessions == ~(\E p \in Owners :
    2 \in Sessions /\ \A s \in Sessions : Finished(s) /\ \E c \in Owners : <<s, c, p>> \in serving)
NeverRememberedRefusal == ~(Asks(2) /\ atStart[1][2] = "none" /\ work[1][2].phase = "refused" /\ 2 \in DOMAIN atStart /\
    atStart[2][2] = "off" /\ work[2][2].phase = "refused" /\ Finished(2))
NeverExcludedPeer == ~(Finished(1) /\ atStart[1][3] = "off" /\ work[1][3].phase = "refused" /\
    serving = {<<1, 1, 1>>, <<1, 1, 2>>})
NeverKeptServingPeers == ~(turnedOffLeader /\ 2 \in DOMAIN atStart /\ Finished(2) /\ atStart[2][1] = "off" /\
    serving = {<<1, 1, 1>>, <<1, 1, 2>>, <<2, 2, 2>>})
NeverRestoredOwner == ~(~Asks(2) /\ atStart[1][2] = "off" /\ 2 \in DOMAIN atStart /\
    atStart[2][2] = "on" /\ Finished(2) /\ serving = {<<1, 1, 1>>, <<2, 1, 1>>, <<2, 1, 2>>})
====
