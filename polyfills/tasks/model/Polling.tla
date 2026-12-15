---- MODULE Polling ----
EXTENDS Naturals
CONSTANT Fence
\* One handle. Manual refresh and the timer share the pending request.
\* A change of owner invalidates the outstanding response just like shutdown.
VARIABLES state, pending, stopped, cancelled, told, beforeStop
vars == <<state, pending, stopped, cancelled, told, beforeStop>>
Init == /\ state = "open" /\ pending = FALSE /\ stopped = FALSE
        /\ beforeStop = FALSE /\ cancelled = FALSE /\ told = FALSE
Start == /\ state = "open" /\ ~stopped /\ pending' = TRUE
         /\ UNCHANGED <<state, stopped, cancelled, told, beforeStop>>
Cancel == /\ state = "open" /\ ~stopped /\ state' = "cancel-requested"
          /\ cancelled' = TRUE /\ UNCHANGED <<pending, stopped, told, beforeStop>>
Stop == /\ ~stopped /\ beforeStop' = told /\ stopped' = TRUE /\ UNCHANGED <<state, pending, cancelled, told>>
Reply == /\ pending /\ pending' = FALSE
         /\ UNCHANGED <<stopped, cancelled, beforeStop>>
         /\ IF Fence /\ (stopped \/ cancelled)
            THEN UNCHANGED <<state, told>>
            ELSE /\ state' = "completed" /\ told' = TRUE
Next == Start \/ Cancel \/ Stop \/ Reply
Spec == Init /\ [][Next]_vars
CancelledStaysCancelled == cancelled => (state = "cancel-requested" /\ ~told)
NoLateWake == stopped => (told = beforeStop)
NoCompletion == ~told
====
