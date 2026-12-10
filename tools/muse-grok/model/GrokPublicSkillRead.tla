------------------------- MODULE GrokPublicSkillRead -------------------------
EXTENDS Naturals
CONSTANT Fault
VARIABLES phase, approved, current, live, reads, unsafe
vars == <<phase, approved, current, live, reads, unsafe>>
Init == /\ phase = "listed" /\ approved = FALSE /\ reads = 0
        /\ current = TRUE /\ live = TRUE /\ unsafe = FALSE
Prepare == /\ phase = "listed" /\ phase' = "prepared"
           /\ UNCHANGED <<approved, current, live, reads, unsafe>>
Allow == /\ phase = "prepared" /\ phase' = "call" /\ approved' = TRUE
         /\ UNCHANGED <<current, live, reads, unsafe>>
Deny == /\ phase = "prepared" /\ phase' = "denied"
        /\ UNCHANGED <<approved, current, live, reads, unsafe>>
Rotate == /\ current /\ current' = FALSE /\ UNCHANGED <<phase, approved, live, reads, unsafe>>
Revoke == /\ live /\ live' = FALSE /\ UNCHANGED <<phase, approved, current, reads, unsafe>>
Read == /\ (phase = "call" \/ (phase = "denied" /\ Fault = "host-forwards-denial")
                           \/ (phase = "spent" /\ Fault = "replay"))
        /\ (current \/ Fault = "stale-manifest") /\ (live \/ Fault = "lost-route")
        /\ reads < 2 /\ reads' = reads + 1 /\ phase' = "spent"
        /\ unsafe' = (unsafe \/ ~approved \/ ~current \/ ~live)
        /\ UNCHANGED <<approved, current, live>>
Next == Prepare \/ Allow \/ Deny \/ Rotate \/ Revoke \/ Read
ApprovedCurrentFile == ~unsafe
AtMostOneRead == reads <= 1
=============================================================================
