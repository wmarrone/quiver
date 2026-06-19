# Quiver paths — add once to your user-level CLAUDE.md

Paste the block below into your **user-level** `CLAUDE.md` (Claude Code loads it in every session and
project — typically `~/.claude/CLAUDE.md`). Set it once per machine; the `quiver-requirement` skill
reads these as defaults everywhere, so you don't re-enter them per project. Edit the two paths to
match this machine (they differ between Mark's and Alyssa's Macs).

```markdown
## Quiver

- repoPath: /Users/you/code/quiver
- requirementsRoot: /Users/you/Library/CloudStorage/OneDrive-Arrow/QuiverPlatformDev - Requirements
```

- **repoPath** — local clone of the app repo; supplies `docs/registry/` (personas/apps/systems) and
  source code for grounding. Read-only.
- **requirementsRoot** — the SharePoint `Requirements` library synced locally via OneDrive. Specs are
  written to `requirementsRoot/<ItemID>/` and OneDrive syncs them back to SharePoint.

Both paths must be inside a folder connected to Cowork. `currentItemId` is **not** set here — it's
inferred from the item folder you're working in (or set per project in `quiver.config.json`).
