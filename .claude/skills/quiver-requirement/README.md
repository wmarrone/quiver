# quiver-requirement (Cowork skill)

Guided, agent‑led authoring of Quiver product requirements. Captures business & user requirements
only (no technical design or code), grounds itself in the repo's `docs/registry/`, enforces a
mandatory PHI/security & compliance section, and writes a lean spec into the item's OneDrive‑synced
SharePoint folder.

## Contents

- `SKILL.md` — the skill (instructions the agent follows).
- `reference/requirement_template.md` — the lean spec template.
- `reference/CLAUDE_quiver_paths.md` — snippet to set `repoPath`/`requirementsRoot` once in your
  user‑level `CLAUDE.md`.
- `reference/quiver.config.example.json` — optional per‑project override.
- `build-skill.sh` — zips this folder into `quiver-requirement.skill` for install.

## Where this lives

Recommended home: **inside the app repo at `.claude/skills/quiver-requirement/`** — the skill depends
on the repo's `docs/registry/` and code, so co‑locating keeps one versioned source of truth. (A
dedicated `quiver-skills` repo is a fine alternative if you'd rather decouple.)

## Install / update in Cowork

1. Run `./build-skill.sh` to produce `quiver-requirement.skill`.
2. In Cowork, use **Save skill** on that file → it installs under **Settings → Capabilities**
   (account‑level: available in every project).
3. To update after editing `SKILL.md`/`reference/`, rebuild and re‑install.

## One‑time per machine

Paste the block from `reference/CLAUDE_quiver_paths.md` into your user‑level `CLAUDE.md`, with
`repoPath` and `requirementsRoot` set for this machine. After that, just open a project on an item's
`FEAT‑NN` folder and run the skill — `currentItemId` is inferred from the folder name.

## Versioning notes

- Plain text → review changes via normal PRs.
- Bump a version line in `SKILL.md`'s description or a CHANGELOG if you want to track releases.
- `quiver-requirement.skill` is a build artifact — add it to `.gitignore` rather than committing it.
