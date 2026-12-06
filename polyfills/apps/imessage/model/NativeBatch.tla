---- MODULE NativeBatch ----
EXTENDS Naturals, Sequences
CONSTANT Cards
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
Next == \E i \in 1..Cards: Claim(i) \/ Receipt(i)
Spec == Init /\ [][Next]_vars
NoResend == \A i \in 1..Cards: writes[i] <= 1
OrderedDelivery == \A i \in 1..Cards: writes[i] > 0 => \A j \in 1..(i-1): state[j] = "accepted"
====
