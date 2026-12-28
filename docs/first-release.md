# First-release workflow

**Give the consultant the [README quick install](../README.md#start-here--email-reporting-in-your-own-dot).** It contains their short instruction, email setup and test steps; the linked [Monthly review skill](../skills/monthly-review/SKILL.md) contains the agent-only onboarding procedure.

The entry skill, [Monthly review](../skills/monthly-review/SKILL.md), does the rest: establish the practice and client, collect the real attachments, show a linked PDF, request the exact-version approval, archive privately and retrieve unchanged. It asks only for missing information. No terminal command, token, copied instructions, or connected personal computer is part of the consultant workflow. The link names the intended distribution; it does **not** imply that unpublished local changes are available there.

## Worker prerequisites and actions

Use Node 22.18+, verified plugin files and `npm ci --ignore-scripts` from the locked release. A delegated cloud worker and one verified private storage backend are required. For a consultant without GitHub use the persistent private cloud [BundleStore contract](cloud-bundle.md), `--bundle-dir` in all four CLIs, no credentials. The email channel carries original attachments and the approved PDF; ZIP backup is delivered through private Dot chat/Library. For the GitHub path authenticated connector Contents access is required; read-only recovery accepts read permission. Use the [connected-host snapshot/plan/readback contract](connected-host.md). The Node subprocess works entirely from pinned snapshot JSON and does not require shell authentication. CI/server deployments can retain the original scoped-credential GraphQL mode. No real connector save is confirmed until its exact-head atomic write capability and real after-snapshot readback pass. Public or uninitialised practice destinations are rejected. Protect local attachment handles and private work files. Do not put a credential in chat or logs. An unavailable cloud capability is a blocker, not authorisation to use a personal computer.

| Need | Trusted entry point | Evidence |
|---|---|---|
| Create or select practice | `skills/practice-setup/scripts/setup.ts` | Verified private identity, client root, revision |
| Edit design once, or save an override | `skills/report-templates/scripts/run.ts` | Actual linked monthly PDF design sample (or service HTML), preview digest, scope and decision |
| Draft from actual bytes | `skills/report-archive/scripts/run.ts draft` | Source hashes, row/cell mappings, reconciliation, PDF |
| Prepare issue copy | Same entry, `issue-preview` | Exact reviewable PDF and package SHA-256 |
| Save authorised version | Same entry, `archive` | Expected-head atomic BundleStore commit and readback, or connector plan digest/atomic write/readback |
| Retrieve by private store, client and month | Same entry, `retrieve` | Stored PDF, revision, hash, profit trace; optional deterministic ZIP and entry count |
| Recover prior inputs for a one-file correction | `skills/report-corrections/scripts/run.ts` action `previous-input` | Verified original companion bytes and prior version |
| Decide about an affected later month | `skills/report-corrections/scripts/run.ts` | Before/after trace, explicit offer, unchanged prior issues |

The runtime uses one practice per private store. A read access grant is a trust boundary for the whole practice, not one client folder. The public code distribution has no client files. All figures are exact minor units or explicitly rounded percentages carrying the original numerator/denominator. Currency is taken from the export and selected scope; no conversion. A negative expense requires a confirmed sign convention. No claim is made that an exporter or non-Latin font not tested is supported. Unknown mappings, unsupported glyphs and ambiguous data stop rather than corrupt the report.

## Gate and owner UAT

Run `npm ci --ignore-scripts` followed by `npm run verify:release` (type check, affected suites and one integrated synthetic scenario). Run `node test/recover-synthetic.ts SNAPSHOT sample/practice "North Co" 2026-11 NEW_PDF` in an isolated fresh verifier to test stored-byte lookup without regeneration. For the actual service use the archive skill’s read-only retrieve command instead. Run the governed checks on one immutable source revision, then inspect the rendered PDFs and link destinations. Development fixtures model private GitHub and local BundleStore; a pass there is **not** a real remote write, persistent cloud recovery or email round-trip. Verify a separate fresh task recovers the same PDF and ZIP from the same authorised cloud computer, with zero store writes. Preserve SHA-256, paths and approved scope in private run evidence. A real cloud private-repository readback needs a designated separate private repository and authorisation. Do not use an earlier proof repository as a substitute. Only the owner can complete UAT from a phone (including email if selected): attach original exports, inspect and tap both detail pages, resolve missing evidence, approve the issue copy, retrieve in a fresh task and open the returned bytes.
