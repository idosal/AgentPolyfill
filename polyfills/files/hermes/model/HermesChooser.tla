---- MODULE HermesChooser ----
EXTENDS Naturals
CONSTANT Fault
Pages == 1..3
Answers == {"yes", "more", "no", "other", "error"}
VARIABLES phase, parts, page, shown, offersYes, answer, decision, unofferedYes,
          sameConfig, matchedBefore, timedOut, closed, called
vars == <<phase, parts, page, shown, offersYes, answer, decision, unofferedYes,
          sameConfig, matchedBefore, timedOut, closed, called>>
Init == /\ phase = "new" /\ parts = 0 /\ page = 0 /\ shown = {} /\ offersYes = FALSE
        /\ answer = "none" /\ decision = "none" /\ unofferedYes = FALSE
        /\ sameConfig = TRUE /\ matchedBefore = FALSE /\ timedOut = FALSE /\ closed = FALSE /\ called = FALSE
Open(n) == /\ phase = "new" /\ phase' = "check" /\ parts' = n
           /\ UNCHANGED <<page, shown, offersYes, answer, decision, unofferedYes,
                          sameConfig, matchedBefore, timedOut, closed, called>>
ChangeConfig == /\ phase # "new" /\ ~closed /\ sameConfig' = ~sameConfig
                /\ UNCHANGED <<phase, parts, page, shown, offersYes, answer, decision,
                               unofferedYes, matchedBefore, timedOut, closed, called>>
CheckBefore == /\ phase = "check" /\ matchedBefore' = sameConfig
               /\ LET proceed == sameConfig \/ Fault = "skip-first-check"
                  IN /\ phase' = IF proceed THEN "show" ELSE "refused"
                     /\ closed' = ~proceed
               /\ UNCHANGED <<parts, page, shown, offersYes, answer, decision, unofferedYes,
                              sameConfig, timedOut, called>>
Show(i) == /\ phase = "show" /\ i <= parts
           /\ (i = page + 1 \/ (Fault = "skip-page" /\ i > page))
           /\ phase' = "answer" /\ page' = i /\ shown' = shown \cup {i}
           /\ offersYes' = (i = parts \/ Fault = "offer-early")
           /\ UNCHANGED <<parts, answer, decision, unofferedYes, sameConfig,
                          matchedBefore, timedOut, closed, called>>
\* Free text can match a label from another page. Only a final, offered yes counts.
Answer(a) == /\ phase = "answer" /\ answer' = a
             /\ LET more == a = "more" /\ page < parts
                IN /\ phase' = IF more THEN "show" ELSE "ready"
                   /\ decision' = CASE more -> "none"
                                    [] a = "yes" /\ ((page = parts /\ offersYes) \/ Fault = "accept-unoffered") -> "accept"
                                    [] a = "no" -> "decline"
                                    [] OTHER -> "cancel"
             /\ unofferedYes' = (a = "yes" /\ ~offersYes)
             /\ UNCHANGED <<parts, page, shown, offersYes, sameConfig, matchedBefore, timedOut, closed, called>>
\* The reply queue times out once for the whole question. A late chooser can still finish locally.
Lapse == /\ phase \in {"show", "answer", "ready"} /\ ~closed /\ ~timedOut
         /\ timedOut' = TRUE /\ closed' = (Fault # "ignore-timeout")
         /\ UNCHANGED <<phase, parts, page, shown, offersYes, answer, decision,
                        unofferedYes, sameConfig, matchedBefore, called>>
Resolve == /\ phase = "ready" /\ ~closed /\ closed' = TRUE
           /\ called' = ((decision = "accept" \/ Fault = "ignore-answer")
                         /\ (sameConfig \/ Fault = "skip-final-check"))
           /\ UNCHANGED <<phase, parts, page, shown, offersYes, answer, decision,
                          unofferedYes, sameConfig, matchedBefore, timedOut>>
\* Once the command has returned its request ID is absent from the host's request map.
Return == /\ closed /\ phase \in {"ready", "refused"} /\ phase' = "returned"
          /\ UNCHANGED <<parts, page, shown, offersYes, answer, decision, unofferedYes,
                         sameConfig, matchedBefore, timedOut, closed, called>>
ReuseClosed == /\ phase = "returned" /\ UNCHANGED vars
Next == (\E n \in Pages: Open(n) \/ Show(n)) \/ (\E a \in Answers: Answer(a))
        \/ ChangeConfig \/ CheckBefore \/ Lapse \/ Resolve \/ Return \/ ReuseClosed
Spec == Init /\ [][Next]_vars
LastPageOffersCall == offersYes => page = parts
FinalPageApproved == called => (page = parts /\ offersYes /\ answer = "yes")
AllPartsShown == decision = "accept" => shown = 1..parts
ConfigurationMatches == called => (matchedBefore /\ sameConfig)
WithinDeadline == called => ~timedOut
NeverApprovedAllThree == ~(called /\ parts = 3 /\ shown = Pages /\ ~unofferedYes)
OfferedAnswer == decision = "accept" => ~unofferedYes
====
