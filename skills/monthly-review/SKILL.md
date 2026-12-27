---
name: monthly-review
description: Lead a consultant through a monthly client report in Dot, from original P&L and balance sheet to a linked draft, exact-version approval and private recovery.
---

# Monthly review

**One instruction for a consultant:** “Use Custom Reporting from https://github.com/Holovkat/custom-reporting to set up my practice and walk me through my first monthly report.”

Dot coordinates; a named cloud worker executes. Use the trusted distribution's available cloud skill, dependency lock and one revision. Do not request access to a personal computer or ask a consultant to run commands, paste JSON, generate a token or choose every workflow step. If installation or delegated/cloud write access isn't available, state precisely what failed and what the administrator needs to connect. Never claim the plugin is installed because its repository can be read. For each private store action follow the [connected-host storage contract](../../docs/connected-host.md): authenticated connector, pinned snapshot, deterministic plan where a write is allowed, exact-head atomic update and verified readback. A cloud Node process never needs a connector token. Stop if the host cannot prove the write lease.

1. **Select.** Follow `practice-setup`. Ask only for the missing practice, industry, existing private repository and exact client. One trusted team can see all clients in that repository. Confirm the month, currency and two original attachments. Keep the selected client local to this task.
2. **Learn.** If a consultant wants a different emphasis, follow `report-templates`: show the actual preview, use an optional PDF reference and PNG branding, and separately offer client, industry or practice reuse. Never promote a client's original files or metrics to shared rules.
3. **Draft.** Use the installed Node 22.18+ environment and locked dependencies; the worker, not the user, runs the bundled scripts. Follow `report-evidence`, `client-report` and the `report-archive` CLI's `draft` action. Match actual account labels and verified statement identities. Ask a targeted clarification if anything is ambiguous. Show verified totals in an incomplete draft while asking for the required detail, never an unsupported comparison or invented explanation.
4. **Review.** Deliver one actual landscape PDF. The overview has nine linked cards and both detail pages return to it. Give the client, period and hash. Changes produce a new draft. When ready, show the actual issue-copy PDF first. A technical pass or approval of a design is not approval of this version.
5. **Archive.** After an explicit decision on the exact issue copy, use `report-archive` to bind the decision and perform one atomic private save and verified readback. No external distribution. An interrupted or concurrent save must be reconciled before retry.
6. **Retrieve or correct.** For a fresh task, ask only for private repository, client and month. Fetch the stored bytes, never re-render. Follow `report-corrections` for a changed input: keep originals, issue only with fresh approval, offer any later revision rather than drafting unasked.

Install only in the selected cloud workspace using the host's approved plugin route; if the host supports repository skills but not plugin installation, name that limitation and use the pinned trusted skill only with the user's agreement. No remote repository changes beyond an explicitly authorised private setup, template save, or reviewed report archive.
