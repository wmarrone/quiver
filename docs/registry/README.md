# Registry — personas, apps, systems

This folder is the **single registry** the requirements flow references. It's destined to live in the **app repo at `docs/registry/`** (alongside the existing `docs/` content) so Cursor and the Cowork authoring agent always have it in context.

Requirements reference entries by **shortcode**:

| Prefix | Means          | Example                                     |
| ------ | -------------- | ------------------------------------------- |
| `p:`   | persona        | `p:PCC` → Patient Care Coordinator          |
| `a:`   | target app     | `a:ClinicalSuite` → Arrow Clinical Suite    |
| `s:`   | related system | `s:Suno` → Suno (EHR/OMS we integrate with) |

Files:

- `personas.md` — reviewed; `p:HCP` umbrella (→ `p:AUD`/`p:HIS`), plus PCC, Manager (regional),
  Finance, Exec, Investor, Integrator, OpsSupport, HR, Patient.
- `apps.md` — mirrors the board Products: ClinicalSuite, BusinessSuite, Integrations, IWMS.
- `systems.md` — active integrations (Suno ingestion‑only, NOAH read‑only, Sage export‑first) plus
  comparable EHR/OMS & accounting vendors for acquisitions.

Keep entries lean (one row each). Shortcodes are the stable handle — change a label without breaking references, but don't change a shortcode once requirements use it.
