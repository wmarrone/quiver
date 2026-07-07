# Arrow Speech Index — clinical overview

Audience: clinicians, product, and data consumers who need to understand what the Arrow Speech Index means—not how it is implemented.

For formulas, defaults, code paths, and reproduction steps, see [Arrow Speech Index — engineering specification](./arrow-speech-index-engineering.md).

---

## Purpose

**Arrow Speech Index** turns audiometric and real-ear data into an **ANSI S3.5-2007 Speech Intelligibility Index (SII)** score—a 0–100% measure of how much speech information a patient can access. It complements **Bullseye** (REM fit quality): Bullseye answers _how close the fit is to prescription_; Arrow Speech Index answers _how much speech the patient can actually hear_.

Three conditions are reported:

| Condition               | Meaning                                                                 |
| ----------------------- | ----------------------------------------------------------------------- |
| **Unaided**             | Speech audibility from the audiogram alone (no amplification).          |
| **Aided to NAL target** | Audiogram plus the **stored NAL-NL2 REIG target** from the REM session. |
| **Actual aided**        | Audiogram plus **measured REIG** from the REM session.                  |

Each condition shows a **binaural headline percentage** with **left and right per-ear** scores available underneath.

---

## Data requirements

- **Unaided:** requires an **AUDG** (audiogram) measure.
- **Aided conditions:** require **REMS** with NAL-NL2 targets (aided-to-target) and/or measured aided REIG (actual-aided).
- Absence of REM data **does not hide** the unaided score—aided conditions show a clear "data needed" state instead.

NAL targets are read from stored REM data only (same as Bullseye)—targets are **not** recomputed from the audiogram in v1.

---

## Binaural headline

The binaural headline uses the **better-ear glimpsing** method: at each frequency band, the algorithm takes the higher audibility between ears, then sums weighted by the band importance function. This mimics binaural listening / glimpsing.

Per-ear scores are always shown regardless of the binaural headline.

---

## Known limitations

- **Cross-level stimulus mismatch:** unaided and aided REM curves may use different presentation levels (documented in [Noah / Suno data fidelity](./noah-suno-data-fidelity.md) §3.4). Scores may be affected; v1 does not normalize across levels.
- **Octave-band procedure** at normal vocal effort speech spectrum—SME should confirm against licensed ANSI S3.5-2007 tables.

---

## Related documentation

- [Arrow Speech Index — engineering specification](./arrow-speech-index-engineering.md)
- [Bullseye — clinical overview](./bullseye-clinical.md) — complementary REM fit metric
- FEAT-28 Care Report — planned counseling surface that will consume Arrow Speech Index
