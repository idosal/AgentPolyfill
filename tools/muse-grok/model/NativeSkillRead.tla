-------------------------- MODULE NativeSkillRead ---------------------------
EXTENDS Naturals
CONSTANT Fault
VARIABLES phase, chosen, promptFile, returned, uses, version, shownVersion,
          connected, generation, shownGeneration
vars == <<phase, chosen, promptFile, returned, uses, version, shownVersion,
          connected, generation, shownGeneration>>
Files == {1,2}
Init == /\ phase = "listed" /\ chosen = 0 /\ promptFile = 0 /\ returned = {}
        /\ uses = 0 /\ version = 1 /\ shownVersion = 0
        /\ connected = TRUE /\ generation = 1 /\ shownGeneration = 0
Select == /\ phase = "listed" /\ phase' = "selected"
          /\ UNCHANGED <<chosen,promptFile,returned,uses,version,shownVersion,connected,generation,shownGeneration>>
Redeem == /\ (phase = "selected" \/ (Fault = "reuse" /\ phase = "closed")) /\ uses < 2
          /\ \E f \in Files : /\ chosen' = f /\ promptFile' = f
          /\ phase' = "asking" /\ uses' = uses+1 /\ shownVersion' = version
          /\ shownGeneration' = generation
          /\ UNCHANGED <<returned,version,connected,generation>>
Deny == /\ phase = "asking" /\ phase' = "closed"
        /\ UNCHANGED <<chosen,promptFile,returned,uses,version,shownVersion,connected,generation,shownGeneration>>
Allow == /\ phase = "asking" /\ phase' = "allowed"
         /\ UNCHANGED <<chosen,promptFile,returned,uses,version,shownVersion,connected,generation,shownGeneration>>
Rotate == /\ version = 1 /\ version' = 2
          /\ UNCHANGED <<phase,chosen,promptFile,returned,uses,shownVersion,connected,generation,shownGeneration>>
Disconnect == /\ connected /\ connected' = FALSE
              /\ UNCHANGED <<phase,chosen,promptFile,returned,uses,version,shownVersion,generation,shownGeneration>>
ReconnectPublisher == /\ generation = 1 /\ generation' = 2
                      /\ UNCHANGED <<phase,chosen,promptFile,returned,uses,version,shownVersion,connected,shownGeneration>>
Read == /\ phase = "allowed" /\ (shownVersion = version \/ Fault = "stale")
        /\ (connected \/ Fault = "late-click") /\ (shownGeneration = generation \/ Fault = "old-route")
        /\ \E f \in Files : /\ (f = chosen \/ Fault = "other-file")
                             /\ returned' = returned \cup {<<f,promptFile,version,shownVersion,connected,generation,shownGeneration>>}
        /\ phase' = "closed" /\ UNCHANGED <<chosen,promptFile,uses,version,shownVersion,connected,generation,shownGeneration>>
Next == Select \/ Redeem \/ Deny \/ Allow \/ Rotate \/ Disconnect \/ ReconnectPublisher \/ Read
SingleRequest == uses <= 1
ApprovedBytes == \A record \in returned : record[1] = record[2] /\ record[3] = record[4]
LiveRead == \A record \in returned : record[5] /\ record[6] = record[7]
=============================================================================
