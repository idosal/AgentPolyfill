------------------------- MODULE CloudRoutineCheck -------------------------
\* The Events Cloud and Grok's "Watch an app" trigger. The trigger checks the hub; after MaxFailures
\* failed checks in a row it stops, and says nothing. A re-saved trigger's first check counts what
\* it lists as seen and starts no run. The hub answers every check while it is up, whatever a
\* publisher does. When no check has come for a while, the next call from the bot is told, with the
\* events no check has listed, and the bot re-saves the trigger. Events that arrive after that are
\* left out of the next HoldChecks checks, or until an hour passes, which takes the trigger stopping
\* again. Assumed: at most one check by hand between a notice and the routine's next check, and a
\* check by hand reports what it lists.
EXTENDS Integers
CONSTANT Fault
Events == {"e1", "e2", "e3"}
MaxFailures == 2
HoldChecks == IF Fault = "hold-one-check" THEN 1 ELSE 2
VARIABLES up, slow, failures, trigger, stale, received, unlisted, fresh, seen, told,
          held, holdLeft, byHand, baseline, failedWhileUp, resaved
vars == <<up, slow, failures, trigger, stale, received, unlisted, fresh, seen, told,
          held, holdLeft, byHand, baseline, failedWhileUp, resaved>>

Init == /\ up = TRUE /\ slow = FALSE /\ failures = 0 /\ trigger = "running" /\ stale = FALSE
        /\ received = {} /\ unlisted = {} /\ fresh = {} /\ seen = {} /\ told = {}
        /\ held = {} /\ holdLeft = 0 /\ byHand = 0 /\ baseline = FALSE
        /\ failedWhileUp = FALSE /\ resaved = FALSE

\* A publisher's event reaches the hub: from a poll that ended after its check, or from the user's Mac.
Arrive == \E e \in Events \ received :
            /\ up
            /\ received' = received \cup {e}
            /\ unlisted' = unlisted \cup {e}
            /\ fresh' = fresh \cup {e}
            /\ held' = IF holdLeft > 0 THEN held \cup {e} ELSE held
            /\ UNCHANGED <<up, slow, failures, trigger, stale, seen, told, holdLeft, byHand, baseline, failedWhileUp, resaved>>

\* What a check that reaches the hub lists, and what it leaves for later.
Listed == received \ held
Answered == /\ unlisted' = unlisted \ Listed
            /\ fresh' = {}
            /\ holdLeft' = IF holdLeft > 0 THEN holdLeft - 1 ELSE 0
            /\ held' = IF holdLeft > 1 THEN held ELSE {}
            /\ stale' = FALSE

\* The trigger's check. A re-saved trigger's first check records what it lists and reports nothing.
Check == /\ trigger = "running"
         /\ IF up /\ (Fault # "wait-for-publisher" \/ ~slow)
            THEN /\ told' = IF baseline THEN told ELSE told \cup (Listed \ seen)
                 /\ seen' = seen \cup Listed
                 /\ Answered
                 /\ baseline' = FALSE /\ failures' = 0
                 /\ UNCHANGED <<up, slow, trigger, received, byHand, failedWhileUp, resaved>>
            ELSE /\ failures' = failures + 1
                 /\ trigger' = IF failures + 1 >= MaxFailures THEN "stopped" ELSE "running"
                 /\ failedWhileUp' = (failedWhileUp \/ up)
                 /\ UNCHANGED <<up, slow, stale, received, unlisted, fresh, seen, told, held, holdLeft, byHand, baseline, resaved>>

\* The bot calls check_events itself, in a chat, and reports what comes back.
ByHand == /\ up /\ (holdLeft = 0 \/ byHand > 0)
          /\ told' = told \cup Listed
          /\ Answered
          /\ byHand' = IF holdLeft > 0 THEN byHand - 1 ELSE byHand
          /\ UNCHANGED <<up, slow, failures, trigger, received, seen, baseline, failedWhileUp, resaved>>

\* Long enough without a check for the hub to count the routine as stopped.
TimePasses == /\ trigger = "stopped" /\ ~stale /\ stale' = TRUE
              /\ UNCHANGED <<up, slow, failures, trigger, received, unlisted, fresh, seen, told, held, holdLeft, byHand, baseline, failedWhileUp, resaved>>

\* The bot calls watch_event, sign_in or list_watches and gets routineStalled: it reports the missed
\* events and re-saves the trigger. Missed is what no check has listed, not what came since the last
\* check: a held check lists nothing new.
Tell == /\ up /\ stale
        /\ told' = CASE Fault = "drop-missed" -> told
                      [] Fault = "since-last-check" -> told \cup fresh
                      [] OTHER -> told \cup unlisted
        /\ holdLeft' = IF Fault = "no-hold" THEN 0 ELSE HoldChecks
        /\ held' = {}
        /\ byHand' = 1
        /\ trigger' = "running" /\ failures' = 0 /\ baseline' = TRUE /\ resaved' = TRUE
        /\ UNCHANGED <<up, slow, stale, received, unlisted, fresh, seen, failedWhileUp>>

\* An hour after a notice, the hold ends. Two checks come in that time unless the trigger stopped.
HoldEnds == /\ holdLeft > 0 /\ trigger = "stopped"
            /\ holdLeft' = 0 /\ held' = {}
            /\ UNCHANGED <<up, slow, failures, trigger, stale, received, unlisted, fresh, seen, told, byHand, baseline, failedWhileUp, resaved>>

Outage == /\ up' = ~up
          /\ UNCHANGED <<slow, failures, trigger, stale, received, unlisted, fresh, seen, told, held, holdLeft, byHand, baseline, failedWhileUp, resaved>>
SlowPublisher == /\ slow' = ~slow
                 /\ UNCHANGED <<up, failures, trigger, stale, received, unlisted, fresh, seen, told, held, holdLeft, byHand, baseline, failedWhileUp, resaved>>

Next == Arrive \/ Check \/ ByHand \/ TimePasses \/ Tell \/ HoldEnds \/ Outage \/ SlowPublisher

\* A publisher never makes a check fail while the hub is up.
NoFailureWhileUp == ~failedWhileUp
\* Whatever the trigger counts as seen, the user was told about.
NoSilentLoss == seen \subseteq told
\* Witness: a stopped trigger can be re-saved and report again.
NeverRecovers == ~(resaved /\ trigger = "running" /\ ~baseline)
=============================================================================
