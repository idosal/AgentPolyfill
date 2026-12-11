---- MODULE TypedAnswer ----
EXTENDS Naturals, FiniteSets
CONSTANT Fault
Sessions == {1,2}
Questions == {1,2}
Values == {1,2}
VARIABLES current, valid, receipt, typed, sent, writes
vars == <<current, valid, receipt, typed, sent, writes>>
Init == /\ current = 1 /\ valid = TRUE /\ receipt = {} /\ typed = {}
        /\ sent = {} /\ writes = 0

\* A typed reply is bound to the session and the exact question shown there.
Type(s,q,v) == /\ valid /\ q = current
               /\ ~\E r \in sent : r[2] = q
               /\ ~\E r \in receipt : r[1] = s /\ r[2] = q
               /\ receipt' = receipt \cup {<<s,q,v>>}
               /\ typed' = typed \cup {<<s,q,v>>}
               /\ UNCHANGED <<current, valid, sent, writes>>
\* Refresh or cancellation can invalidate a previously typed reply.
Change == /\ current = 1 /\ current' = 2
          /\ UNCHANGED <<valid, receipt, typed, sent, writes>>
Close == /\ valid /\ valid' = FALSE /\ UNCHANGED <<current, receipt, typed, sent, writes>>
\* The handle belongs to session 1. Each pending key is consumed before transmission.
Dispatch(v) == /\ valid /\ (Fault = "replay" \/ ~\E r \in sent : r[2] = current)
               /\ (Fault = "tool" \/ <<1,current,v>> \in receipt
                   \/ (Fault = "other-session" /\ <<2,current,v>> \in receipt)
                   \/ (Fault = "replay" /\ <<1,current,v>> \in sent))
               /\ sent' = sent \cup {<<1,current,v>>}
               /\ receipt' = receipt \ {<<1,current,v>>}
               /\ writes' = writes + 1 /\ UNCHANGED <<current, valid, typed>>
Next == Change \/ Close \/ (\E v \in Values : Dispatch(v))
        \/ (\E s \in Sessions, q \in Questions, v \in Values : Type(s,q,v))
Spec == Init /\ [][Next]_vars
PersonTyped == sent \subseteq typed
AtMostOnce == writes = Cardinality(sent) /\ (\A a,b \in sent : a[2] = b[2] => a = b)
NeverSent == writes = 0
====
