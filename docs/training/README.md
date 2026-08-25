# Clinic training

Staff and clinic training lives here. This tree is **not** the in-product operator handbook at `/admin/docs`. Operator pages stay in the root `docs/` allowlist and stay a plan-versus-implementation checksum. Training pages teach people how to do their job in Quiver.

Personas come from [`docs/registry/personas.md`](../registry/personas.md). Do not invent a parallel list.

## Root navigation

Each persona track is its own **root nav item**. There is no shared root Glossary. Every track has its own Glossary page, written for that job.

First-cut tracks (people who log into a practice as one of the three hats):

1. [Providers](providers/) — `p:HCP` (`p:AUD` / `p:HIS` share this track)
2. [Front office](front-office/) — `p:PCC`
3. [Clinic and regional managers](managers/) — `p:Manager`

Portfolio and back-office tracks (shells first, walks later):

4. [Finance](finance/) — `p:Finance`
5. [Operations](operations/) — `p:OpsSupport`
6. [Exec and network](exec/) — `p:Exec`
7. [Investors](investors/) — `p:Investor`

Held out of this site on purpose:

- **Patients** (`p:Patient`) use Arrow Care, not the staff training site.
- **Platform operators** (`p:SysAdmin`) use `/admin/docs`.
- **HR** (`p:HR`) and **Integrator** (`p:Integrator`) stay off the root until they have real walks. Do not add empty root items for them.

Audiologist vs hearing-instrument specialist is one Provider track unless a walk is actually about scope of practice.

## Page shape inside a track

Every track folder has at least:

| Page | Role |
| ---- | ---- |
| `README.md` | Landing: who this is for, what they can do today, what walks come next |
| `glossary.md` | A **section-root** page. Same idea as a glossary, but only the words that person uses |

Walks and how-tos land as siblings in that folder (`open-a-chart.md`, `send-an-intake-packet.md`, …). They must not become a second root nav family.

## Writing rules

- Write complete sentences. Clinic staff read these pages, not engineers.
- No patient names, contact details, or other PHI. Use fake clinic names if you need an example.
- Do not copy operator architecture into a walk. Link a person to the screen they will use, then stop.
- Do not add this tree to the operator-docs manifest.
- When a capability is planned but not shipped, say so. Do not train people on a screen that is not there.
