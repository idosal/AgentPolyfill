---- MODULE Upload ----
EXTENDS Naturals

CONSTANTS RequireConsent, RequireBatch, AllowReplay
VARIABLES phase, approved, calls, checked, sent, retries, expired, lateTransfer
vars == <<phase, approved, calls, checked, sent, retries, expired, lateTransfer>>

Init == /\ phase = "inspect" /\ approved = FALSE /\ calls = 0
        /\ checked = FALSE /\ sent = 0 /\ retries = 0 /\ expired = FALSE /\ lateTransfer = FALSE

Move(to) == /\ phase' = to /\ UNCHANGED <<approved, calls, checked, sent, retries, expired, lateTransfer>>

Inspect == /\ phase = "inspect" /\ Move("question")
Answer(yes) == /\ phase = "question" /\ approved' = yes
               /\ phase' = IF yes \/ ~RequireConsent THEN "initial" ELSE "done"
               /\ UNCHANGED <<calls, checked, sent, retries, expired, lateTransfer>>
Call(inline) == /\ phase = "initial" /\ calls' = 1
                /\ phase' = IF inline THEN "complete" ELSE "metadata"
                /\ UNCHANGED <<approved, checked, sent, retries, expired, lateTransfer>>

\* Metadata rejection and invalid or incomplete target lists end before the first write.
Targets == /\ phase = "metadata" /\ Move("validate")
Validate == /\ phase = "validate" /\ checked' = TRUE /\ phase' = "transfer"
            /\ UNCHANGED <<approved, calls, sent, retries, expired, lateTransfer>>
Expire == /\ phase = "transfer" /\ ~expired /\ expired' = TRUE
          /\ UNCHANGED <<phase, approved, calls, checked, sent, retries, lateTransfer>>
\* Each successful start represents one file receiving 2xx; a failed transfer ends the batch.
Transfer == /\ phase = "transfer" /\ sent < 2 /\ ~expired
            /\ sent' = sent + 1 /\ lateTransfer' = expired
            /\ UNCHANGED <<phase, approved, calls, checked, retries, expired>>
Retry == /\ phase = "transfer" /\ (sent = 2 \/ ~RequireBatch)
         /\ retries' = retries + 1 /\ phase' = "retry"
         /\ UNCHANGED <<approved, calls, checked, sent, expired, lateTransfer>>
\* The target expiry is a latest start time, so an already finished batch can be retried.
Reply == /\ phase = "retry" /\ (Move("complete") \/ Move("unknown") \/ Move("second_request"))
Replay == /\ AllowReplay /\ phase \in {"unknown", "second_request"} /\ retries < 2
          /\ retries' = retries + 1 /\ phase' = "retry"
          /\ UNCHANGED <<approved, calls, checked, sent, expired, lateTransfer>>
Download == /\ phase = "complete" /\ Move("saved")
Stop == /\ phase # "done" /\ Move("done")
Next == Inspect \/ Stop \/ Targets \/ Validate \/ Expire \/ Transfer \/ Retry \/ Reply \/ Replay \/ Download
        \/ (\E b \in BOOLEAN: Answer(b) \/ Call(b))
Spec == Init /\ [][Next]_vars

OnlyAfterConsent == calls = 0 \/ approved
OnlyAfterChecks == sent = 0 \/ checked
OnlyCompleteBatch == retries = 0 \/ sent = 2
AtMostOnce == calls <= 1 /\ retries <= 1
NoLateTransfer == ~lateTransfer
NeverRetried == retries = 0
NeverSavedAfterUpload == ~(phase = "saved" /\ retries = 1)
====
