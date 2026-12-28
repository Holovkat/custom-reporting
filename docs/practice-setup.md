# Practice setup

[Issue #2](https://github.com/Holovkat/custom-reporting/issues/2) · [Cloud skill](../skills/practice-setup/SKILL.md)

## What to say to Dot

> Set up Example Advisory for construction using my private Dot cloud storage. Add North Co.

For the optional GitHub storage path:

> Set up Example Advisory for construction in example/practice-records. Add North Co.

> Open North Co at Example Advisory in example/practice-records for construction.

A named cloud worker runs the skill. A consultant needs no local checkout. Choose one private store. For a consultant without GitHub, use the [persistent cloud BundleStore](cloud-bundle.md) with a private canonical directory and logical practice identifier. The consultant does not need to run commands or provide a GitHub token. If GitHub is preferred, the practice supplies an existing private repository with a default branch; a README is enough to initialise it. Only share either kind of store with people trusted to see every client. Logical folder separation helps routing but grants no access restrictions.

## What setup writes

The first creation adds a practice registry and empty folders in one commit. The registry stores a schema version, stable private store identity (GitHub repository ID or BundleStore identity), practice, industry and client names. Folder names are derived from the registered names. Add a client through setup to keep both in sync.

```text
practice.json
templates/
industries/
clients/
  north-co/
    evidence/
    templates/
    reports/
```

Folders use a .gitkeep file until populated. A second creation adds only the new client folders and updates the registry. Repeating the same request or selecting a client makes no commit. Keep approved private templates here, separate from the public skill. In GitHub mode manually maintained proposals are supported; in BundleStore mode use the template preview and approval flow, not direct changes to physical objects or HEAD. Updating the public code never copies files over practice data.

For BundleStore, the worker passes `--bundle-dir` and the selected `bundle/<practice-slug>` identifier to the same setup script. No network or credential is needed. Select is read-only; create uses an exclusive lock, exact-head check, atomic HEAD replacement and verified readback. A missing HEAD or stale lock requires recovery review rather than reinitialising the store. For GitHub, the worker uses the authenticated connector and the [connected-host snapshot/plan/readback contract](connected-host.md). The Node scripts verify repository identity, visibility, role, complete tree and required blob digests without a token. A planned write is not a save: preflight the independently pinned plan, apply an exact-head atomic commit and verify the real readback. A stale parent rejects the plan; do not rely on sequential file uploads or an unconditional ref update. The receipt contains the selected folder paths, revision and worker information supplied by Dot. The script cannot independently attest to a cloud launch.

## Recovery

| Situation | Action |
| --- | --- |
| Missing authentication or write role | For BundleStore verify the authorised private cloud computer and directory permissions. For GitHub reconnect the correct private repository through the authenticated host with Contents read/write. Never pass connector credentials to Node. If exact-head atomic write capability is unavailable, stop before committing. |
| Wrong practice, industry or store ID | Select the matching private store. Do not rename the registry to bypass checks. |
| Existing unregistered workspace | Use a new dedicated private directory or repository. Automatic adoption of unmanaged folders is outside this setup. |
| Ambiguous or unsafe client | Confirm the registered name or use a distinct name. For example, North-Co and North Co share a folder key. |
| Missing folders, links in place of folders or incomplete listing | Restore the expected structure or use a supported workspace before retrying. |
| Uncertain commit | Select the client again. If absent, check permissions and the current verified HEAD or branch state before requesting creation again. |

## Development

Use Node 22.18+ and run `npm ci`, `npm run check` and `npm test` at the repository root. The complete financial reporting runtime also uses the locked dependencies. The tests use an in-memory GitHub substitute and synthetic local BundleStores. They do not create remote repositories, send email or send credentials. Combined cloud verification belongs to [issue #8](https://github.com/Holovkat/custom-reporting/issues/8). Fresh cloud-computer persistence and cold retrieval need independent hosted verification; real attachment and phone/email interactions remain for owner UAT.
