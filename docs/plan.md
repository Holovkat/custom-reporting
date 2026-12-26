# First release · Monthly client reviews

[Track the release](https://github.com/Holovkat/custom-reporting/issues/1) · In development

A consultant attaches a profit and loss statement and a balance sheet to Dot and names the client and month. The result is a single branded PDF that the consultant can check, approve and retrieve later, even in a new task.

## What the trial established

A cloud worker produced a three-page PDF from fictional CSVs. A different cloud worker retrieved the same bytes from a private GitHub repository and traced profit to its source rows. The trial used staged files. Phone attachment and viewing remain for owner UAT. The trial established feasibility for one example. The reusable product still needs to be built.

## Build order

```mermaid
flowchart TD
  A["#2 Practice setup"] --> B["#3 Skills and templates"]
  A --> C["#4 Evidence and calculations"]
  B --> D["#5 Linked PDF"]
  C --> D
  D --> E["#6 Approval and recovery"]
  E --> F["#7 Corrections"]
  F --> G["#8 Integrated verification"]
  G --> H["Owner UAT on a phone"]
```

## How the pieces fit

- **Dot** asks only for missing details, coordinates a named cloud worker and brings the draft back for review. The consultant controls reuse and approval.
- **Skills** guide setup, intake, customisation, review, archiving, retrieval and corrections. A report definition tells the tools which evidence to require and how to present it. Keep industry rules out of the generic workflow.
- **TypeScript tools** handle input mapping, calculations, source references and version selection. Keep the PDF renderer behind a small interface. The trial used Python and ReportLab for rendering. Prefer TypeScript for new tooling and use the accepted layout to judge any renderer change.
- **Private storage** holds one practice per repository. Proposed folders are `templates/`, `industries/` and `clients/<client>/reports/<month>/<version>/`. Keep each report self-contained. Folder names organise clients. Everyone with repository read access can see all clients. Use only where that trust boundary is appropriate.
- **Public distribution** contains generic instructions, reusable tools and synthetic examples only. Keep private workspaces outside this checkout. An update must leave private templates, rules, source files and versions intact.

## Work and acceptance criteria

### [R1 · Cloud setup and client selection](https://github.com/Holovkat/custom-reporting/issues/2)

[Setup and recovery guide](practice-setup.md) · [Cloud skill and TypeScript tools](../skills/practice-setup/)

A consultant can start in Dot without a connected personal computer. Setup asks for the practice, industry, private GitHub repository and client. One trusted practice team shares a private repository. Every client has separate evidence, template and report folders. Public updates must preserve private customisations.

Setup skill, private workspace layout and access checks. Dot coordinates the work. Name the cloud worker and record its actual model and reasoning. Request the highest accessible model and supported reasoning level. Report unavailable controls and stop if delegation fails.

**S1** — Start with two fictional clients for the same month. Reopen setup, select one and confirm the other stays untouched. Reject public destinations, ambiguous names, unsafe paths and missing permissions before writing. Explain how to reconnect or select the correct workspace.

### [R2 · Skills and templates](https://github.com/Holovkat/custom-reporting/issues/3)

Keep the reporting core independent of the industry. Ask a few questions, draft an example from the selected exports and obtain approval. Apply an edit once, then offer to save it for the client, industry or practice. Let consultants upload a PDF or logo for preview or edit files directly in the private templates folder.

Report definitions declare required evidence, calculations, panels and detail sections. Proposed precedence is one report, client, industry, practice. Pin resolved versions for each run. Demonstrate a second report definition with fictional data using the same core.

**S2** — Try a builder’s labour and materials request. Decline reuse, then approve a client override and an industry rule. Check the effective template and both editing routes. A broken manual edit leaves the last usable version available. A wider rule never contains client data.

### [R3 · Evidence and calculations](https://github.com/Holovkat/custom-reporting/issues/4)

Accept labelled Excel workbooks and CSV exports for monthly profit and loss and closing balance sheet. Preserve original bytes. Map client, currency, period, rows and cells before using TypeScript to calculate and reconcile figures. Compare only with the same client’s immediately preceding approved month. Distinguish monthly activity from closing balances.

Import and calculation tools, immutable input references, comparison lookup and missing-evidence rules. Ask about ambiguous mappings. Keep zero distinct from missing. Use exact monetary arithmetic and handle undefined ratios explicitly.

**S3** — Equivalent XLSX and CSV inputs must agree. Trace net profit of 30,000 from 100,000 less 50,000 and 20,000. Reconcile 80,000 in assets to 25,000 liabilities plus 55,000 equity. Reject mismatched periods or clients. Show the current month alone after a gap or draft. With a valid prior month, show a traceable comparison. Preserve verified totals while requesting missing detail and blocking approval until it reconciles.

### [R4 · Client report](https://github.com/Holovkat/custom-reporting/issues/5)

Produce one landscape A4 PDF throughout. Open on a four-column, nine-panel overview. Give the client and month prominence, credit the practice consistently and link each full panel to its statement. Use brief observations backed by evidence. Explain causes only when documented.

PDF template, branding and navigation. The wide lead panel shows net profit, the tall panel breaks down expenses and the wide balance panel shows closing cash. Keep reconciliation on the detail page. Read only resolved inputs and verified figures.

**S4** — Inspect all pages for clipping, legibility and accurate charts. Check five profit and loss links, four balance sheet links and both returns. Verify net margin of 30% and receivables of 62.5% of assets for the fictional example. Omit invented trends and explanations. Check the first-month and comparison layouts, long labels and visible draft gaps.

### [R5 · Version history and recovery](https://github.com/Holovkat/custom-reporting/issues/6)

Require consultant approval of the exact PDF for every issue and correction. Keep drafts distinct from issued reports. Store the delivered PDF, original exports, resolved template and assets, tools and versions, calculations, evidence mappings, commentary, hashes and approval history together under the private client and period.

Approval skill, versioned archive and read-only retrieval. Bind the decision to the reviewed version. If preparing a clean issue changes the PDF, preview those exact bytes before approval. Keep the previous current version on a failed write or concurrent change.

**S5** — Block incomplete drafts and invalidate approval when content changes. Simulate an interrupted write and retry without overwriting a version. Verify private readback before confirming success. A fresh cloud task given only repository, client and month must retrieve identical PDF bytes and trace a figure without prior context, regeneration or re-upload.

### [R6 · Corrections](https://github.com/Holovkat/custom-reporting/issues/7)

Keep the original and create a separate correction draft. Require fresh approval before it becomes current. Flag affected figures in later approved reports and offer to draft a revision. Wait for the consultant to accept the offer.

Track which version supplied each comparison. Limit impact checks to affected client records. Never silently regenerate an issued PDF.

**S6** — Correct October revenue from 100,000 to 110,000. At 121,000 November revenue, flag the change from 21% growth to 10% only after October approval. Declining preserves November. Accepting creates a draft needing its own approval. Retrieve both original PDFs unchanged.

## Layout of the first report

| Column 1 | Column 2 | Column 3 | Column 4 |
| --- | --- | --- | --- |
| Client, practice and month | Net profit in the same panel | Gross profit | Net margin |
| Expense breakdown | Revenue | Closing cash | Cash share in the same panel |
| Expenses continued | Receivables | Liabilities | Equity |

The first five panels open the profit and loss statement. The remaining four open the balance sheet. Each statement links back to the overview. Label monthly activity separately from balances at month end. For example, direct costs of 50,000 represent 71.4% of total expenses of 70,000. They represent 50% of revenue of 100,000. Name the denominator.

## Verification and handoff

During development use focused type, build or diagnostic checks on the affected surface. [Issue #8](https://github.com/Holovkat/custom-reporting/issues/8) owns the combined review and all six scenarios after implementation. Use a single identified cloud revision and synthetic data. Record outcomes, input and output hashes, source trace, navigation targets and recovery evidence privately. Stop on client mixing, invented figures, approval bypass or changed archived bytes.

**Owner UAT** follows verification. From the phone app with no personal computer connected, attach the two exports, identify the client and month, inspect the PDF and tap through both statements. Resolve a missing breakdown, approve the reviewed file, request it again in a fresh task and open it on the phone. Keep these checks open until observed.

This release starts with labelled financial exports. Scans, direct accounting integrations, automated sending and a standalone desktop app are outside this plan. No hosted deployment is required for the planned trial.
