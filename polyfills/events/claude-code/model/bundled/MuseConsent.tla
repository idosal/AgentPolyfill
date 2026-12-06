---- MODULE MuseConsent ----
CONSTANT Fault
VARIABLES choice, authorized, attended, loaded, noticeShown, question
Init == /\ choice = "unset" /\ authorized = FALSE /\ attended \in BOOLEAN /\ loaded = FALSE /\ noticeShown = FALSE /\ question = FALSE

\* One asked owner. Other includes a command naming another owner.
Prompt(input) ==
    LET on == attended /\ input = "on"
        off == attended /\ input \in {"off", "decline"}
        notice == attended /\ choice = "unset" /\ ~on /\ ~off
    IN /\ authorized' = IF on \/ off THEN on ELSE authorized
       /\ choice' = CASE on \/ (notice /\ Fault = "notice-grants") -> "on"
                      [] off \/ notice -> "off"
                      [] OTHER -> choice
       /\ noticeShown' = notice
       /\ question' = (notice /\ Fault = "open-dialog")
       /\ loaded' = (loaded /\ choice' = "on")
       /\ UNCHANGED attended

OpenSession(interactive) ==
    /\ attended' = interactive
    /\ loaded' = (choice = "on" /\ (interactive \/ Fault = "unattended"))
    /\ noticeShown' = FALSE /\ question' = FALSE
    /\ UNCHANGED <<choice, authorized>>

Next == (\E input \in {"on", "off", "decline", "other"} : Prompt(input))
        \/ (\E interactive \in BOOLEAN : OpenSession(interactive))
TypedConsentOnly == (choice = "on") = authorized
NoQuestion == ~question
ConsentRequired == ~loaded \/ (authorized /\ attended)
NeverLeftOff == ~(noticeShown /\ attended /\ choice = "off" /\ ~authorized /\ ~loaded /\ ~question)
NeverEnabledOnReopen == ~(loaded /\ authorized /\ attended)
NeverWithheldUnattended == ~(~attended /\ authorized /\ ~loaded)
====
