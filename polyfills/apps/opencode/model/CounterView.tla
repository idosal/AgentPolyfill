---- MODULE CounterView ----
EXTENDS Naturals
CONSTANT Recheck
VARIABLES receipt, review, incremented, correct
vars == <<receipt, review, incremented, correct>>
Init == /\ receipt = 0 /\ review = 0 /\ incremented = FALSE /\ correct = TRUE
Open == /\ receipt < 2 /\ receipt' = receipt + 1 /\ UNCHANGED <<review, incremented, correct>>
Review == /\ receipt \in {1, 2} /\ review' = receipt /\ UNCHANGED <<receipt, incremented, correct>>
Delete == /\ receipt' = 3 /\ UNCHANGED <<review, incremented, correct>>
Decline == /\ review' = 0 /\ UNCHANGED <<receipt, incremented, correct>>
Approve == /\ review # 0 /\ (~Recheck \/ review = receipt)
           /\ correct' = (correct /\ review = receipt) /\ incremented' = TRUE
           /\ review' = 0 /\ UNCHANGED receipt
Next == Open \/ Review \/ Delete \/ Decline \/ Approve
Spec == Init /\ [][Next]_vars
SameReceipt == correct
NeverIncremented == ~incremented
====
