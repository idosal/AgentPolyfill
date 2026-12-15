---- MODULE TaskFiles ----
EXTENDS Naturals
CONSTANT Recheck, ClaimOnce, RequireApproval
\* Two reads of the same stored result can await a decision concurrently.
\* valid groups session ownership, the current server and tool permissions.
VARIABLES prompts, valid, claimed, attempts, invalidUse, declinedUse
vars == <<prompts, valid, claimed, attempts, invalidUse, declinedUse>>
Init == /\ prompts = {} /\ valid = TRUE /\ claimed = FALSE /\ attempts = 0
        /\ invalidUse = FALSE /\ declinedUse = FALSE
Offer(i) == /\ valid /\ ~claimed /\ i \notin prompts
            /\ prompts' = prompts \cup {i}
            /\ UNCHANGED <<valid, claimed, attempts, invalidUse, declinedUse>>
Revoke == /\ valid /\ valid' = FALSE
          /\ UNCHANGED <<prompts, claimed, attempts, invalidUse, declinedUse>>
Answer(i, yes) ==
    /\ i \in prompts
    /\ prompts' = prompts \ {i}
    /\ UNCHANGED valid
    /\ IF (yes \/ ~RequireApproval) /\ (valid \/ ~Recheck) /\ (~claimed \/ ~ClaimOnce)
       THEN /\ claimed' = TRUE /\ attempts' = attempts + 1
            /\ invalidUse' = (invalidUse \/ ~valid)
            /\ declinedUse' = (declinedUse \/ ~yes)
       ELSE UNCHANGED <<claimed, attempts, invalidUse, declinedUse>>
Next == Revoke \/ (\E i \in {1,2}: Offer(i) \/ Answer(i, TRUE) \/ Answer(i, FALSE))
Spec == Init /\ [][Next]_vars
AtMostOneTransfer == attempts <= 1
CurrentOwner == ~invalidUse
Approved == ~declinedUse
NoTransfer == attempts = 0
====
