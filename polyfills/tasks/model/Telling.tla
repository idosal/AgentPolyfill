---- MODULE Telling ----
EXTENDS Naturals
CONSTANTS AnyUsedWindow, OneAtATime, LookAgain, SaveOnClose
\* Two windows of one session. One of them follows the task and saves the notice
\* that it finished. A window the person has used can wake the session with it.
Windows == {1, 2}
VARIABLES open, used, follows, finished, due, held, phase, wakes
vars == <<open, used, follows, finished, due, held, phase, wakes>>

Init == /\ open = [w \in Windows |-> TRUE] /\ used = [w \in Windows |-> FALSE]
        /\ follows = 1 /\ finished = FALSE /\ due = FALSE /\ held = 0
        /\ phase = [w \in Windows |-> "idle"] /\ wakes = 0

May(w) == open[w] /\ used[w] /\ (AnyUsedWindow \/ follows = w)
Release(w) == IF held = w THEN 0 ELSE held

Use(w) == /\ open[w] /\ ~used[w] /\ used' = [used EXCEPT ![w] = TRUE]
          /\ UNCHANGED <<open, follows, finished, due, held, phase, wakes>>
Finish == /\ ~finished /\ follows # 0 /\ finished' = TRUE /\ due' = TRUE
          /\ UNCHANGED <<open, used, follows, held, phase, wakes>>
\* A window sees the saved notice before it holds the claim on telling.
Look(w) == /\ May(w) /\ due /\ phase[w] = "idle" /\ phase' = [phase EXCEPT ![w] = "saw"]
           /\ UNCHANGED <<open, used, follows, finished, due, held, wakes>>
Claim(w) == /\ phase[w] = "saw" /\ (held = 0 \/ ~OneAtATime)
            /\ held' = w /\ phase' = [phase EXCEPT ![w] = "holds"]
            /\ UNCHANGED <<open, used, follows, finished, due, wakes>>
Wake(w) == /\ phase[w] = "holds" /\ (due \/ ~LookAgain)
           /\ wakes' = wakes + 1 /\ phase' = [phase EXCEPT ![w] = "sent"]
           /\ UNCHANGED <<open, used, follows, finished, due, held>>
\* Nothing was left to tell, or the host refused the wake: the notice stays as it is.
GiveUp(w) == /\ phase[w] \in {"saw", "holds"} /\ phase' = [phase EXCEPT ![w] = "idle"]
             /\ held' = Release(w) /\ UNCHANGED <<open, used, follows, finished, due, wakes>>
Save(w) == /\ phase[w] = "sent" /\ due' = FALSE /\ phase' = [phase EXCEPT ![w] = "idle"]
           /\ held' = Release(w) /\ UNCHANGED <<open, used, follows, finished, wakes>>
Close(w) == /\ open[w] /\ open' = [open EXCEPT ![w] = FALSE] /\ used' = [used EXCEPT ![w] = FALSE]
            /\ due' = IF phase[w] = "sent" /\ SaveOnClose THEN FALSE ELSE due
            /\ phase' = [phase EXCEPT ![w] = "idle"] /\ held' = Release(w)
            /\ follows' = IF follows # w THEN follows ELSE IF open[3 - w] THEN 3 - w ELSE 0
            /\ UNCHANGED <<finished, wakes>>
Open(w) == /\ ~open[w] /\ open' = [open EXCEPT ![w] = TRUE]
           /\ follows' = IF follows = 0 THEN w ELSE follows
           /\ UNCHANGED <<used, finished, due, held, phase, wakes>>
Next == Finish \/ \E w \in Windows: Use(w) \/ Look(w) \/ Claim(w) \/ Wake(w) \/ GiveUp(w) \/ Save(w) \/ Close(w) \/ Open(w)
Spec == Init /\ [][Next]_vars

ToldOnce == wakes <= 1
NotLost == finished /\ wakes = 0 => due
UsedWindowCanTell == \A w \in Windows: open[w] /\ used[w] => May(w)
NeverTold == wakes = 0
====
