---- MODULE NativeBatch ----
EXTENDS Naturals, Sequences
\* Resend is FALSE in the shipped design: a card whose write is uncertain waits
\* for its receipt. TRUE is the altered control.
CONSTANTS Cards, Resend
VARIABLES state, writes
vars == <<state, writes>>
Init == /\ state = [i \in 1..Cards |-> "ready"]
        /\ writes = [i \in 1..Cards |-> 0]
Claim(i) == /\ state[i] = "ready"
            /\ \A j \in 1..(i-1): state[j] = "accepted"
            /\ state' = [state EXCEPT ![i] = "uncertain"]
            /\ writes' = [writes EXCEPT ![i] = @+1]
Receipt(i) == /\ state[i] = "uncertain"
              /\ state' = [state EXCEPT ![i] = "accepted"]
              /\ UNCHANGED writes
Retry(i) == /\ Resend /\ state[i] = "uncertain"
            /\ writes' = [writes EXCEPT ![i] = @+1]
            /\ UNCHANGED state
Next == \E i \in 1..Cards: Claim(i) \/ Receipt(i) \/ Retry(i)
Spec == Init /\ [][Next]_vars
NoResend == \A i \in 1..Cards: writes[i] <= 1
\* Witness, expected to be violated: every card is delivered.
NeverAllAccepted == \E i \in 1..Cards: state[i] # "accepted"
OrderedDelivery == \A i \in 1..Cards: writes[i] > 0 => \A j \in 1..(i-1): state[j] = "accepted"
====
