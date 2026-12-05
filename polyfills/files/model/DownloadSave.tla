---- MODULE DownloadSave ----
EXTENDS Naturals, FiniteSets
CONSTANTS CheckBeforeNaming, AskBeforeCalling
\* One call of a tool whose result names two files. The files have the same name, and the server
\* can send bytes that don't match what it said. The person can refuse, and the host can cancel
\* at any point. A file has its name in the folder only once its bytes are checked.
Files == {1, 2}
VARIABLES phase, answer, calls, bytes, part, named, slot
vars == <<phase, answer, calls, bytes, part, named, slot>>
Init == /\ phase = "ask" /\ answer = "none" /\ calls = 0
        /\ bytes = [f \in Files |-> "none"] /\ part = {} /\ named = {} /\ slot = [f \in Files |-> 0]
Answer(yes) == /\ phase = "ask" /\ answer = "none"
               /\ answer' = (IF yes THEN "yes" ELSE "no")
               /\ phase' = (IF yes \/ ~AskBeforeCalling THEN "ready" ELSE "done")
               /\ UNCHANGED <<calls, bytes, part, named, slot>>
Call == /\ phase = "ready" /\ calls' = calls + 1 /\ phase' = "fetch"
        /\ UNCHANGED <<answer, bytes, part, named, slot>>
\* Files are fetched in the order the server listed them.
Turn(f) == \A g \in Files: g < f => bytes[g] # "none" /\ g \notin part
Receive(f, good) == /\ phase = "fetch" /\ bytes[f] = "none" /\ Turn(f)
                    /\ bytes' = [bytes EXCEPT ![f] = IF good THEN "good" ELSE "bad"]
                    /\ part' = part \cup {f} /\ UNCHANGED <<phase, answer, calls, named, slot>>
\* The smallest number no file of this result has.
Free == CHOOSE n \in 1..3: /\ \A g \in named: slot[g] # n
                           /\ \A m \in 1..3: m < n => \E g \in named: slot[g] = m
Settle(f) == /\ phase = "fetch" /\ f \in part /\ part' = part \ {f}
             /\ IF bytes[f] = "good" \/ ~CheckBeforeNaming
                THEN named' = named \cup {f} /\ slot' = [slot EXCEPT ![f] = Free]
                ELSE UNCHANGED <<named, slot>>
             /\ UNCHANGED <<phase, answer, calls, bytes>>
Finish == /\ phase = "fetch" /\ part = {} /\ \A f \in Files: bytes[f] # "none"
          /\ phase' = "done" /\ UNCHANGED <<answer, calls, bytes, part, named, slot>>
\* What was being written is removed. What already has its name was checked, and stays.
Cancel == /\ phase # "done" /\ phase' = "done" /\ part' = {}
          /\ UNCHANGED <<answer, calls, bytes, named, slot>>
Next == (\E yes \in BOOLEAN: Answer(yes)) \/ Call \/ Finish \/ Cancel
        \/ (\E f \in Files: Settle(f) \/ (\E good \in BOOLEAN: Receive(f, good)))
Spec == Init /\ [][Next]_vars
OnlyCheckedFiles == \A f \in named: bytes[f] = "good"
OnlyAfterYes == calls = 0 \/ answer = "yes"
CalledOnce == calls <= 1
NoneReplaced == \A f, g \in named: slot[f] = slot[g] => f = g
NothingLeftOver == phase = "done" => part = {}
NeverBothSaved == named # Files
====
