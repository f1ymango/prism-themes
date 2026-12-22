# Windows wallpaper reliability review

Reviewed implementation 10 at e68900a. Upstream 7b5ea9b changed the Claude
integration but had no changes under platforms/chatgpt-windows. Claude's
keyframe and motion codec addresses the constraints of its theme API. It
would still need a way to put a layer behind the Windows conversation.

## Evidence

The local installation recorded 26.1215.2850.0. Windows had registered
26.1215.4371.0. Prism reported unsupported, a paused supervisor, and zero
prepared windows. The standalone build probe passed all seven checks twice
on the new package. Instrumenting the second run yielded these counts.

| Observation | Count | Conclusion |
| --- | ---: | --- |
| Marked background surfaces | 1 | The test image loaded in the isolated view |
| Visible reviewed main and backing elements | 0 | Conversation coverage unknown |
| Visible reviewed title and footer decorations | 0 | Boundary coverage unknown |

The separate synthetic surface suite passed all 14 checks, including teardown.
It reproduces known structures. It cannot detect a new structure absent from
the fixture. Neither run evaluated a signed-in conversation or video playback.

## Recommended design, in delivery order

1. **Separate compatibility from visual coverage.** In
   [check-build.mjs](../scripts/native/check-build.mjs), both visual arrays
   pass `every()` when empty. Store observed counts per role and explicit
   pass, fail or unobserved results. Keep the independent requirement for a
   working test image and restoration. Require the known-layout fixture as
   separate evidence. Version the proof schema and validate cache entries
   on read as well as write. Never describe a fixture result as live coverage.
2. **Keep normal activation and separate package updates from installation.**
   [worker.ps1](../scripts/native/worker.ps1) treats a changed package as
   unsupported. [PrismHelper.cs](../native/PrismHelper.cs) then exits.
   Add an opt-in supervisor path for registered version changes only. Wait
   for package registration to settle, serialize against repair/removal,
   and run the existing isolated preflight once per new fingerprint. Recheck
   identity, paths, hashes, enabled state and callback ownership before
   committing the new manifest atomically. Start the worker and verify its
   fresh heartbeat. Avoid calling the full installer from its own supervisor.
   Preserve prior state on failure, keep unsupported builds inactive and
   expose a specific reason. Never auto-accept same-version hash drift,
   identity changes, failed isolation or incomplete compatibility proofs.
   A probe can briefly open a test window. Make this clear before opt-in.
3. **Recover late launches.** In [host.mjs](../scripts/native/host.mjs)
   discovery stops after eight failed attempts for a process record. Follow
   the fast retries with capped backoff for transient readiness failures,
   repeating process and listener verification each time. Stop on identity
   mismatch, process exit or removal. If the normal app was already running
   without preparation, report that one quit and reopen is needed. Do not
   close it or start a second signed-in instance.
4. **Check the actual view.** The renewal path currently checks installation
   and theme state. Add a debounced, local check on navigation, visibility
   changes and shell replacement. Measure owned layer bounds, decoded media,
   visible backing styles and decorative pseudo-elements. Keep counters and
   role names only. Avoid capturing conversation text or screenshots. Report
   unknown layouts separately and preserve controls, dialogs, code, and
   editor masks. Keep reviewed role selectors shared by runtime and probes.

## Release gate

Exercise a changed package while running and at login, an app launch during
preflight, a second update mid-check, concurrent removal, same-version hash
drift, failed restoration, a listener delayed past eight attempts, and an
unrecognized shell. Verify no repeated probe loop, no cross-process attachment,
unchanged saved themes and a working off switch. Check a normal signed-in
launch in light and dark modes with both image and video, including resume
after hiding the window. See [visual regressions](../native/visual-regressions.md).
