# Custom Reporting

## Start here — email reporting in your own Dot

**[PDF release guide](docs/release/Custom-Reporting-Email-Setup.pdf)** · [Interactive HTML (download and open)](docs/release/Custom-Reporting-Email-Setup.html) · [PowerPoint walkthrough](docs/release/Custom-Reporting-Email-Setup.pptx)

1. Open or create **your own Dot** in ChatGPT. Ask it “Set up your email address so I can email you tasks”. Confirm the address it offers if email is available on your account. On desktop, you may also find **Profile → Customize → Contact info → Email → Set up**. [Dot email help](https://help.openai.com/en/articles/20001732).
2. In your Dot chat, paste this one instruction:

   > Read and follow https://github.com/Holovkat/custom-reporting/blob/main/skills/monthly-review/SKILL.md to set up my practice with private cloud storage and walk me through my first monthly report by email.

3. Follow your Dot's questions about practice, client, currency and branding. Send the fictional P&L and balance sheet test files it gives you **from your ChatGPT sign-in email to your own Dot's email**. Use an additional address only if your account offers that setting and the address is verified. Open the DRAFT PDF it replies with; approve a report only after you have reviewed the exact issue copy. Keep the ZIP backup it delivers via private Dot chat.

**Fictional test exports (November 2026, Fictional Kite Workshop, AUD):** [Profit & loss workbook](docs/release/samples/email-uat-pnl-2026-11-replacement.xlsx) · [Balance sheet workbook](docs/release/samples/email-uat-balance-2026-11.xlsx). Download both files unchanged for a first test.

**No GitHub account, token, terminal or personal computer is needed for this workflow.** Your Dot fetches the reporting release and runs it on its own private persistent cloud computer. Email availability, skill installation and the test round-trip must be verified on your account; your Dot will identify any unavailable capability rather than claim a successful setup.

## Optional — use GitHub instead

- If you want your own copy of the reporting **code**, fork this public distribution repository through GitHub. Keep the fork free of confidential data, financial exports, client templates and reports.
- For actual reports, create a **separate private practice repository**, initialise its default branch (a README is sufficient), and connect your own Dot's authorised GitHub account with the appropriate Contents access. Tell it to choose the GitHub storage option. The worker uses the [connector snapshot/plan/readback workflow](docs/connected-host.md); CI/server operators may separately provision the scoped-credential adapter. Never paste tokens into chat, and never archive into a public code repository or fork.

## About Custom Reporting

A toolkit for consultants who prepare client reports through Dot. The first workflow turns two accounting exports into a monthly review with a linked PDF, explicit approval, corrections, immutable versions and recovery of the exact stored report.

- [Monthly review agent skill](skills/monthly-review/SKILL.md)
- [Cloud BundleStore and email workflow](docs/cloud-bundle.md)
- [Guided workflow and capability boundaries](docs/first-release.md)
- [Set up a practice or reopen a client](docs/practice-setup.md)
- [Read the delivery plan](docs/plan.md)
- [Follow the first release](https://github.com/Holovkat/custom-reporting/issues/1)

## Keeping client records private

Use only synthetic examples in this public repository and its issues. Keep practice data, credentials, templates containing client information, generated reports and verification evidence in the practice’s private workspace.
