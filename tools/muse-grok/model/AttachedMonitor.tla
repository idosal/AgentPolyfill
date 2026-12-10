--------------------------- MODULE AttachedMonitor ---------------------------
EXTENDS Naturals
CONSTANT Fault
VARIABLES phase, liveGrant, feedOpen, polled, approved, reminded, readCount, badPoll, badRead
vars == <<phase, liveGrant, feedOpen, polled, approved, reminded, readCount, badPoll, badRead>>
Init == /\ phase = "prepared" /\ liveGrant = TRUE /\ feedOpen = FALSE /\ polled = FALSE /\ approved = FALSE
        /\ reminded = FALSE /\ readCount = 0 /\ badPoll = FALSE /\ badRead = FALSE
Attach == /\ phase = "prepared" /\ liveGrant /\ phase' = "listening" /\ feedOpen' = TRUE
          /\ UNCHANGED <<liveGrant, polled, approved, reminded, readCount, badPoll, badRead>>
Confirm == /\ phase = "listening" /\ liveGrant /\ phase' = "confirmed" /\ approved' = TRUE
           /\ UNCHANGED <<liveGrant, feedOpen, polled, reminded, readCount, badPoll, badRead>>
Poll == /\ (phase = "confirmed" \/ (Fault = "early-poll" /\ phase = "listening"))
        /\ feedOpen /\ liveGrant /\ polled' = TRUE /\ phase' = "polling" /\ badPoll' = ~approved
        /\ UNCHANGED <<liveGrant, feedOpen, approved, reminded, readCount, badRead>>
Arrive == /\ phase = "polling" /\ liveGrant /\ phase' = "unread"
          /\ feedOpen' = (Fault # "close-on-send")
          /\ UNCHANGED <<liveGrant, polled, approved, reminded, readCount, badPoll, badRead>>
Remind == /\ phase = "unread" /\ liveGrant /\ ~reminded /\ reminded' = TRUE
          /\ UNCHANGED <<phase, liveGrant, feedOpen, polled, approved, readCount, badPoll, badRead>>
Read == /\ phase = "unread" /\ (liveGrant \/ Fault = "ignore-revocation") /\ phase' = "done"
        /\ feedOpen' = FALSE /\ readCount' = readCount + 1 /\ badRead' = ~liveGrant
        /\ UNCHANGED <<liveGrant, polled, approved, reminded, badPoll>>
Revoke == /\ liveGrant /\ liveGrant' = FALSE
          /\ UNCHANGED <<phase, feedOpen, polled, approved, reminded, readCount, badPoll, badRead>>
Stop == /\ phase # "done" /\ phase' = "done" /\ feedOpen' = FALSE
        /\ UNCHANGED <<liveGrant, polled, approved, reminded, readCount, badPoll, badRead>>
Next == Attach \/ Confirm \/ Poll \/ Arrive \/ Remind \/ Read \/ Revoke \/ Stop
ApprovedPolling == ~badPoll
UnreadFeedHeld == phase # "unread" \/ feedOpen
ScopedSingleRead == ~badRead /\ readCount <= 1
=============================================================================
