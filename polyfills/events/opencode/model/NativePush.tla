---- MODULE NativePush ----
EXTENDS Naturals
\* A single watch request. Eligible means that the host can represent
\* the request and listed this exact push type. "live" binds the owner,
\* effective server and current session to the request across approval.
CONSTANT CheckCurrent, StopOnUnknown
VARIABLES phase, live, eligible, native, plugin, unsafe
vars == <<phase, live, eligible, native, plugin, unsafe>>
Init == /\ phase = "catalog" /\ live = TRUE /\ eligible \in BOOLEAN
        /\ native = FALSE /\ plugin = FALSE /\ unsafe = FALSE
List == /\ phase = "catalog"
        /\ phase' = IF eligible THEN "native" ELSE "plugin"
        /\ UNCHANGED <<live, eligible, native, plugin, unsafe>>
Refuse == /\ phase \in {"catalog", "native", "plugin"} /\ phase' = "done"
          /\ UNCHANGED <<live, eligible, native, plugin, unsafe>>
Revoke == /\ live /\ live' = FALSE
          /\ UNCHANGED <<phase, eligible, native, plugin, unsafe>>
Dispatch == /\ phase \in {"native", "plugin"} /\ (live \/ ~CheckCurrent)
            /\ native' = (native \/ phase = "native")
            /\ plugin' = (plugin \/ phase = "plugin")
            /\ unsafe' = (unsafe \/ ~live)
            /\ phase' = IF phase = "native" THEN "await" ELSE "done"
            /\ UNCHANGED <<live, eligible>>
Reply == /\ phase = "await" /\ phase' = "done"
         /\ UNCHANGED <<live, eligible, native, plugin, unsafe>>
Lost == /\ phase = "await"
        /\ phase' = IF StopOnUnknown THEN "done" ELSE "plugin"
        /\ UNCHANGED <<live, eligible, native, plugin, unsafe>>
Next == List \/ Refuse \/ Revoke \/ Dispatch \/ Reply \/ Lost
Spec == Init /\ [][Next]_vars
Current == ~unsafe
OneRoute == ~(native /\ plugin) /\ (native => eligible) /\ (plugin => ~eligible)
NoNative == ~(phase = "done" /\ native)
NoFallback == ~(phase = "done" /\ plugin)
====
