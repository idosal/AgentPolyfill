---- MODULE AntigravityTicket ----
EXTENDS Naturals
CONSTANT Fault
\* A single nonce and two digests of the call, server entry and save settings.
Digests == 1..2
VARIABLES issuedFor, onDisk, expired, calls, receipt
vars == <<issuedFor, onDisk, expired, calls, receipt>>
Init == /\ issuedFor = 0 /\ onDisk = FALSE /\ expired = FALSE /\ calls = 0 /\ receipt = <<TRUE, TRUE, TRUE>>
\* The ticket exists when the hook returns force_ask, before the native card is answered.
Issue(k) == /\ issuedFor = 0 /\ issuedFor' = k /\ onDisk' = TRUE
            /\ UNCHANGED <<expired, calls, receipt>>
Expire == /\ onDisk /\ ~expired /\ expired' = TRUE /\ UNCHANGED <<issuedFor, onDisk, calls, receipt>>
\* Stop or PreInvocation, including cleanup after the host withholds a declined call.
Decline == /\ onDisk /\ UNCHANGED vars
Revoke == /\ onDisk /\ onDisk' = FALSE /\ UNCHANGED <<issuedFor, expired, calls, receipt>>
\* hasNonce distinguishes presenting this ticket from a missing or unrelated nonce.
\* The atomic rename claims a presented ticket even when its digest or age will be refused.
Attempt(k, hasNonce) ==
    /\ calls < 2
    /\ LET claimed == hasNonce /\ onDisk
           allowed == (claimed \/ Fault = "skip-ticket")
                      /\ (~expired \/ Fault = "ignore-expiry")
                      /\ (k = issuedFor \/ Fault = "ignore-binding")
       IN /\ onDisk' = (onDisk /\ (~claimed \/ Fault = "keep-ticket"))
          /\ calls' = IF allowed THEN calls + 1 ELSE calls
          /\ receipt' = IF allowed THEN <<claimed, k = issuedFor, ~expired>> ELSE receipt
    /\ UNCHANGED <<issuedFor, expired>>
Next == (\E k \in Digests: Issue(k) \/ (\E hasNonce \in BOOLEAN: Attempt(k, hasNonce))) \/ Expire \/ Decline \/ Revoke
Spec == Init /\ [][Next]_vars
OnlyWithTicket == receipt[1]
OnlyMatchingCall == receipt[2]
OnlyFreshTicket == receipt[3]
SingleUse == calls <= 1
NeverCalled == calls = 0
====
