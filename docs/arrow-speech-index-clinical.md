# Arrow Speech Index — clinical overview

Audience: clinicians, product, and data consumers who need to understand what the Arrow Speech Index means—not how it is implemented.

For formulas, defaults, code paths, and reproduction steps, see [Arrow Speech Index — engineering specification](./arrow-speech-index-engineering.md).

---

## Purpose

**Arrow Speech Index** turns audiometric and real-ear data into a **0–100% measure of how much speech information a patient can access**. It uses the same core audibility model as **ANSI S3.5-2007 Speech Intelligibility Index (SII)**, but adds clinical robustness when audiograms or REM curves are incomplete at standard octave centers.

It complements **Bullseye** (REM fit quality): Bullseye answers _how close the fit is to prescription_; Arrow Speech Index answers _how much speech the patient can actually hear_.

Three conditions are reported:

| Condition               | Meaning                                                                 |
| ----------------------- | ----------------------------------------------------------------------- |
| **Unaided**             | Speech audibility from the audiogram alone (no amplification).          |
| **Aided to NAL target** | Audiogram plus the **stored NAL-NL2 REIG target** from the REM session. |
| **Actual aided**        | Audiogram plus **measured REIG** from the REM session.                  |

Each condition shows a **binaural headline Arrow Speech Index** with **left and right per-ear** scores available underneath.

---

## Primary vs strict ANSI SII

| What you see                              | Meaning                                                                                                                                                                                                                                                                                 |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Arrow Speech Index (large headline %)** | Primary counseling number using **one-third-octave bands** (18 centers). Captures inter-octave detail (e.g. a 3 kHz notch maps to the 3150 Hz band). Uses measured thresholds where available and **estimates** missing centers from adjacent test frequencies. Renormalized to 0–100%. |
| **Strict ANSI SII (secondary, smaller)**  | Reference **octave-band** SII per ANSI S3.5-2007 with no estimation. Shown only when all six octave bands (250 Hz–8 kHz) are **directly measured**. Otherwise **N/A**.                                                                                                                  |
| **Speech importance coverage**            | Fraction of the procedure's total band-importance weight backed by measured or estimated data.                                                                                                                                                                                          |

When the audiogram is incomplete, a **warning** explains which frequencies were estimated or missing and that strict ANSI SII is not available.

Per-ear detail shows each **one-third-octave band** as **Measured**, **Estimated**, or **Missing** so you can see why the two numbers differ.

---

## Audiogram + count-the-dots overlay

The ASI page shows the patient's **audiogram** (both ears, same as Bullseye) with a **count-the-dots** speech-audibility overlay for **each of the three conditions**:

- **Green dots** = audible speech energy (above the better-ear effective threshold)
- **Gray dots** = inaudible / masked speech energy
- **Dashed line** = better-ear effective threshold used for audibility
- The **audible fraction** of dots visually corresponds to that condition's **binaural** Arrow Speech Index score

This is a classic SII teaching visualization — it connects the abstract index value to the audiogram picture.

### How this differs from the printed count-the-dots chart

ANSI S3.5 defines the **math and band-importance tables** for the Speech Intelligibility Index — not a fixed picture of dots. The familiar **printed count-the-dots chart** (Mueller-Killion) is a clinical **shortcut**: 100 fixed dots, each worth about 1%, laid out for an average conversational speech spectrum (~55–60 dB SPL).

Quiver's overlay is **computed live** from the patient's SII bands and actual thresholds for each condition. Dot placement and audibility are **data-driven**, so the chart may look different from the static printed template while still approximating the binaural Arrow Speech Index. An info control on the ASI audiogram panel explains this distinction to clinicians.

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
- **Primary procedure:** ANSI one-third-octave bands with full masking model; **strict reference:** octave-band procedure. SME should confirm coefficients against licensed ANSI S3.5-2007 tables.
- **No extrapolation:** frequencies outside the tested audiogram range are not estimated; they reduce coverage instead.

---

## Related documentation

- [Arrow Speech Index — engineering specification](./arrow-speech-index-engineering.md)
- [Bullseye — clinical overview](./bullseye-clinical.md) — complementary REM fit metric
- FEAT-28 Care Report — planned counseling surface that will consume Arrow Speech Index
