---- MODULE RegistrySearch ----
EXTENDS Naturals, FiniteSets
CONSTANT FollowSecondHop
\* Two approved seed endpoints can return the same referrals, in either order.
Seeds == {1, 2}
FirstHop == {2, 3, 4, 5, 6}
Indirect == 7
VARIABLES phase, asked, offered, followed, approved
vars == <<phase, asked, offered, followed, approved>>
Init == /\ phase = "review" /\ asked = {} /\ offered = {} /\ followed = {}
        /\ approved = FALSE
Review(yes) == /\ phase = "review" /\ approved' = yes
               /\ phase' = IF yes THEN "seeds" ELSE "done"
               /\ UNCHANGED <<asked, offered, followed>>
AskSeed(id) == /\ phase = "seeds" /\ id \in Seeds \ asked
               /\ asked' = asked \cup {id}
               /\ \E refs \in SUBSET FirstHop: offered' = offered \cup refs
               /\ UNCHANGED <<phase, followed, approved>>
StartReferrals == /\ phase = "seeds" /\ Seeds \subseteq asked
                  /\ phase' = "referrals" /\ UNCHANGED <<asked, offered, followed, approved>>
Follow(id) == /\ phase = "referrals" /\ id \in offered \ asked /\ Cardinality(followed) < 3
              /\ asked' = asked \cup {id} /\ followed' = followed \cup {id}
              /\ offered' = IF FollowSecondHop THEN offered \cup {Indirect} ELSE offered
              /\ UNCHANGED <<phase, approved>>
Next == (\E yes \in BOOLEAN: Review(yes)) \/ (\E id \in Seeds: AskSeed(id)) \/
        StartReferrals \/ (\E id \in FirstHop \cup {Indirect}: Follow(id))
Spec == Init /\ [][Next]_vars
ApprovedSearch == asked = {} \/ approved
SingleHop == followed \subseteq (FirstHop \ Seeds)
ReferralBudget == Cardinality(followed) <= 3
SpareCapacity == Cardinality(followed) < 3
====
