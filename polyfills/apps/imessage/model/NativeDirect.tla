---- MODULE NativeDirect ----
EXTENDS Naturals
\* RequireEnrollment is TRUE in the shipped design; FALSE is the altered control.
CONSTANT RequireEnrollment
VARIABLES eligible, enrolled, stage, opens, confirmations, submissions
vars == <<eligible, enrolled, stage, opens, confirmations, submissions>>
Init == /\ eligible \in BOOLEAN /\ enrolled \in BOOLEAN
        /\ stage = "new" /\ opens = 0 /\ confirmations = 0 /\ submissions = 0
Invoke == /\ stage = "new" /\ opens' = 1
          /\ stage' = IF eligible THEN "ready" ELSE "text"
          /\ UNCHANGED <<eligible, enrolled, confirmations, submissions>>
Claim == /\ stage = "ready" /\ stage' = IF enrolled \/ ~RequireEnrollment THEN "sealed" ELSE "offer"
         /\ submissions' = submissions + 1
         /\ UNCHANGED <<eligible, enrolled, opens, confirmations>>
Accepted == /\ stage = "offer" /\ stage' = "waiting"
            /\ UNCHANGED <<eligible, enrolled, opens, confirmations, submissions>>
Uncertain == /\ stage \in {"offer","sealed"} /\ stage' = "unknown"
             /\ UNCHANGED <<eligible, enrolled, opens, confirmations, submissions>>
Confirm(admitted, proof, fresh) ==
   /\ stage = "waiting" /\ admitted /\ proof /\ fresh
   /\ enrolled' = TRUE /\ confirmations' = confirmations + 1
   /\ stage' = "sealed" /\ submissions' = submissions + 1
   /\ UNCHANGED <<eligible, opens>>
Expire == /\ stage = "waiting" /\ stage' = "expired"
          /\ UNCHANGED <<eligible, enrolled, opens, confirmations, submissions>>
Open == /\ stage = "sealed" /\ stage' = "view"
        /\ UNCHANGED <<eligible, enrolled, opens, confirmations, submissions>>
Next == Invoke \/ Claim \/ Accepted \/ Uncertain \/ Open \/ Expire
        \/ \E a,p,f \in BOOLEAN: Confirm(a,p,f)
Spec == Init /\ [][Next]_vars
OneOpeningTool == opens <= 1
BoundDelivery == (stage \in {"sealed","view"}) => (enrolled /\ eligible /\ opens = 1)
OneConfirmation == confirmations <= 1
NoDuplicate == submissions <= 1 + confirmations
TextFallback == stage = "text" => submissions = 0
\* Witness, expected to be violated: a sealed reply opens in the recipient's view.
NeverOpened == stage # "view"
====
