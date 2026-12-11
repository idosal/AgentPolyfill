---- MODULE BundledTickets ----
EXTENDS Naturals
CONSTANT SharedFolder
Owners == 1..2
Folder(owner) == IF SharedFolder THEN 0 ELSE owner
\* Each serving plugin has one distinct nonce in the same conversation. Either plugin can present either nonce.
VARIABLES issued, pending, used, revoked
vars == <<issued, pending, used, revoked>>
Init == /\ issued = {} /\ pending = {} /\ used = {} /\ revoked = {}
Issue(owner) == /\ owner \notin issued
                /\ issued' = issued \cup {owner} /\ pending' = pending \cup {owner}
                /\ UNCHANGED <<used, revoked>>
Redeem(actor, issuer) == /\ issuer \in pending /\ Folder(actor) = Folder(issuer)
                         /\ pending' = pending \ {issuer}
                         /\ used' = used \cup {<<actor, issuer>>}
                         /\ UNCHANGED <<issued, revoked>>
\* Stop and PreInvocation remove this conversation's tickets in the calling hook's folder.
Revoke(actor) == LET found == {i \in pending : Folder(i) = Folder(actor)}
                 IN /\ pending' = pending \ found
                    /\ revoked' = revoked \cup {<<actor, i>> : i \in found}
                    /\ UNCHANGED <<issued, used>>
Next == \E a \in Owners : Issue(a) \/ Revoke(a) \/ (\E i \in Owners : Redeem(a, i))
Spec == Init /\ [][Next]_vars
TicketBoundToOwner == \A p \in used \cup revoked : p[1] = p[2]
NeverUsed == used = {}
====
