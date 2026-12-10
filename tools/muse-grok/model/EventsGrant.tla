------------------------------ MODULE EventsGrant ------------------------------
EXTENDS Naturals
CONSTANT CheckAuthorization
VARIABLES generation, account, allowed, watching, queued, route, leaked, sent
vars == <<generation, account, allowed, watching, queued, route, leaked, sent>>
Init == /\ generation = 0 /\ account = 0 /\ allowed = 0 /\ watching = 0
        /\ queued = 0 /\ route = 1 /\ leaked = FALSE /\ sent = FALSE
Connect == /\ account = 0 /\ generation < 2
           /\ generation' = generation + 1 /\ account' = generation'
           /\ UNCHANGED <<allowed, watching, queued, route, leaked, sent>>
Forget == /\ account # 0 /\ account' = 0 /\ allowed' = 0
          /\ UNCHANGED <<generation, watching, queued, route, leaked, sent>>
Allow == /\ account # 0 /\ route = 1 /\ allowed' = account
         /\ UNCHANGED <<generation, account, watching, queued, route, leaked, sent>>
Disable == /\ allowed # 0 /\ allowed' = 0
           /\ UNCHANGED <<generation, account, watching, queued, route, leaked, sent>>
Watch == /\ account # 0 /\ allowed = account /\ route = 1 /\ watching' = account
         /\ UNCHANGED <<generation, account, allowed, queued, route, leaked, sent>>
Collect == /\ watching # 0 /\ watching = account /\ allowed = account /\ route = 1
           /\ queued = 0 /\ queued' = watching
           /\ UNCHANGED <<generation, account, allowed, watching, route, leaked, sent>>
Reroute == /\ route' = 3 - route
           /\ UNCHANGED <<generation, account, allowed, watching, queued, leaked, sent>>
Authorized == queued # 0 /\ queued = account /\ allowed = account /\ route = 1
Deliver == /\ queued # 0 /\ (~CheckAuthorization \/ Authorized)
           /\ leaked' = (leaked \/ ~Authorized) /\ sent' = TRUE /\ queued' = 0
           /\ UNCHANGED <<generation, account, allowed, watching, route>>
Next == Connect \/ Forget \/ Allow \/ Disable \/ Watch \/ Collect \/ Reroute \/ Deliver
Spec == Init /\ [][Next]_vars
NoUnauthorizedDelivery == ~leaked
NeverDelivers == ~sent
=============================================================================
