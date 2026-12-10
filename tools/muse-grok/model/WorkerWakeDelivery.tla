--------------------------- MODULE WorkerWakeDelivery ---------------------------
\* One batch in the hosted Grok Bot Worker. Each wake request starts at most one Grok run, and a
\* refusal (HTTP 408 or 429) or another 4xx starts none. A run that starts reads its batch.
EXTENDS Integers
CONSTANT Fault
VARIABLES phase, startedNow, runs, unread, read, sends, retries, accepted, waited
vars == <<phase, startedNow, runs, unread, read, sends, retries, accepted, waited>>

\* phase: "ready" to send, "out" while a request is out, "refused" after 408 or 429, "waiting" for a
\* read after an unclear outcome, "cut" after a restart cut a request off, "held" after another 4xx,
\* and "done" once the batch counts as delivered.
Init == /\ phase = "ready" /\ startedNow = FALSE /\ runs = 0 /\ unread = 0 /\ read = FALSE
        /\ sends = 0 /\ retries = 0 /\ accepted = FALSE /\ waited = FALSE

\* A read settles the batch. (Under the ignore-read control, the Worker misses it.)
Settles == read /\ Fault # "ignore-read"

Send == /\ phase = "ready" /\ sends < 3
        /\ phase' = "out" /\ sends' = sends + 1 /\ startedNow' = FALSE
        /\ UNCHANGED <<runs, unread, read, retries, accepted, waited>>
\* Grok starts a run for the latest request, possibly after the Worker stopped waiting for its reply.
Start == /\ phase \in {"out", "waiting", "cut"} /\ ~startedNow
         /\ startedNow' = TRUE /\ runs' = runs + 1 /\ unread' = unread + 1
         /\ UNCHANGED <<phase, read, sends, retries, accepted, waited>>
\* A run reads the batch at any time. The Worker records the read while the batch is open.
RunRead == /\ unread > 0 /\ unread' = unread - 1
           /\ read' = IF phase = "done" THEN read ELSE TRUE
           /\ UNCHANGED <<phase, startedNow, runs, sends, retries, accepted, waited>>
Accepted == /\ phase = "out" /\ startedNow /\ phase' = "done"
            /\ UNCHANGED <<startedNow, runs, unread, read, sends, retries, accepted, waited>>
Refuse == /\ phase = "out" /\ ~startedNow
          /\ phase' = IF Settles THEN "done" ELSE "refused"
          /\ UNCHANGED <<startedNow, runs, unread, read, sends, retries, accepted, waited>>
Reject == /\ phase = "out" /\ ~startedNow
          /\ phase' = IF Settles THEN "done" ELSE "held"
          /\ UNCHANGED <<startedNow, runs, unread, read, sends, retries, accepted, waited>>
\* A timeout, a network error or a 5xx. (Under the retry-unclear control, the Worker treats it as
\* a refusal and sends the batch again on the backoff.)
Unclear == /\ phase = "out"
           /\ phase' = CASE Settles -> "done"
                         [] Fault = "retry-unclear" -> "refused"
                         [] OTHER -> "waiting"
           /\ UNCHANGED <<startedNow, runs, unread, read, sends, retries, accepted, waited>>
CutOff == /\ phase = "out" /\ phase' = "cut"
          /\ UNCHANGED <<startedNow, runs, unread, read, sends, retries, accepted, waited>>
\* On restart a cut-off request is unclear. (Under the restart-resend control, it goes out again.)
Recover == /\ phase = "cut"
           /\ phase' = CASE Settles -> "done"
                         [] Fault = "restart-resend" -> "ready"
                         [] OTHER -> "waiting"
           /\ UNCHANGED <<startedNow, runs, unread, read, sends, retries, accepted, waited>>
\* A read while no request is out settles the batch at once.
Settle == /\ phase \in {"refused", "waiting", "held", "cut"} /\ Settles /\ phase' = "done"
          /\ UNCHANGED <<startedNow, runs, unread, read, sends, retries, accepted, waited>>
\* The wait ends without a read. The Worker relies on every run Grok started having read its batch
\* by then. (The late-read control drops that assumption.)
WaitEnds == /\ phase = "waiting" /\ ~Settles /\ (unread = 0 \/ Fault = "late-read")
            /\ phase' = "ready" /\ waited' = TRUE
            /\ UNCHANGED <<startedNow, runs, unread, read, sends, retries, accepted>>
Backoff == /\ phase = "refused" /\ ~Settles /\ phase' = "ready"
           /\ UNCHANGED <<startedNow, runs, unread, read, sends, retries, accepted, waited>>
\* The operator sends a waiting or held batch again, or confirms that it arrived.
OperatorRetry == /\ phase \in {"waiting", "held"} /\ ~Settles /\ retries < 1
                 /\ retries' = retries + 1 /\ phase' = "ready"
                 /\ UNCHANGED <<startedNow, runs, unread, read, sends, accepted, waited>>
OperatorAccept == /\ phase \in {"waiting", "held"} /\ phase' = "done" /\ accepted' = TRUE
                  /\ UNCHANGED <<startedNow, runs, unread, read, sends, retries, waited>>
Next == Send \/ Start \/ RunRead \/ Accepted \/ Refuse \/ Reject \/ Unclear \/ CutOff \/ Recover
        \/ Settle \/ WaitEnds \/ Backoff \/ OperatorRetry \/ OperatorAccept

\* Grok runs the batch at most once, plus once for each operator retry.
NoSecondRun == runs <= 1 + retries
\* The batch counts as delivered only after a run started or the operator confirmed it.
NoFalseDelivery == phase = "done" => (runs >= 1 \/ accepted)
\* Witness: after an unclear outcome and a wait with no read, the batch reaches one run without the operator.
NeverRecoversAlone == ~(phase = "done" /\ waited /\ runs = 1 /\ retries = 0 /\ ~accepted)
=============================================================================
