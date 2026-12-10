------------------------- MODULE CloudRoutineCheck -------------------------
\* The Events Cloud and Grok's "Watch an app" trigger, as observed: after two failed checks in a
\* row the trigger skips one, then checks again; a longer outage can pause it until it is re-saved.
\* It remembers the event ids it has reported, through a skip, a pause and a re-save, and reports
\* the ones it hasn't seen when it checks. The hub answers every check while it is up, whatever a
\* publisher does. With no check for a while, the bot's next call is told to re-save the trigger,
\* and later the user's Mac shows a notification.
EXTENDS Integers
CONSTANT Fault
Events == {"e1", "e2", "e3"}
VARIABLES up, slow, failures, trigger, gap, received, seen, told, repeated,
          baseline, notified, falseAlarm, failedWhileUp, whilePaused, pausedSinceCheck
vars == <<up, slow, failures, trigger, gap, received, seen, told, repeated,
          baseline, notified, falseAlarm, failedWhileUp, whilePaused, pausedSinceCheck>>

Init == /\ up = TRUE /\ slow = FALSE /\ failures = 0 /\ trigger = "running" /\ gap = "none"
        /\ received = {} /\ seen = {} /\ told = {} /\ repeated = FALSE
        /\ baseline = FALSE /\ notified = FALSE /\ falseAlarm = FALSE
        /\ failedWhileUp = FALSE /\ whilePaused = {} /\ pausedSinceCheck = FALSE

\* Telling the user about events, noting any they were already told about.
Tell(es) == /\ told' = told \cup es
            /\ repeated' = (repeated \/ es \cap told # {})

\* A publisher's event reaches the hub: from a poll that ended after its check, or from the user's Mac.
Arrive == \E e \in Events \ received :
            /\ up
            /\ received' = received \cup {e}
            /\ whilePaused' = IF trigger = "paused" THEN whilePaused \cup {e} ELSE whilePaused
            /\ UNCHANGED <<up, slow, failures, trigger, gap, seen, told, repeated, baseline, notified, falseAlarm, failedWhileUp, pausedSinceCheck>>

\* The trigger's check. The hub lists every event of the day; the trigger reports the ones it hasn't seen.
\* (Under the baseline-on-resave control, a re-saved trigger's first check reports nothing.)
Check == /\ trigger = "running"
         /\ IF up /\ (Fault # "wait-for-publisher" \/ ~slow)
            THEN /\ IF baseline THEN UNCHANGED <<told, repeated>> ELSE Tell(received \ seen)
                 /\ seen' = seen \cup received
                 /\ failures' = 0 /\ gap' = "none" /\ notified' = FALSE /\ baseline' = FALSE /\ pausedSinceCheck' = FALSE
                 /\ UNCHANGED <<up, slow, trigger, received, falseAlarm, failedWhileUp, whilePaused>>
            ELSE /\ failures' = failures + 1
                 /\ trigger' = CASE failures + 1 = 2 -> "skipping" [] failures + 1 >= 3 -> "paused" [] OTHER -> "running"
                 /\ failedWhileUp' = (failedWhileUp \/ up)
                 /\ pausedSinceCheck' = (pausedSinceCheck \/ failures + 1 >= 3)
                 /\ UNCHANGED <<up, slow, gap, received, seen, told, repeated, baseline, notified, falseAlarm, whilePaused>>

\* The skipped interval passes and the trigger checks again.
Resume == /\ trigger = "skipping" /\ trigger' = "running"
          /\ UNCHANGED <<up, slow, failures, gap, received, seen, told, repeated, baseline, notified, falseAlarm, failedWhileUp, whilePaused, pausedSinceCheck>>

\* Time without a check, as the hub sees it: past the stall limit during a skip or a pause, past the
\* longer limit only during a pause, since a skip ends before then.
Elapse == /\ \/ gap = "none" /\ trigger \in {"skipping", "paused"} /\ gap' = "stall"
             \/ gap = "stall" /\ trigger = "paused" /\ gap' = "long"
          /\ UNCHANGED <<up, slow, failures, trigger, received, seen, told, repeated, baseline, notified, falseAlarm, failedWhileUp, whilePaused, pausedSinceCheck>>

\* The bot calls watch_event, sign_in or list_watches and gets routineStalled: it re-saves the trigger
\* and says only that it restarted it.
Restart == /\ up /\ gap # "none"
           /\ IF Fault = "report-waiting" THEN Tell(received \ seen) ELSE UNCHANGED <<told, repeated>>
           /\ trigger' = "running" /\ failures' = 0
           /\ baseline' = (Fault = "baseline-on-resave")
           /\ UNCHANGED <<up, slow, gap, received, seen, notified, falseAlarm, failedWhileUp, whilePaused, pausedSinceCheck>>

\* The user's Mac shows a notification, once, after the longer limit.
Notify == /\ up /\ ~notified
          /\ (gap = "long" \/ (Fault = "notify-early" /\ gap = "stall"))
          /\ notified' = TRUE
          /\ falseAlarm' = (falseAlarm \/ ~pausedSinceCheck)
          /\ UNCHANGED <<up, slow, failures, trigger, gap, received, seen, told, repeated, baseline, failedWhileUp, whilePaused, pausedSinceCheck>>

Outage == /\ up' = ~up
          /\ UNCHANGED <<slow, failures, trigger, gap, received, seen, told, repeated, baseline, notified, falseAlarm, failedWhileUp, whilePaused, pausedSinceCheck>>
SlowPublisher == /\ slow' = ~slow
                 /\ UNCHANGED <<up, failures, trigger, gap, received, seen, told, repeated, baseline, notified, falseAlarm, failedWhileUp, whilePaused, pausedSinceCheck>>

Next == Arrive \/ Check \/ Resume \/ Elapse \/ Restart \/ Notify \/ Outage \/ SlowPublisher

\* A publisher never makes a check fail while the hub is up.
NoFailureWhileUp == ~failedWhileUp
\* No event is reported twice.
NoRepeat == ~repeated
\* Whatever the trigger counts as seen, the user was told about.
NoSilentLoss == seen \subseteq told
\* The Mac says something only after a pause since the last good check, never for a skip alone.
NoFalseAlarm == ~falseAlarm
\* Witness: an event that arrived while the trigger was paused is reported after a restart.
NeverReportsPaused == whilePaused \cap told = {}
=============================================================================
