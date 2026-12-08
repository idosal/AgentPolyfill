--------------------------- MODULE PublisherLogin ---------------------------
EXTENDS Naturals
CONSTANT Fault
Owners == {1, 2}
Resources == {"a", "b"}
Profiles == {"p", "q"}
Bindings == Profiles \X Owners \X Resources
VARIABLES challenged, form, grants, opened, destination, sender, permitted
vars == <<challenged, form, grants, opened, destination, sender, permitted>>
Init == /\ challenged = {} /\ form = {} /\ grants = {}
        /\ opened = {} /\ destination = {} /\ sender = {} /\ permitted = TRUE
Challenge(k) == /\ challenged' = {k}
                /\ UNCHANGED <<form, grants, opened, destination, sender, permitted>>
Prompt == /\ challenged # {} /\ form' = challenged
          /\ UNCHANGED <<challenged, grants, opened, destination, sender, permitted>>
Approve(attended, writable) == /\ form # {} /\ ((attended /\ writable) \/ Fault = "gate")
                     /\ grants' = form /\ opened' = form /\ form' = {}
                     /\ permitted' = (attended /\ writable)
                     /\ UNCHANGED <<challenged, destination, sender>>
Cancel == /\ form # {} /\ form' = {}
          /\ grants' = IF Fault = "cancel" THEN form ELSE grants
          /\ UNCHANGED <<challenged, opened, destination, sender, permitted>>
Forget == /\ grants' = {} /\ UNCHANGED <<challenged, form, opened, destination, sender, permitted>>
Send(k) == /\ grants # {} /\ ({k} = grants \/ Fault = "binding")
           /\ destination' = {k} /\ sender' = grants
           /\ UNCHANGED <<challenged, form, grants, opened, permitted>>
Next == (\E k \in Bindings : Challenge(k) \/ Send(k)) \/ Prompt \/ Cancel \/ Forget
        \/ (\E attended, writable \in BOOLEAN : Approve(attended, writable))
BrowserNeedsApprovalAndKeychain == permitted
GrantedWithConsent == grants \subseteq opened
ScopedSend == destination = sender
NoDelivery == destination = {}
=============================================================================
