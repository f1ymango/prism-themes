# App update compatibility

## Implementation 11

Run `Install.ps1 -Repair -AutoUpdate` to opt in. This checks new versions
of the Windows app locally. It never downloads Prism or changes app binaries.
Normal repairs retain the preference. To opt out, run
`& .\scripts\native\install.ps1 -Upgrade -AutoUpdate:$false` in Windows PowerShell.

When Windows registers a newer release, the worker exits its old package
session. The supervisor starts a fresh worker, which also handles version
changes at login. A temporary isolated test window can appear. The worker
checks registration, package identity, executable and archive hashes,
callback ownership and probe results before replacing the installation
manifest. The same maintenance lock serializes setup, removal and automatic
checks. An interrupted or unsuccessful attempt requires manual repair for
that release. Same-version hash changes and downgrades pause for review.
An already running unprepared app still needs one full quit and reopen.

Contract 5 checks the page and workspace backing layers, including generated backgrounds. It requires a working image, setting change, restoration, unchanged
app files, listener shutdown and a separate synthetic conversation test.
The real isolated view records main, backing, title and footer independently.
Absent roles are unobserved. Failed observed roles block approval. Every
fixture role must be present and pass. Cached proofs are validated on read.
Run `scripts/native/test-update.ps1` for an isolated upgrade rehearsal.

Status includes `autoUpdate`, `retryingProcesses` and per-window `visualHealth`.
An unobserved role is not evidence of a defect or of transparency. The host
retries delayed listener discovery with a maximum interval of one minute.
Renewals restore owned styles and markers and rebind after root replacement.
Unknown elements are left alone. See [visual checks](../native/visual-regressions.md).

## Earlier implementations

An app update pauses Prism until `/prism repair` approves the newly installed package. Repair discovers the registered official x64 app, hashes its executable and archive, and accepts either the shipped verified baseline or an exact locally approved fingerprint.

For an unfamiliar fingerprint, repair launches an owned isolated app profile and checks package metadata, the reviewed profile-isolation mechanism, actual process identity, loopback listener ownership, renderer readiness, wallpaper visibility, settings changes, restoration, unchanged installed files, and listener shutdown. The active helper is stopped only after this preflight passes. A failed check does not replace its manifest or preferences.

Passing proofs are stored in `state/builds.json`, capped at sixteen entries and tied to the current renderer contract. Package version, executable path, and both hashes must match. The worker still verifies the installation at startup and pauses on a package change. Each app version receives its own short executable junction directly under the installation root, avoiding a stale link to the old package. Ordinary startup checks that the alias plus debugging flag fits within the original executable-token length.

Implementation version 4 fixes a version-3 regression: the extra `links` directory made the alias exceed the ordinary startup buffer. Existing prepared app views had concealed that problem during the version-3 upgrade check. Native activation logs exposed it on subsequent normal launches. The shortened alias preserves version separation without the extra directory; old junctions are retained. Already-running unprepared app processes still need one full quit and reopen after this fix.

The current installed package passed the forced isolated probe. Unit tests reject changed package versions, changed hashes, outdated approval contracts, and incomplete proofs. A newer app release is not available in this environment: actual cross-release acceptance remains unverified. The check deliberately fails when the isolation mechanism or supported app layout changes; future structural changes may require a Prism code update.

Local probe artifacts are recorded in `docs/evidence/update-compatibility.json`. Use `install.ps1 -Upgrade -CheckBuild` for an explicit fresh probe even for a previously approved build. Normal `/prism repair` reuses an exact approval.
