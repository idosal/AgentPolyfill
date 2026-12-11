--------------------------- MODULE MobileGateway ---------------------------
EXTENDS Naturals

CONSTANT AllowReplay
VARIABLES calls, saved, clock, claimUntil, uses, active, pending, approved, delivered
vars == <<calls, saved, clock, claimUntil, uses, active, pending, approved, delivered>>

Init ==
    /\ calls = 0 /\ saved = FALSE /\ clock = 0
    /\ claimUntil = 0 /\ uses = 0 /\ active = FALSE
    /\ pending = FALSE /\ approved = FALSE /\ delivered = FALSE

Capture ==
    /\ calls = 0
    /\ calls' = calls + 1 /\ saved' = TRUE
    /\ UNCHANGED <<clock, claimUntil, uses, active, pending, approved, delivered>>

Issue ==
    /\ saved /\ clock < 2
    /\ claimUntil' = clock + 1 /\ uses' = 0
    /\ UNCHANGED <<calls, saved, clock, active, pending, approved, delivered>>

Claim ==
    /\ clock < claimUntil /\ uses < 2
    /\ (AllowReplay \/ uses = 0)
    /\ uses' = uses + 1 /\ active' = TRUE /\ pending' = FALSE
    /\ UNCHANGED <<calls, saved, clock, claimUntil, approved, delivered>>

Offer ==
    /\ active /\ pending = FALSE /\ approved = FALSE
    /\ pending' = TRUE
    /\ UNCHANGED <<calls, saved, clock, claimUntil, uses, active, approved, delivered>>

Deny ==
    /\ pending /\ pending' = FALSE
    /\ UNCHANGED <<calls, saved, clock, claimUntil, uses, active, approved, delivered>>

Approve ==
    /\ pending /\ active
    /\ pending' = FALSE /\ approved' = TRUE
    /\ UNCHANGED <<calls, saved, clock, claimUntil, uses, active, delivered>>

Read ==
    /\ approved /\ delivered' = TRUE
    /\ UNCHANGED <<calls, saved, clock, claimUntil, uses, active, pending, approved>>

Tick ==
    /\ clock < 2 /\ clock' = clock + 1
    /\ UNCHANGED <<calls, saved, claimUntil, uses, active, pending, approved, delivered>>

Restart ==
    /\ claimUntil' = 0 /\ uses' = 0 /\ active' = FALSE /\ pending' = FALSE
    /\ UNCHANGED <<calls, saved, clock, approved, delivered>>

Next == Capture \/ Issue \/ Claim \/ Offer \/ Deny \/ Approve \/ Read \/ Tick \/ Restart
Spec == Init /\ [][Next]_vars

SingleInvocation == calls <= 1 /\ (saved <=> calls = 1)
OneClaimPerIssue == uses <= 1
ApprovedDelivery == delivered => approved
PendingReviewIsLive == pending => active
NeverDelivered == ~delivered
=============================================================================
