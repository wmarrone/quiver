# Bullseye — clinical overview

Audience: clinicians, product, and data consumers who need to understand what the Bullseye score means—not how it is implemented.

For formulas, defaults, code paths, and reproduction steps, see [Bullseye — engineering specification](./bullseye-engineering.md).

---

## Classification legend

| Tag                       | Meaning                                                                                                                                      |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **Standard**              | Widely used audiology / REM definitions (REIG, NAL-NL2, REM acronyms, 65 dB SPL verification level).                                         |
| **Proprietary (Arrow)**   | Arrow-defined scoring: frequency importance, band groupings, ring thresholds, highlight-band rules. Coefficients are in the engineering doc. |
| **Proprietary (planned)** | Described in internal product briefs but **not** in shipped Quiver v1 (see [Planned vs shipped](#planned-vs-shipped)).                       |

---

## Purpose

**Bullseye** summarizes how closely a hearing-aid fitting matches its **NAL-NL2** real-ear prescription at **average conversational speech level** (~65 dB SPL). It turns per-frequency REM verification into:

- A **visual** bullseye chart (three frequency regions, inner-to-outer rings).
- **Counseling context** for an individual patient (where the fit is over or under target).
- A **comparable metric** for population analytics (fitters, sites, cohorts)—provided every score uses the same measure and computation (see engineering doc).

The same Viewer and Simulator also show **Arrow Speech Index (ASI)** for unaided,
aided-to-target, and actual-aided speech audibility. Bullseye answers how closely the fitting
matches prescription; ASI estimates how much of the speech spectrum is audible. Neither metric
by itself predicts satisfaction or retention.

---

## REM primer (standard)

Real Ear Measurement (REM) verifies that a hearing aid delivers appropriate gain across frequency. A probe microphone in the canal measures sound at the eardrum while calibrated speech-like signals are presented.

| Acronym     | Full name                            | Role in Bullseye                                                                 |
| ----------- | ------------------------------------ | -------------------------------------------------------------------------------- |
| **REUR**    | Real Ear Unaided Response            | SPL at the eardrum with no aid (baseline).                                       |
| **REUG**    | Real Ear Unaided Gain                | Gain form of REUR: probe output minus reference input, per frequency.            |
| **REAR**    | Real Ear Aided Response              | SPL at the eardrum with the aid on.                                              |
| **REAG**    | Real Ear Aided Gain                  | Gain form of REAR: output minus input per frequency.                             |
| **REIG**    | Real Ear Insertion Gain              | **Primary fitting metric:** net gain the aid inserts, REAG − REUG per frequency. |
| **NAL-NL2** | National Acoustic Labs Non-Linear v2 | Prescriptive formula; REM **targets** are REIG in dB gain.                       |

**Key point:** REIG is what Bullseye compares to target, but source REM data (Noah/HIMSA, delivered via Suno) usually stores **input/output SPL** (or gain curves), not precomputed REIG. Quiver derives REIG from unaided and aided curves stored in REMS v1 (engineering doc).

### Units (standard)

| Unit        | Typical use                     | Bullseye                                     |
| ----------- | ------------------------------- | -------------------------------------------- |
| **dB HL**   | Audiogram thresholds            | Not used directly in the score.              |
| **dB SPL**  | REM probe readings (REUR, REAR) | Used to compute gain when I/O is available.  |
| **dB gain** | REUG, REAG, REIG, NAL targets   | **All Bullseye comparisons are in dB gain.** |

Air-conduction SPL thresholds that have a stored conversion (device values or ANSI/ASA S3.6-2025) appear in the Bullseye audiogram map and measurements table at their stored dB HL value with their conversion source marked. Unconverted SPL thresholds and unrecognized level units remain omitted from the audiogram map. The ring score itself stays dB gain.

---

## The Bullseye metric

### What we compare (standard)

- **Actual:** measured **REIG** at **65 dB SPL** presentation level (aided curve matched to ~65 dB).
- **Target:** **NAL-NL2 REIG** from the REM session’s target curve (`TargetGain` in Noah), same level when possible.

Per frequency, the **REIG delta** is:

```text
delta = actual REIG − target REIG   (dB gain)
```

- **Underfit:** delta &lt; 0 (less insertion gain than prescribed).
- **Overfit:** delta &gt; 0 (more insertion gain than prescribed).

### How errors become a score (proprietary)

After deltas are computed at nine standard frequencies (250 Hz–8 kHz), Arrow’s v1 algorithm:

1. Takes the **absolute** error at each frequency (**Proprietary (Arrow)** — importance weights per frequency; see engineering doc).
2. Sums weighted errors into three **bands**: low (250–750 Hz), mid (1–2 kHz), high (3–8 kHz) (**Proprietary (Arrow)**).
3. Separates **over** vs **under** contribution within each band (**Proprietary (Arrow)**).
4. Highlights the band with the **largest total** weighted error and shows **over** or **under** depending on which side dominates that band (**Proprietary (Arrow)**). If two bands tie on total error, **low** wins over **mid** over **high**.
5. Maps that band’s total error to a **severity ring index** using the platform default breakpoints (**Proprietary (Arrow)**). The ring-index rule itself does not change when an operator edits the default chart. Weights stay on the fixed frequency table unless a simulator session or an operator per-compute override sends different weights. Those session edits are not saved. The platform default ring count and breakpoints live in Platform settings (`bullseye.defaultChart`). There is no clinical validation step for a change to that default.

Both ears contribute to the same band totals; the chart does not show separate left/right bullseyes.

### Planned vs shipped

| Topic           | Product direction (internal brief)                               | Shipped in Quiver v1                                                         |
| --------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Error weighting | Speech Intelligibility Index (SII) weighting on frequency deltas | **Proprietary (Arrow)** fixed **frequency weight table** (not full SII math) |
| Primary level   | 65 dB SPL                                                        | 65 dB SPL (**Standard** level choice)                                        |
| Comparison      | REIG vs NAL REIG target                                          | Same (**Standard**)                                                          |

SII-based weighting remains **Proprietary (planned)** until implemented and documented in the engineering spec.

---

## Reading the chart

The Bullseye UI shows a circular chart with **six wedges** (three bands × upper and lower semicircle). Each band occupies two angular sectors; **overfit** uses the upper sector, **underfit** the lower (see engineering doc for exact angles).

| Band     | Frequency region | Angular sectors (degrees, clockwise from 3 o’clock) |
| -------- | ---------------- | --------------------------------------------------- |
| **Low**  | 250–750 Hz       | Upper 180°–240°; lower 120°–180°                    |
| **Mid**  | 1–2 kHz          | Upper 240°–300°; lower 60°–120°                     |
| **High** | 3–8 kHz          | Upper 300°–360°; lower 0°–60°                       |

**Highlight:** One band is emphasized—the one with the highest combined weighted error across both ears (ties favor low, then mid, then high).

**Color / sign:** **Overfit** vs **underfit** for that highlighted band (which direction contributed more weighted error).

**Ring index (severity):** The engine maps the highlighted band’s total weighted error to an integer **ring** using the effective breakpoints. The catalog fallback, used when no valid platform setting or environment override is stored, is 5 / 10 / 15. A total of 0 stays on the selected band in ring 0. On a perfect fit every band total is 0, so the low / over highlight is only the tie-break default (the earlier band wins, and equal sides choose over), not a measured overfit. A positive total at or under the first breakpoint (5 dB on the catalog fallback), including 4 dB, is also ring 0, and the chart lights that band’s wedge in the center. An unscored preview has no band selected, so the center stays unselected.

**Config `rings`:** The effective ring count defines breakpoint slots. The catalog fallback is 3 rings. The SVG draws **`rings + 1`** concentric zones (a center plus one annulus per ring).

The adjacent **audiogram** is contextual only; Bullseye scoring does not recompute NAL from the audiogram in v1.

---

## Worked example (synthetic)

The following values come from Quiver’s **prototype demo fixture** (used in automated tests—not a real patient).

**Left ear at 4000 Hz**

| Quantity              | Value (dB gain)      |
| --------------------- | -------------------- |
| NAL-NL2 target (REIG) | 41.4                 |
| Actual REIG           | −3.1                 |
| REIG delta            | **−44.5** (underfit) |

At this frequency the aid is delivering roughly **no insertion gain** where the prescription calls for ~41 dB—a severe underfit at 4 kHz. (The prototype’s right ear at 4 kHz is also underfit: target 40.9, actual 1.3, delta **−39.6**—the value asserted in unit tests.) Other frequencies in the prototype show similar underfit in the **high** band, which is why the chart highlights **high** / **under** in tests.

---

## Data requirements and limitations

**What drives the score**

- At least one **REMS** measure with plottable **target** and/or **actual** REIG data (stored as REMS v1 `targetGains` and derived `actualRem` curves at ~**65 dB SPL**).

**Bullseye Viewer (product UI)**

- Requires selecting both an **AUDG** (audiogram) and a **REMS** measure. The API enforces the same (`patientSlug`, `audgMeasureSlug`, `remsMeasureSlug`). **Scoring math uses REMS only**—an empty audiogram does not block loading REM data, but the Viewer always picks an AUDG row for display.
- Requires **PHI access** on the principal.
- One **Compute score** action runs both the Bullseye and ASI assessments. ASI can still report
  unaided or partial condition results when aided data is incomplete.

**Preview when measures are selected**

As soon as patient, audiogram, and REM are chosen, the Viewer loads a **measurement preview** (no score yet):

- **Audiogram** chart and a **REM measurements** table (NAL targets, actual REIG, REUG/REAG when available).
- A clear **issues** list when something is missing—for example, no NAL-NL2 targets at 65 dB SPL in the selected or prior REM sessions.
- **Compute score** stays disabled until the data is complete enough to run the algorithm.

This is intentional: a missing target block is a **data gap**, not a system failure. You can still review what was captured and see what is needed before re-running REM or choosing another session.

**When compute cannot run**

If you click **Compute score** and targets are still missing, the API returns an explanation (same text as in the issues list). The preview table **remains visible**; only the bullseye chart and per-frequency calculations are omitted until a successful compute.

**Target fallback (standard workflow, Quiver rule)**

If the selected REMS row has aided curves but **no** stored `targetGains` (NAL REIG targets—already level-selected at ingest), Quiver may merge targets from the **most recent prior REM** for that ear on or after the audiogram date. If no targets exist anywhere, a score cannot be computed—targets are **not** recomputed from the audiogram in v1. Preview still shows any actual REIG and audiogram data available.

When the selected REM shares a **visit** with other REMS rows, the Viewer/API may include **sibling REM measures** from the same Noah session so both ears can score together (engineering doc).

**Known limitation (standard + ingest)**

Unaided measurements may use a **different stimulus level** than aided (e.g. 70 dB pink noise vs 65 dB speech-shaped). REIG derivation still uses measured unaided gain; cross-level mismatch can affect accuracy. See [NOAH clinical measures](./noah-clinical-measures.md#62-rems) §6.2 REMS.

**Ear side**

Prefer explicit ear labels in REM data. When missing, vendor-specific ordering assumptions may apply—documented under engineering “Known gaps.”

---

## Proprietary vs standard summary

| Concept                       | Classification            | Notes                                                                                            |
| ----------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------ |
| REIG definition (REAG − REUG) | **Standard**              | Industry REM practice.                                                                           |
| NAL-NL2 targets in dB gain    | **Standard**              | Stored as `TargetGain` in Noah.                                                                  |
| Verification at ~65 dB SPL    | **Standard**              | Primary conversational level.                                                                    |
| REIG delta (actual − target)  | **Standard**              | Per-frequency comparison.                                                                        |
| Frequency importance weights  | **Proprietary (Arrow)**   | Numeric table: engineering doc.                                                                  |
| Low / mid / high bands        | **Proprietary (Arrow)**   | Hz ranges in engineering doc.                                                                    |
| Over vs under band totals     | **Proprietary (Arrow)**   | Both ears pooled per band.                                                                       |
| Highlight band selection      | **Proprietary (Arrow)**   | Max total weighted error; ties → low &gt; mid &gt; high.                                         |
| Ring breakpoints              | **Proprietary (Arrow)**   | Platform setting `bullseye.defaultChart`. Catalog fallback 5, 10, 15. Scoring math is unchanged. |
| SII-based weighting           | **Proprietary (planned)** | Not in v1 code.                                                                                  |

---

## Related documentation

- [Bullseye — engineering specification](./bullseye-engineering.md) — formulas, defaults, API, tests.
- [NOAH clinical measures](./noah-clinical-measures.md) — REMS v1 fields and REIG semantics.
- [Clinical Data Repository — operations](./clinical-data-repository-operations.md) — `VERI` / `REMS` / `AUDG` measures.
