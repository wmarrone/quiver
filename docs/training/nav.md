# Training site nav

This is the nav contract for the clinic training site. Root items are persona tracks. Glossary is never a root item of the site. Each track has its own Glossary as a first-class page in that section.

Labels in the **Nav label** column are what the sidebar should show.

| Root (persona) | Nav label | Folder | Section-root pages |
| -------------- | --------- | ------ | ------------------ |
| `p:HCP` | Providers | `providers/` | Overview, Glossary |
| `p:PCC` | Front office | `front-office/` | Overview, Glossary |
| `p:Manager` | Managers | `managers/` | Overview, Glossary |
| `p:Finance` | Finance | `finance/` | Overview, Glossary |
| `p:OpsSupport` | Operations | `operations/` | Overview, Glossary |
| `p:Exec` | Exec and network | `exec/` | Overview, Glossary |
| `p:Investor` | Investors | `investors/` | Overview, Glossary |

Overview maps to `README.md`. Glossary maps to `glossary.md`. Future walks are additional section-root pages in the same folder, listed after Glossary.

Do not add a site-wide Glossary, Getting started, or How-tos root. Shared ideas belong in the track that uses them, in that track’s language.
