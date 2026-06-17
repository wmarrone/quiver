# Related Systems (external)

> External systems we integrate with. Referenced in specs as `s:<shortcode>`.
> **Active** = integrated today. **Comparable** = same category, not integrated, but likely to appear
> — acquired practices (`p:Integrator`) often run a different EHR/OMS or accounting package, so the
> category matters for integration planning.
>
> _Confirm data direction & sensitivity per active system — they drive design and compliance decisions._

| Shortcode      | System     | Category             | Status     | What it is                                                         | Data direction                                      | Sensitivity            |
| -------------- | ---------- | -------------------- | ---------- | ------------------------------------------------------------------ | --------------------------------------------------- | ---------------------- |
| `s:Suno`       | **Suno**   | Audiology EHR/OMS    | **Active** | Our practice‑management system; clinical + practice/financial data | Inbound — **ingestion only** (no write‑back)        | PHI + financial (high) |
| `s:Sycle`      | Sycle      | Audiology EHR/OMS    | Comparable | Alternative EHR/OMS (acquisitions)                                 | —                                                   | PHI + financial        |
| `s:CounselEAR` | CounselEAR | Audiology EHR/OMS    | Comparable | Alternative EHR/OMS (acquisitions)                                 | —                                                   | PHI + financial        |
| `s:Blueprint`  | Blueprint  | Audiology EHR/OMS    | Comparable | Alternative EHR/OMS (acquisitions)                                 | —                                                   | PHI + financial        |
| `s:Auditdata`  | Auditdata  | Audiology EHR/OMS    | Comparable | Alternative EHR/OMS (acquisitions)                                 | —                                                   | PHI + financial        |
| `s:NOAH`       | **NOAH**   | Clinical device data | **Active** | Manufacturer‑neutral audiology session/device data                 | Read at source (read‑only)                          | PHI (high)             |
| `s:Sage`       | **Sage**   | Accounting / GL      | **Active** | Accounting / general ledger                                        | **Export first** (Quiver → Sage); read/import later | Financial (high)       |
| `s:QuickBooks` | QuickBooks | Accounting / GL      | Comparable | Alternative accounting/GL (acquisitions)                           | —                                                   | Financial              |

**Removed:** Equilibrium (not needed).
**Moved:** IWMS is now a product, not an external system → see `a:IWMS` in `apps.md`.

**Compliance scope:** HIPAA / HITRUST applies to any system handling PHI (`s:Suno`, `s:NOAH`, and the
comparable EHR/OMS vendors).
