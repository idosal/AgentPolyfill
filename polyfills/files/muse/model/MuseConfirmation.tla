---- MODULE MuseConfirmation ----
EXTENDS Naturals
CONSTANT Fault
Bindings == 1..2
Codes == 1..3
VARIABLES phase, binding, code, lastIssued, history, expired, permit, lock, validYes,
          uses, callProof, typedCurrent, uniqueCode, keptFresh, liveServer, epoch, origin
vars == <<phase, binding, code, lastIssued, history, expired, permit, lock, validYes,
          uses, callProof, typedCurrent, uniqueCode, keptFresh, liveServer, epoch, origin>>
Init == /\ phase = "empty" /\ binding = 0 /\ code = 0 /\ lastIssued = 0 /\ history = {}
        /\ expired = FALSE /\ permit = FALSE /\ lock = "free" /\ validYes = FALSE /\ uses = 0
        /\ callProof = <<TRUE, TRUE, TRUE>> /\ typedCurrent = TRUE /\ uniqueCode = TRUE /\ keptFresh = TRUE
        /\ liveServer = FALSE /\ epoch = 0 /\ origin = 0
Writable == lock = "free"
Open == phase # "empty"
Same(k) == k = binding \/ Fault = "ignore-binding"
Live == permit \/ Fault = "ignore-permit"
Fresh == ~expired \/ Fault = "consume-expired"
Reusable(k) == Open /\ Same(k) /\ Fresh /\ Live
Server == <<liveServer, epoch>>
Question == <<phase, binding, code, expired, permit, validYes, origin>>
Empty == /\ phase' = "empty" /\ binding' = 0 /\ code' = 0
         /\ expired' = FALSE /\ permit' = FALSE /\ validYes' = FALSE /\ origin' = 0
Issue(k,c) ==
    /\ Writable /\ ~Reusable(k) /\ (c \notin history \/ (Fault = "repeat-code" /\ c # lastIssued))
    /\ lastIssued' = c /\ uniqueCode' = (c \notin history) /\ history' = history \cup {c}
    /\ phase' = "pending" /\ binding' = k /\ code' = c /\ expired' = FALSE
    /\ permit' = TRUE /\ validYes' = FALSE /\ uses' = 0 /\ origin' = 0
    /\ UNCHANGED <<lock, callProof, typedCurrent, keptFresh, Server>>
Show == /\ Writable /\ phase = "pending" /\ ~expired /\ permit
        /\ phase' = "shown"
        /\ UNCHANGED <<binding, code, expired, permit, validYes, origin, lock, lastIssued, history, uses, callProof, typedCurrent, uniqueCode, keptFresh, Server>>
Prepare(k) == /\ Writable /\ Reusable(k)
              /\ phase' = IF phase = "shown" THEN "pending" ELSE phase
              /\ UNCHANGED <<binding, code, lastIssued, history, expired, permit, lock, validYes, uses, callProof, typedCurrent, uniqueCode, keptFresh, Server, origin>>
Consume(k,c) ==
    /\ (code = c \/ Fault = "ignore-code")
    /\ Writable /\ Reusable(k) /\ (phase = "approved" \/ Fault = "skip-yes") /\ uses < 2
    /\ callProof' = <<validYes /\ ~expired /\ permit, k = binding, code = c>> /\ uses' = uses + 1
    /\ IF Fault = "keep-approval" THEN UNCHANGED Question ELSE Empty
    /\ UNCHANGED <<lock, lastIssued, history, typedCurrent, uniqueCode, keptFresh, Server>>
\* The final dispatch lookup or deadline rejects a prepared grant.
Miss(c) == /\ Writable /\ (phase # "approved" \/ c # code) /\ UNCHANGED vars
Reject(k) == /\ Writable /\ phase = "approved" /\ (expired \/ ~permit \/ k # binding) /\ Empty
          /\ UNCHANGED <<lock, lastIssued, history, uses, callProof, typedCurrent, uniqueCode, keptFresh, Server>>
Prompt(c,on) ==
    /\ Writable
    /\ LET accepts == on /\ permit /\ (phase = "shown" \/ (phase = "pending" /\ Fault = "skip-display")) /\ (~expired \/ Fault = "type-expired")
                        /\ (c = code \/ Fault = "type-other")
           cancels == Open /\ (~on \/ ~permit \/ expired \/ (phase = "approved" /\ c # code) \/ (phase = "pending" /\ c = code) \/ c = 0)
       IN /\ IF accepts THEN
                 /\ phase' = "approved" /\ validYes' = (~expired /\ c = code /\ phase = "shown")
                 /\ origin' = IF liveServer THEN epoch ELSE 0
                 /\ UNCHANGED <<binding, code, expired, permit>>
             ELSE IF cancels THEN
                 IF Fault = "ignore-revocation" THEN
                     /\ validYes' = FALSE /\ UNCHANGED <<phase, binding, code, expired, permit, origin>>
                 ELSE Empty
             ELSE UNCHANGED Question
          /\ typedCurrent' = IF accepts THEN (~expired /\ c = code /\ phase = "shown") ELSE typedCurrent
    /\ UNCHANGED <<lock, lastIssued, history, uses, callProof, uniqueCode, keptFresh, Server>>
Expire == /\ Open /\ ~expired /\ expired' = TRUE
          /\ UNCHANGED <<phase, binding, code, lastIssued, history, permit, lock, validYes, uses, callProof, typedCurrent, uniqueCode, keptFresh, origin, Server>>
Sweep == /\ Writable
         /\ LET removes == expired \/ Fault = "early-sweep"
            IN /\ IF removes THEN Empty ELSE UNCHANGED Question
               /\ keptFresh' = ~(Open /\ ~expired /\ removes)
         /\ UNCHANGED <<lock, lastIssued, history, uses, callProof, typedCurrent, uniqueCode, Server>>
Purge == /\ Writable
         /\ IF Fault = "ignore-purge" THEN /\ validYes' = FALSE /\ UNCHANGED <<phase, binding, code, expired, permit, origin>>
            ELSE Empty
         /\ UNCHANGED <<lock, lastIssued, history, uses, callProof, typedCurrent, uniqueCode, keptFresh, Server>>
Hold == /\ Writable /\ lock' = "held"
        /\ UNCHANGED <<Question, lastIssued, history, uses, callProof, typedCurrent, uniqueCode, keptFresh, Server>>
Release == /\ ~Writable /\ lock' = "free"
           /\ UNCHANGED <<Question, lastIssued, history, uses, callProof, typedCurrent, uniqueCode, keptFresh, Server>>
\* The writer keeps the OS lock. A failed prompt or purge withdraws the permit independently.
Withdraw == /\ ~Writable /\ permit' = FALSE /\ validYes' = FALSE
            /\ UNCHANGED <<phase, binding, code, expired, lock, lastIssued, history, uses, callProof, typedCurrent, uniqueCode, keptFresh, origin, Server>>
Busy == /\ ~Writable /\ UNCHANGED vars
Start == /\ Writable /\ liveServer' = TRUE
         /\ epoch' = IF epoch = 1 THEN 2 ELSE 1
         /\ IF origin = 0 \/ Fault = "keep-earlier-instance" THEN UNCHANGED Question ELSE Empty
         /\ UNCHANGED <<lock, lastIssued, history, uses, callProof, typedCurrent, uniqueCode, keptFresh>>
Stop == /\ Writable /\ liveServer /\ liveServer' = FALSE /\ UNCHANGED epoch
        /\ UNCHANGED <<Question, lock, lastIssued, history, uses, callProof, typedCurrent, uniqueCode, keptFresh>>
Next == (\E k \in Bindings: Prepare(k) \/ Reject(k) \/ (\E c \in Codes: Issue(k,c) \/ Consume(k,c) \/ Miss(c)))
        \/ (\E c \in 0..3, on \in BOOLEAN: Prompt(c,on)) \/ Show \/ Expire \/ Sweep
        \/ Purge \/ Hold \/ Release \/ Withdraw \/ Busy
        \/ Start \/ Stop
Spec == Init /\ [][Next]_vars
CurrentUnrevokedYes == callProof[1]
SameBinding == callProof[2]
SameQuestion == callProof[3]
SingleUse == uses <= 1
OnlyCurrentPhraseApproves == typedCurrent
PreviouslyUnusedCode == uniqueCode
SweepPreservesFresh == keptFresh
NoEarlierInstanceApproval == phase # "approved" \/ origin = 0 \/ origin = epoch
NeverCalled == uses = 0
====
