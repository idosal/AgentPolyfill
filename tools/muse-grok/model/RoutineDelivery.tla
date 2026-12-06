--------------------------- MODULE RoutineDelivery ---------------------------
EXTENDS Integers
CONSTANT Fault
VARIABLES last, rows, phase, through, batch, attempt, firstBody, sends, retries, refusals,
          resent, acknowledgments, exposed, owner, titles, refusalAccepted
vars == <<last, rows, phase, through, batch, attempt, firstBody, sends, retries, refusals,
          resent, acknowledgments, exposed, owner, titles, refusalAccepted>>
Ids == 1..2
Init == /\ last = 0 /\ rows = {} /\ phase = "idle" /\ through = 0 /\ batch = {}
        /\ attempt = <<>> /\ firstBody = <<>> /\ sends = 0 /\ retries = 0 /\ refusals = 0
        /\ resent = FALSE /\ acknowledgments = {} /\ exposed = {} /\ owner = TRUE /\ titles = FALSE
        /\ refusalAccepted = FALSE
Append == /\ owner /\ last < 2 /\ last' = last+1 /\ rows' = rows \cup {last+1}
          /\ UNCHANGED <<phase,through,batch,attempt,firstBody,sends,retries,refusals,resent,acknowledgments,exposed,owner,titles,refusalAccepted>>
Reserve == /\ owner /\ phase = "idle" /\ last > through
           /\ \E n \in (through+1)..last :
                /\ batch' = (through+1)..n /\ attempt' = <<batch',titles>> /\ firstBody' = attempt'
           /\ phase' = "sending" /\ sends' = 0 /\ retries' = 0 /\ refusals' = 0 /\ resent' = FALSE
           /\ UNCHANGED <<last,rows,through,acknowledgments,exposed,owner,titles,refusalAccepted>>
Post == /\ owner /\ phase = "sending" /\ phase' = "posted" /\ sends' = sends+1
        /\ UNCHANGED <<last,rows,through,batch,attempt,firstBody,retries,refusals,resent,acknowledgments,exposed,owner,titles,refusalAccepted>>
\* Grok refuses the post (HTTP 408 or 429), so it started no run. The watcher records the refusal.
\* (Under the accept-refusal control, the watcher takes the refusal for an acceptance.)
Refuse == /\ owner /\ phase = "posted" /\ refusals < 1
          /\ IF Fault = "accept-refusal"
             THEN /\ phase' = "idle" /\ acknowledgments' = acknowledgments \cup {batch}
                  /\ through' = (IF 2 \in batch THEN 2 ELSE 1) /\ refusalAccepted' = TRUE
                  /\ UNCHANGED refusals
             ELSE /\ phase' = "refused" /\ refusals' = refusals+1
                  /\ UNCHANGED <<through,acknowledgments,refusalAccepted>>
          /\ UNCHANGED <<last,rows,batch,attempt,firstBody,sends,retries,resent,exposed,owner,titles>>
\* Any other answer, or none: the post may have started a run.
Unclear == /\ owner /\ phase = "posted" /\ phase' = "unknown"
           /\ UNCHANGED <<last,rows,through,batch,attempt,firstBody,sends,retries,refusals,resent,acknowledgments,exposed,owner,titles,refusalAccepted>>
\* The watcher sends a refused batch again, unchanged, clearing the refusal first.
\* (Under the resend-unclear control, it also resends after an unclear answer.)
Resend == /\ owner /\ (phase = "refused" \/ (Fault = "resend-unclear" /\ phase = "unknown"))
          /\ phase' = "sending" /\ resent' = TRUE
          /\ UNCHANGED <<last,rows,through,batch,attempt,firstBody,sends,retries,refusals,acknowledgments,exposed,owner,titles,refusalAccepted>>
\* Even a crash between reserving and posting must be treated as ambiguous. A recorded refusal
\* survives. (Under the keep-refusal control, a resend leaves the refusal recorded.)
Crash == /\ owner /\ owner' = FALSE
         /\ phase' = CASE phase \in {"sending", "posted"} /\ Fault = "keep-refusal" /\ resent -> "refused"
                       [] phase \in {"sending", "posted"} -> "unknown"
                       [] OTHER -> phase
         /\ UNCHANGED <<last,rows,through,batch,attempt,firstBody,sends,retries,refusals,resent,acknowledgments,exposed,titles,refusalAccepted>>
Restart == /\ ~owner /\ owner' = TRUE
           /\ phase' = IF Fault = "automatic-retry" /\ phase = "unknown" THEN "sending" ELSE phase
           /\ UNCHANGED <<last,rows,through,batch,attempt,firstBody,sends,retries,refusals,resent,acknowledgments,exposed,titles,refusalAccepted>>
ExplicitRetry == /\ owner /\ phase = "unknown" /\ retries < 1
                 /\ retries' = retries+1 /\ phase' = "sending"
                 /\ attempt' = IF Fault = "rebuilt-retry" THEN <<batch,titles>> ELSE attempt
                 /\ UNCHANGED <<last,rows,through,batch,firstBody,sends,refusals,resent,acknowledgments,exposed,owner,titles,refusalAccepted>>
\* A 200 response or an operator's confirmation identifies this exact held batch.
Accept == /\ owner /\ phase \in {"posted", "unknown"} /\ phase' = "idle"
          /\ acknowledgments' = acknowledgments \cup {batch}
          /\ through' = IF 2 \in batch THEN 2 ELSE 1
          /\ UNCHANGED <<last,rows,batch,attempt,firstBody,sends,retries,refusals,resent,exposed,owner,titles,refusalAccepted>>
Read == /\ \E r \in SUBSET Ids : /\ r # {} /\ r \subseteq rows
           /\ (r \in acknowledgments \/ (Fault = "read-held" /\ phase # "idle" /\ r = batch))
           /\ exposed' = exposed \cup {r}
        /\ UNCHANGED <<last,rows,phase,through,batch,attempt,firstBody,sends,retries,refusals,resent,acknowledgments,owner,titles,refusalAccepted>>
Expire == /\ owner /\ \E r \in acknowledgments : /\ r \subseteq rows /\ rows' = rows \ r
          /\ UNCHANGED <<last,phase,through,batch,attempt,firstBody,sends,retries,refusals,resent,acknowledgments,exposed,owner,titles,refusalAccepted>>
ChangeTitles == /\ titles' = ~titles
                /\ UNCHANGED <<last,rows,phase,through,batch,attempt,firstBody,sends,retries,refusals,resent,acknowledgments,exposed,owner,refusalAccepted>>
Next == Append \/ Reserve \/ Post \/ Refuse \/ Unclear \/ Resend \/ Crash \/ Restart \/ ExplicitRetry
        \/ Accept \/ Read \/ Expire \/ ChangeTitles
\* Only posts Grok didn't refuse can have started a run: at most one, plus each explicit retry.
NoAutomaticReplay == sends - refusals <= 1+retries
ExactRetryBody == attempt = firstBody
OnlyAcceptedReads == exposed \subseteq acknowledgments
UnsentRetained == ((through+1)..last) \subseteq rows
\* A refused batch is never taken as delivered.
RefusalNotDelivery == ~refusalAccepted
=============================================================================
