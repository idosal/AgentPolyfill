---- MODULE Creation ----
EXTENDS Naturals
\* One agent-selected call, approval and at most two input rounds.
\* A connection replacement, policy withdrawal or a changed tool can happen
\* between any reply and the next dispatch. A lost response is ambiguous.
CONSTANT CheckTool, CheckSession, StopOnUnknown
VARIABLES phase, round, sent, original, permitted, live, unsafe
vars == <<phase, round, sent, original, permitted, live, unsafe>>
Init == /\ phase = "review" /\ round = 0 /\ sent = {}
        /\ original = TRUE /\ permitted = TRUE /\ live = TRUE /\ unsafe = FALSE
Approve == /\ phase \in {"review", "form"}
           /\ phase' = "approved"
           /\ UNCHANGED <<round, sent, original, permitted, live, unsafe>>
Change == /\ phase \in {"review", "form", "approved", "waiting"}
          /\ \/ /\ original /\ original' = FALSE /\ UNCHANGED <<permitted, live>>
             \/ /\ permitted /\ permitted' = FALSE /\ UNCHANGED <<original, live>>
             \/ /\ live /\ live' = FALSE /\ UNCHANGED <<original, permitted>>
          /\ UNCHANGED <<phase, round, sent, unsafe>>
Send == /\ phase = "approved"
        /\ (~CheckTool \/ (original /\ permitted)) /\ (~CheckSession \/ live)
        /\ phase' = "waiting" /\ sent' = sent \cup {round}
        /\ unsafe' = (unsafe \/ ~original \/ ~permitted \/ ~live \/ round \in sent)
        /\ UNCHANGED <<round, original, permitted, live>>
Question == /\ phase = "waiting" /\ round < 2
            /\ phase' = "form" /\ round' = round + 1
            /\ UNCHANGED <<sent, original, permitted, live, unsafe>>
Lost == /\ phase = "waiting"
        /\ phase' = IF StopOnUnknown THEN "stopped" ELSE "approved"
        /\ UNCHANGED <<round, sent, original, permitted, live, unsafe>>
Stop == /\ phase \in {"review", "form", "approved", "waiting"}
        /\ phase' = "stopped"
        /\ UNCHANGED <<round, sent, original, permitted, live, unsafe>>
Complete == /\ phase = "waiting" /\ phase' = "complete"
            /\ UNCHANGED <<round, sent, original, permitted, live, unsafe>>
Next == Approve \/ Change \/ Send \/ Question \/ Lost \/ Stop \/ Complete
Spec == Init /\ [][Next]_vars
ApprovedOnlyOnce == ~unsafe
NoTwoRoundCompletion == ~(phase = "complete" /\ round = 2)
====
