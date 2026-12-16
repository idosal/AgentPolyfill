----------------------------- MODULE Scope -----------------------------
EXTENDS Naturals
CONSTANT Fault
VARIABLES current, enabled, result
vars == <<current, enabled, result>>
Init == /\ current = TRUE /\ enabled = TRUE /\ result = [source |-> "none", bound |-> FALSE, job |-> "none", approved |-> FALSE]
Withdraw == /\ current /\ current' = FALSE /\ UNCHANGED <<enabled, result>>
Disable == /\ enabled /\ enabled' = FALSE /\ UNCHANGED <<current, result>>
Dispatch ==
    \E plugin \in {"owner", "neighbor"}, tool \in {"harvest", "other"} :
        /\ plugin = "owner" \/ Fault = "foreign"
        /\ current \/ Fault = "stale"
        /\ (enabled /\ tool = "harvest") \/ Fault = "unlisted"
        /\ result.source = "none"
        /\ result' = [source |-> plugin, bound |-> current, job |-> tool, approved |-> enabled]
        /\ UNCHANGED <<current, enabled>>
Next == Withdraw \/ Disable \/ Dispatch
Spec == Init /\ [][Next]_vars
OwnerOnly == IF result.source = "none" THEN TRUE ELSE result.source = "owner"
CurrentOnly == IF result.source = "none" THEN TRUE ELSE result.bound
ListedOnly == IF result.source = "none" THEN TRUE ELSE result.approved /\ result.job = "harvest"
NoDispatch == result.source = "none"
========================================================================
