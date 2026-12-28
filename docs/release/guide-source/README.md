# Custom Reporting · The Email Field Guide

One long illustrated page, a matching two-page A4 PDF and a standalone HTML file. The guide uses a fictional client. It is a walkthrough, not a service for uploading financial records.

## Open it
- **Hosted static site:** serve `dist/` without a build (Vercel output directory: `dist`; no framework, no install command, no secrets).
- **Offline:** open `deliver/Custom-Reporting-Email-Guide.html` in a browser. Use “Guide PDF” or either sample workbook button; all three downloads, artwork, fonts and code are embedded. The monthly-review skill and help links are external and require internet access. Copy buttons fall back to selecting the exact text when clipboard is unavailable.
- **Print/email:** `deliver/Custom-Reporting-Email-Guide.pdf` contains two A4 portrait pages, selectable text, links to the setup materials and both published fictional workbooks. The linked sample workbooks in the PDF require internet access.
- The product’s public [README](https://github.com/Holovkat/custom-reporting/blob/main/README.md) and [agent setup file](https://github.com/Holovkat/custom-reporting/blob/main/skills/monthly-review/SKILL.md) remain authoritative. This standalone guide does not modify them.

## Rebuild without project credentials
1. Use Python 3.12, Pillow 13.0.0 and ReportLab 4.4.10. Building requires no Node modules, account, network or tokens. These versions and the supplied font files are important for byte-exact reproduction.
2. Run `python build.py` from this directory. It reads only `source/` and the five original scene PNGs in `art/`. It writes `dist/` and `deliver/`. Fixed PDF timestamps/metadata are enabled. Do not substitute recompressed artwork if checking hashes.
3. Optional: run `node preview.mjs` and open the printed localhost address. The local server serves only static files from `dist/`; it takes no submissions. Do not host the repository root, sample upload directories, or this development server for production.
4. Optional functional checks: use Python Playwright, an available compatible Chromium (`CHROME_BINARY` can point to your executable), openpyxl and PyMuPDF; then run `python check.py`. This checks the real PDF and links, workbook bytes/arithmetic, mobile and desktop dimensions, keyboard disclosure, reduced motion, clipboard success/denial, navigation, asset loads and standalone offline downloads. Screenshots and JSON receipts are written to `checks/`. This is not an actual Dotmail setup or account entitlement check.
5. Run `python package.py` to produce deterministic standalone source and static ZIPs plus a file manifest. `verification.json` and screenshots are intentionally kept separate from the shipped site and source ZIP. ZIP entries have sorted paths and fixed timestamps.

## What to edit
- `source/guide.json`: public copy, prompts, helper URLs, figures and sample checksums. Confirm any copy change against actual release instructions.
- `source/guide.css`, `source/guide.js`: progressive enhancement. No analytics, external assets, forms, accounts, cookies or backend.
- `build.py`: web markup and print art direction; both read the same manifest. The PDF uses absolute links to the samples in the pinned upstream revision.
- `art/*.png`: individually generated text-free 3D illustrations, not screenshots of a settings interface.
- `source/example-overview.png`: actual first page of a DRAFT for the fictional test. The real financials are not part of a generated illustration.
- `source/samples/`: unmodified workbooks downloaded from `Holovkat/custom-reporting` revision `da9b21b374d9c1933f19dfd893a5c3029f6cdcc6`. Profit = AUD 12,500 − 5,000 − 3,500 = 4,000; net margin 32%; AUD 8,000 cash + 12,000 receivables = 20,000 assets = 6,500 liabilities + 13,500 equity.
- `source/provenance.json` contains the checked public README/skill/source links, exact input and example image digests, and the public release reference. `NOTICE.txt` and the bundled DM Sans font license describe rights without assuming a license for the upstream product.

A personal Dot with email and a cloud computer is required for actual report setup. No GitHub account is required for the default private workflow. Do not send client data to this page or submit it to the public code repository.
