---- MODULE Telling ----
EXTENDS Naturals
CONSTANTS AnyUsedWindow, OneAtATime, LookAgain, SaveOnClose, DeliveredFirst
\* Two windows of one session. One of them follows the task and saves the notice
\* that it finished. A window the person has used can wake the session with it. A
\* result that was read there needs no notice any more.
Windows == {1, 2}
VARIABLES open, used, follows, finished, due, held, phase, wakes, reading, read
asked == <<reading, read>>
vars == <<open, used, follows, finished, due, held, phase, wakes, reading, read>>

Init == /\ open = [w \in Windows |-> TRUE] /\ used = [w \in Windows |-> FALSE]
        /\ follows = 1 /\ finished = FALSE /\ due = FALSE /\ held = 0
        /\ phase = [w \in Windows |-> "idle"] /\ wakes = 0
        /\ reading = [w \in Windows |-> FALSE] /\ read = FALSE

May(w) == open[w] /\ used[w] /\ (AnyUsedWindow \/ follows = w)
Release(w) == IF held = w THEN 0 ELSE held

Use(w) == /\ open[w] /\ ~used[w] /\ used' = [used EXCEPT ![w] = TRUE]
          /\ UNCHANGED <<open, follows, finished, due, held, phase, wakes, asked>>
Finish == /\ ~finished /\ follows # 0 /\ finished' = TRUE /\ due' = TRUE
          /\ UNCHANGED <<open, used, follows, held, phase, wakes, asked>>
\* A window sees the saved notice before it holds the claim on telling.
Look(w) == /\ May(w) /\ due /\ phase[w] = "idle" /\ phase' = [phase EXCEPT ![w] = "saw"]
           /\ UNCHANGED <<open, used, follows, finished, due, held, wakes, asked>>
Claim(w) == /\ phase[w] = "saw" /\ (held = 0 \/ ~OneAtATime)
            /\ held' = w /\ phase' = [phase EXCEPT ![w] = "holds"]
            /\ UNCHANGED <<open, used, follows, finished, due, wakes, asked>>
Wake(w) == /\ phase[w] = "holds" /\ (due \/ ~LookAgain)
           /\ wakes' = wakes + 1 /\ phase' = [phase EXCEPT ![w] = "sent"]
           /\ UNCHANGED <<open, used, follows, finished, due, held, asked>>
\* Nothing was left to tell, or the host refused the wake: the notice stays as it is.
GiveUp(w) == /\ phase[w] \in {"saw", "holds"} /\ phase' = [phase EXCEPT ![w] = "idle"]
             /\ held' = Release(w) /\ UNCHANGED <<open, used, follows, finished, due, wakes, asked>>
Save(w) == /\ phase[w] = "sent" /\ due' = FALSE /\ phase' = [phase EXCEPT ![w] = "idle"]
           /\ held' = Release(w) /\ UNCHANGED <<open, used, follows, finished, wakes, asked>>
Close(w) == /\ open[w] /\ open' = [open EXCEPT ![w] = FALSE] /\ used' = [used EXCEPT ![w] = FALSE]
            /\ due' = IF phase[w] = "sent" /\ SaveOnClose THEN FALSE ELSE due
            /\ phase' = [phase EXCEPT ![w] = "idle"] /\ held' = Release(w)
            /\ follows' = IF follows # w THEN follows ELSE IF open[3 - w] THEN 3 - w ELSE 0
            /\ UNCHANGED <<finished, wakes>>
            /\ reading' = [reading EXCEPT ![w] = FALSE] /\ read' = read
Open(w) == /\ ~open[w] /\ open' = [open EXCEPT ![w] = TRUE]
           /\ follows' = IF follows = 0 THEN w ELSE follows
           /\ UNCHANGED <<used, finished, due, held, phase, wakes, asked>>
\* The result is asked for in a window: the call is answered, or cancelled before it is.
Ask(w) == /\ open[w] /\ used[w] /\ finished /\ ~reading[w] /\ ~read
          /\ reading' = [reading EXCEPT ![w] = TRUE] /\ due' = (due /\ DeliveredFirst)
          /\ UNCHANGED <<open, used, follows, finished, held, phase, wakes, read>>
Answer(w) == /\ reading[w] /\ reading' = [reading EXCEPT ![w] = FALSE] /\ read' = TRUE /\ due' = FALSE
             /\ UNCHANGED <<open, used, follows, finished, held, phase, wakes>>
Cancel(w) == /\ reading[w] /\ reading' = [reading EXCEPT ![w] = FALSE]
             /\ UNCHANGED <<open, used, follows, finished, due, held, phase, wakes, read>>
Next == Finish \/ \E w \in Windows: Use(w) \/ Look(w) \/ Claim(w) \/ Wake(w) \/ GiveUp(w) \/ Save(w) \/ Close(w) \/ Open(w)
                  \/ Ask(w) \/ Answer(w) \/ Cancel(w)
Spec == Init /\ [][Next]_vars

ToldOnce == wakes <= 1
NotLost == finished /\ wakes = 0 => due \/ read \/ \E w \in Windows: reading[w]
UsedWindowCanTell == \A w \in Windows: open[w] /\ used[w] => May(w)
NeverTold == wakes = 0
====
