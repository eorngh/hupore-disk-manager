# Release source verification (beta preparation)

## Scope and provenance

Source staging is based on the PIN3 candidate manifest SHA-256
`E09E2416FCFB39BC74757E613413392CAEA7D8A042099770154B032E5E243E95`.
See SOURCE-MANIFEST.json for relative file hashes and origin. The private original candidate, its Git history, internal QA artifacts, local scope configuration and user data are not included or changed.

Staged software is identical to the pinned candidate except two source/test files:
- Scope policy: generalized one previously project-specific blocked name to a broader category without reducing protection.
- Tests: replaced specific names with invented fixtures, added a broader-name protection assertion, and made only the two optional upstream-executable tests skip when that separately distributed file is absent. With the binary present, verification and both tests still run.

This source distribution intentionally omits the upstream executable; original upstream license texts and README are retained. Source staging is under MIT for the Hupore-authored material, with Agentdisk's licenses separately preserved.

## Results on this staging tree

Windows x64; existing Node.js v24.19.0. No downloads or installations.

| Check | Result |
| --- | --- |
| 17 allowlisted upstream/own files copied from exact pin before generalization | 17/17 hash checks passed |
| JS syntax (includes UI, launcher, server, engine, MCP, scope policy, automation and synthetic tests) | 9/9 |
| Staging automation-tests.cjs | 21 PASS / 2 SKIPPED / 0 FAIL, 23 total |
| Two optional real-engine cases | SKIPPED: vendor executable not bundled; when present they must run |
| Launcher scope validation | PASS, no scan or persisted local scope |
| Actual localhost Node server source-only smoke checks | 5/5, static UI resources + status missing-engine mode + automation read-only status; no persistent server or token output |
| Fixtures after test | 0 test fixture folders; no app local-scopes.json |
| Staging privacy and manifest validation | See source manifest and public staging report from final inspection |

The first source-only regression attempt tried to filter the two vendor-dependent cases; filtering did not exclude them and they failed because the executable was deliberately absent (21 passed). The staged test harness now explicitly skips only those cases on binary absence, and rerun finished 21 PASS, 2 SKIPPED, 0 FAIL. The other case checks are unchanged except anonymized fixture and broader-name protection assertion.

The original PIN3 portable candidate had its own independent test evidence, not interchangeable with this modified source staging. No actual user project was deleted or accessed during these source checks; the isolated cleanup test used its own synthetic fixture. Actual UI browser rendering, separate distributable executable integration on this exact source tree, second-PC compatibility, physical phone operation and production task hooks remain unverified. Public beta does not implement real-project automatic cleanup.
