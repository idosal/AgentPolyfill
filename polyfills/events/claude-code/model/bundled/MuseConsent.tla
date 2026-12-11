---- MODULE MuseConsent ----
CONSTANT Fault
VARIABLES ask, choice, atStart, authorized, attended, loaded, noticeShown, question
Init == /\ ask \in BOOLEAN /\ choice = "unset" /\ atStart = choice /\ authorized = FALSE
        /\ attended \in BOOLEAN /\ loaded = ~ask /\ noticeShown = FALSE /\ question = FALSE

\* Other includes a command naming another owner. Only an asked owner issues a notice.
Prompt(input) ==
    LET on == attended /\ input = "on"
        off == attended /\ input \in {"off", "decline"}
        notice == ask /\ attended /\ choice = "unset" /\ ~on /\ ~off
    IN /\ authorized' = IF on \/ off THEN on ELSE authorized
       /\ choice' = CASE on \/ (notice /\ Fault = "notice-grants") -> "on"
                      [] off \/ notice -> "off"
                      [] OTHER -> choice
       /\ noticeShown' = notice
       /\ question' = (notice /\ Fault = "open-dialog")
       /\ loaded' = (loaded /\ choice' # "off")
       /\ UNCHANGED <<attended, ask, atStart>>

OpenSession(interactive) ==
    /\ attended' = interactive
    /\ atStart' = choice
    /\ loaded' = IF ask THEN choice = "on" /\ (interactive \/ Fault = "unattended")
                 ELSE choice # "off" \/ Fault = "ignore-automatic-off"
    /\ noticeShown' = FALSE /\ question' = FALSE
    /\ UNCHANGED <<ask, choice, authorized>>

Next == (\E input \in {"on", "off", "decline", "other"} : Prompt(input))
        \/ (\E interactive \in BOOLEAN : OpenSession(interactive))
TypedConsentOnly == (choice = "on") = authorized
NoQuestion == ~question /\ (noticeShown => ask)
ConsentRequired == ~ask \/ ~loaded \/ (authorized /\ attended)
SavedOffExcluded == atStart # "off" \/ ~loaded
NeverLeftOff == ~(noticeShown /\ attended /\ choice = "off" /\ ~authorized /\ ~loaded /\ ~question)
NeverEnabledOnReopen == ~(ask /\ atStart = "on" /\ loaded /\ authorized /\ attended)
NeverWithheldUnattended == ~(ask /\ atStart = "on" /\ ~attended /\ authorized /\ ~loaded)
NeverWithheldAutomatic == ~(~ask /\ atStart = "off" /\ choice = "on" /\ ~loaded)
====
