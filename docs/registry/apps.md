# Apps / Products

> Mirrors the board's **Product** values. Referenced in specs as `a:<shortcode>`; the shortcode maps
> to the exact Product value on the work item.

| Shortcode         | Product (board value) | What it is                                                                                                   | Primary users                               | Example surfaces / features                                                  |
| ----------------- | --------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------- | ---------------------------------------------------------------------------- |
| `a:ClinicalSuite` | **Clinical Suite**    | Provider/patient‑facing clinical front end                                                                   | `p:HCP`, `p:Patient`                        | Patient Timeline, Care Report, Surveys/Questionnaires, Bullseye, Hear Number |
| `a:BusinessSuite` | **Business Suite**    | Operational/business front end                                                                               | `p:PCC`, `p:Manager`, `p:Finance`, `p:Exec` | PCC Dashboard, Provider Dashboard, Manager Dashboard                         |
| `a:Integrations`  | **Integrations**      | Connectors / data pipelines to external systems                                                              | (internal)                                  | Suno, NOAH, Sage ingestion & sync                                            |
| `a:IWMS`          | **IWMS**              | Integrated workplace/facilities management — real estate & leases, utilities, equipment & assets             | `p:OpsSupport`                              | lease tracking, utilities, asset/equipment management                        |
| `a:Other`         | **Other**             | Placeholder for a product/surface not yet planned. Use sparingly; reclassify once it becomes a real product. | —                                           | —                                                                            |

**Core platform / Tech Core (not a Product):** infrastructure and platform work — e.g. the Quiver
Platform core API/infra, HIPAA/HITRUST — isn't a Product. It's tracked by **Workstream = Tech Core**;
reference it in specs as "core platform" when needed.

_Dashboards (PCC / Provider / Manager) are features within `a:BusinessSuite`, referenced by name —
not separate apps._

> Registry and board are aligned: the **Product** column offers Clinical Suite, Business Suite,
> Integrations, IWMS, and **Other** (a placeholder for the not‑yet‑planned — reclassify items off
> "Other" once their real product exists).
