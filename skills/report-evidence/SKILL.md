---
name: report-evidence
description: Map labelled CSV or XLSX exports to a selected client and month. Calculate and trace figures without inventing breakdowns.
---

Use only original attached bytes from the current task and the selected registered client. Do not substitute prior uploads or staged files. Identify the profit and loss (monthly activity) and balance sheet (closing positions), currency and month, asking only for missing or ambiguous details.

The TypeScript entry point is `review(selection, pnl, balance, {labourMaterials,history})` in `scripts/evidence.ts`. Each attachment takes name and bytes; optional `sheet` disambiguates a workbook, optional explicit `map` maps a verified account label to a defined role. Support plain labelled amount/account tables: client, period and currency either in columns or above the table as key/value pairs. No conversion of formula cells, scans or unlabelled totals. Keep both original files unmodified for private archiving. Client, period, currency, missing rows, duplicates and unexplained reconciliation differences must be resolved. A zero is not a missing value. An undefined ratio has no numeric value.

Ask for a missing breakdown, preserve other verified figures, and issue a visibly incomplete draft only. Preserve the returned rows, cell addresses, formulas, exact numerator/denominator, attachment hashes and sheet names. Source amounts are signed integer minor units stored as decimal strings; percentage display values are in tenths of a percentage point. Prior comparisons come only from the selected client's immediately preceding approved archive version, never a model-supplied guess. Do not infer trends or causes.
