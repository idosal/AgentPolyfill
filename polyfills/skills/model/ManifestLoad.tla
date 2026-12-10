---- MODULE ManifestLoad ----
EXTENDS Naturals
CONSTANT RecheckOnRetry
\* Two manifest digests and two corresponding file contents. The server can update
\* metadata and bytes independently while the host holds the user's approved digest.
Versions == {1, 2}
VARIABLES manifest, bytes, approved, entry, phase, held
vars == <<manifest, bytes, approved, entry, phase, held>>
Init == /\ manifest = 1 /\ bytes = 1 /\ approved = 0 /\ entry = 0 /\ phase = "idle" /\ held = 0
ChangeManifest(v) == /\ manifest' = v /\ UNCHANGED <<bytes, approved, entry, phase, held>>
ChangeBytes(v) == /\ bytes' = v /\ UNCHANGED <<manifest, approved, entry, phase, held>>
Approve == /\ phase = "idle" /\ approved' = manifest /\ entry' = manifest
           /\ phase' = "read" /\ UNCHANGED <<manifest, bytes, held>>
Read == /\ phase \in {"read", "retry"}
        /\ IF bytes = entry THEN /\ held' = bytes /\ phase' = "done"
           ELSE /\ held' = held /\ phase' = IF phase = "read" THEN "refresh" ELSE "done"
        /\ UNCHANGED <<manifest, bytes, approved, entry>>
Refresh == /\ phase = "refresh" /\ entry' = manifest
           /\ phase' = IF RecheckOnRetry /\ manifest # approved THEN "done" ELSE "retry"
           /\ UNCHANGED <<manifest, bytes, approved, held>>
Next == (\E v \in Versions: ChangeManifest(v) \/ ChangeBytes(v)) \/ Approve \/ Read \/ Refresh
Spec == Init /\ [][Next]_vars
HeldAsApproved == held = 0 \/ held = approved
NothingHeld == held = 0
====
