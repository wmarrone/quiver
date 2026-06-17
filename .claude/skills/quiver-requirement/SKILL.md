---
name: quiver-requirement
description: >
  Author a Quiver product requirement through a guided conversation. Use when the user wants to
  draft or spec a FEAT/FIX/DOC/INFRA work item — capturing business and user requirements only
  (no technical design, data models, APIs, or code). Reads the local repo clone's docs/registry to
  resolve persona/app/system shortcodes, draws on the repo's docs/ (technical & operator docs) for
  system context, enforces a mandatory PHI/security & compliance section for HITRUST traceability,
  and writes a lean spec into the item's OneDrive-synced SharePoint folder.
  Cross-platform; needs no SharePoint credentials.
---

# Quiver Requirement Authoring

Produce ONE lean requirement spec as markdown, complete enough to feed a Cursor technical design
session without anyone guessing the business intent or the compliance obligations.

Business and user requirements are in scope. **Technical design, data models, API design, and
sample code are NOT** — defer those to the build session. SME-driven domain constraints and
security/compliance ARE in scope and must be captured.

## Assumed workflow (how this is used)

1. The user **creates the work item in SharePoint first** — the Power Automate flow stamps its
   `ItemID` (e.g. `FEAT-7`) and creates its folder under the `Requirements` library.
2. The `Requirements` library is **synced locally via OneDrive**, so that folder exists on disk.
3. The user starts a Cowork project on the synced folder, fills in `quiver.config.json`, and runs
   this skill. The spec is written into the item's folder; OneDrive syncs it back to SharePoint.

## Step 1 — Resolve configuration

You need three values: `repoPath` and `requirementsRoot` (stable per machine) and `currentItemId`
(per requirement). Resolve in this order — don't ask for what you can already determine:

1. **Per-project override:** if `quiver.config.json` exists in the project root, use any fields it sets.
2. **Stable paths from user `CLAUDE.md`:** `repoPath` and `requirementsRoot` are normally set once per
   machine in the user-level `CLAUDE.md` (a "Quiver" note). Use those as the defaults.
3. **Infer `currentItemId` from the working folder:** if the active/connected folder is an item folder
   (name like `FEAT-7`, `FIX-12`, `DOC-3`, `INFRA-4`), use that name as the ItemID — no need to ask.
4. **Ask only what's still unknown**, and offer to save it: stable paths → point the user to the
   snippet in `reference/CLAUDE_quiver_paths.md` for their user `CLAUDE.md`; item → a one-line
   `quiver.config.json` (see `reference/quiver.config.example.json`).

Both paths must be inside a folder connected to Cowork (the repo clone and the OneDrive-synced
`Requirements` library). The item folder is `requirementsRoot/<currentItemId>/`.

## Step 2 — Load context

- **Registry:** read `repoPath/docs/registry/` (personas `p:`, apps `a:`, systems `s:`). Use it to
  resolve shortcodes; if the user names something not in it, offer to add an entry there rather than
  describing it inline.
- **System docs:** consult the relevant **technical and operator documentation in `repoPath/docs/`**
  (most major feature sets ship with these) to understand existing system usage, structure,
  terminology, and _who does what_. This grounds the requirement and prevents role mistakes — e.g.
  **system configuration is `p:SysAdmin`'s job, not `p:Exec`'s**. Read what's relevant to the feature
  area, not the entire docs tree.
- **Existing material:** check `requirementsRoot/<currentItemId>/` for an existing spec or supporting
  files and read them, so you **continue rather than duplicate**. (If the folder isn't synced
  locally, fall back to the Microsoft 365 connector: search the `Requirements` library for the
  ItemID folder and read its contents.)
- You may read the cloned **source code** to ground yourself in what exists (helpful for a `FIX`).
  Read-only — never propose code changes here.

## Step 3 — Interview

One focused question at a time; pull the SME detail from the user. Walk the template
(`reference/requirement_template.md`) section by section:

1. Confirm `Type` (FEAT / FIX / DOC / INFRA) and `currentItemId`.
2. Problem/opportunity → goals & non-goals → users (personas) → user stories → functional
   requirements (include SME business rules) → **security & compliance** → acceptance criteria →
   feature flag & rollout → open questions → references.
3. Resolve every `p:` / `a:` / `s:` against the registry as you go.

## Hard rules (do not skip)

- **No technical design or code.** If the conversation drifts into architecture, data models, APIs,
  or code, redirect: capture the _business need_ or _compliance obligation_ and defer the _how_.
- **Security & compliance is mandatory.** Fill PHI/PII classification + obligations before the draft
  is done — this is the HITRUST traceability evidence. Don't finish with it empty.
- Keep it lean and testable; reference shortcodes, don't re-describe registry entries.
- **Don't duplicate the work-item columns** (Type, Product, Workstream, Sub-workstream, Stage, PHI
  flag, phase dates, feature flag) into the doc — those live on the SharePoint row and would drift.
  The doc references the row by `ItemID` + link and holds the narrative. Personas (`p:`) and systems
  (`s:`) DO belong in the doc, since the board doesn't track them.

## Step 4 — Output

- Write the spec to **`requirementsRoot/<currentItemId>/<currentItemId> Requirements.md`**, using
  `reference/requirement_template.md` as the structure. Fill the title and the work-item link/`ItemID`
  reference; do not restate the row's structured fields.
- That's it — OneDrive syncs the file to the item's SharePoint folder automatically. Tell the user
  it's saved and will appear in SharePoint shortly. Link to sensitive material in SharePoint; never
  paste PHI into the spec.

## Scope note

This skill drafts requirements only. Roadmap PowerPoint generation is a separate workstream that
lives closer to SharePoint (e.g. an SPFx web part) — not part of this skill.
