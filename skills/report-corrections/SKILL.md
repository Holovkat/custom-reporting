---
name: report-corrections
description: Correct an issued client report without changing any earlier PDF and offer revisions only where a later approved comparison is affected.
---

Ask for the corrected export or mapping, the exact client and month. Use `previousInput` to retrieve verified prior evidence, original version and pinned design. Replace only the requested evidence with the original bytes of the correction. Prepare a separate draft, then an issue preview. Use the archive skill's fresh PDF/package decision; until its verified save no later comparison is flagged. Never replace an issued PDF.

Once a correction is issued, call `impacts`. It reads only the registered client's affected approved month, compares the exact previous and revised source versions, and returns each affected figure and change with source references. Explain the specific impact; do not attribute a causal explanation. Wait for the consultant to decline or explicitly accept one offer ID. Decline leaves the later report intact. Acceptance via `respondToOffer` produces a new, unapproved draft; it does not update or distribute an issue. Approval of any revised later month is a separate decision. Retrieve the original issued versions by their explicit version IDs.

Use `node scripts/run.ts` with JSON `{action:"check",workspace,correctedPeriod}` or `{action:"respond",workspace,correctedPeriod,id,decision:"accept"|"decline"}`. This command uses a read-only private connection. An accepted offer returns a new draft PDF plus a private scratch request and original attachment paths for an explicit issue preview through the archive skill. Do not automatically reuse the earlier approval.
