# FEAT-XXX / FIX-XXX — <Feature name>

> **How this gets filled in.** This document is produced through a conversation with the authoring agent in Cowork, not typed by hand — the agent applies the registry and a no‑forget checklist, you supply the SME knowledge. Reference personas/apps/systems by **shortcode** (`p:PCC`, `a:ClinicalSuite`, `s:Suno`) — the agent expands them from the registry; don't re‑describe them here. Keep it lean. Technical design stays out — that happens in the Cursor build session. The bar for "done": _could a senior engineer + an AI agent start a design session from this without guessing what the business wants or what compliance demands?_

---

> **Work item:** [link to the SharePoint row] · `<ItemID>`
>
> The structured fields — Type, Product, Workstream, Sub‑workstream, Stage, PHI flag, phase dates,
> feature flag — live on the work‑item **row** and are **not duplicated here**. This doc holds the
> narrative requirement. Personas (`p:`) and systems (`s:`) _are_ captured below, since the board
> doesn't track them.

---

## 1. Problem / opportunity

_Why does this matter, and why now? What's broken, missing, or slow today? One short paragraph._

## 2. Goals & non-goals

**Goals** — what success looks like (2–4 bullets).

**Non-goals** — explicitly out of scope, so the design session doesn't drift.

## 3. Users & context

_Which personas (`p:..`) are affected, and in what situation do they hit this? When/where in their day?_

## 4. User stories

_One line each. As a `p:..`, I want `<capability>` so that `<outcome>`._

- As a `p:..`, I want … so that …

## 5. Functional requirements

_What the feature must do, in business terms. Numbered so acceptance criteria can reference them. Include SME‑driven domain/business rules. No UI mockups or technical design._

1. …

## 6. Security & compliance

_Required for every item — this is HITRUST traceability evidence. The agent must not let a draft leave Review with this section empty._

**Data classification**

- **PHI involved?** The row's PHI flag is the Yes/No/Unknown summary; here capture the _specifics_ — which elements (e.g. patient identifiers, audiometric results).
- **PII involved?** Yes / No — which elements.
- **Systems of record for that data:** `s:..`

**Obligations & controls planned** _(what must be true, in business/compliance terms — not how it's engineered)_

- e.g. access limited to treating providers; audit log of views; data read‑only at source; retention per policy.

**Compliance-driven acceptance criteria** _(these flow through to build & release validation — list them here and mirror in §7)_

- [ ] …

**HITRUST traceability note:** confirm this requirement's compliance considerations are recorded and dated for audit. _(Auto when stored to SharePoint.)_

## 7. Acceptance criteria

_Testable, observable conditions — including the compliance‑driven ones from §6. This is what "done" is checked against._

- [ ] Given … when … then …

## 8. Feature flag & rollout

- **Flag:** `feature_flag_name`
- **First slice (ship behind flag first):** the thinnest version worth turning on, and for whom.
- **Then:** what follows, and how we widen the audience.
- **How we'll validate:** what we watch to know the slice is working (include any compliance checks).

## 9. Open questions / decisions

| #   | Question / decision | Owner | Status |
| --- | ------------------- | ----- | ------ |
| 1   |                     |       | open   |

## 10. References & supporting material

## _Links to SharePoint material, vendor docs, recordings, related FEAT/FIX items. Sensitive material lives in SharePoint — link, don't paste._

---

### ⛔ Out of scope for this document

Technical architecture, data models, API/endpoint design, library choices, and sample code. If you're writing any of these, stop — capture the _business need_ or _compliance obligation_ behind it and let the design session decide the _how_.
