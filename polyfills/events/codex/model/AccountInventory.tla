-------------------------- MODULE AccountInventory --------------------------
EXTENDS Naturals
CONSTANT Fault
VARIABLES remote, local, conflict, refresh, ready, visible, notified
vars == <<remote, local, conflict, refresh, ready, visible, notified>>
Init == /\ remote = "pending" /\ local \in BOOLEAN /\ conflict \in BOOLEAN
        /\ refresh \in BOOLEAN /\ ready = FALSE /\ visible = {} /\ notified = FALSE
LocalTools == IF local THEN {"local"} ELSE {}
Start == /\ ~ready /\ ready' = TRUE
         /\ visible' = IF Fault = "cache" THEN {"remote"}
                        ELSE IF conflict THEN {} ELSE LocalTools
         /\ UNCHANGED <<remote, local, conflict, refresh, notified>>
Confirm(r) == /\ ready /\ remote = "pending" /\ remote' = r
              /\ visible' = IF r = "full" /\ Fault # "keep" THEN {}
                              ELSE LocalTools \cup (IF r = "enabled" THEN {"remote"} ELSE {})
              /\ notified' = ((visible' # visible) /\ (refresh \/ Fault = "notify"))
              /\ UNCHANGED <<ready, local, conflict, refresh>>
Next == Start \/ (\E r \in {"enabled", "disabled", "uninstalled", "refused", "full"} : Confirm(r))
ConfirmedOnly == /\ ("remote" \in visible => remote = "enabled")
                 /\ ("local" \in visible => local)
LocalReady == ready /\ local /\ ~conflict /\ remote # "full" => "local" \in visible
FullTakesOver == remote = "full" => visible = {}
SupportedRefresh == notified => refresh
=============================================================================
