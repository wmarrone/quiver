# Arrow Speech Index — clinical overview

Audience: clinicians, product, and data consumers who need to understand what the Arrow Speech Index means—not how it is implemented.

For formulas, defaults, code paths, and reproduction steps, see [Arrow Speech Index — engineering specification](./arrow-speech-index-engineering.md).

---

## Purpose

**Arrow Speech Index** turns audiometric and real-ear data into a **0–100 index of how much speech information a patient can access** (shown as a plain number, not a percent). It uses the same core audibility model as **ANSI S3.5-1997 (R2007) Speech Intelligibility Index (SII)**, but adds clinical robustness when audiograms or REM curves are incomplete at standard octave centers.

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

| What you see                             | Meaning                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Arrow Speech Index (large headline)**  | Primary counseling number using **one-third-octave bands** (18 centers). Captures inter-octave detail (e.g. a 3 kHz notch maps to the 3150 Hz band). Uses measured thresholds where available and **estimates** missing centers from adjacent test frequencies. Renormalized to 0–100 and displayed **without a `%` symbol**. |
| **Strict ANSI SII (secondary, smaller)** | Reference **octave-band** SII per ANSI S3.5-1997 (R2007) with no estimation. Shown only when all six octave bands (250 Hz–8 kHz) are **directly measured**. Otherwise **N/A**.                                                                                                                                                |
| **Speech importance coverage**           | Genuine **percentage** of the procedure's total band-importance weight backed by measured or estimated data.                                                                                                                                                                                                                  |

When the audiogram has **genuine gaps within the tested frequency range** (or strict ANSI SII cannot be computed), an **informational notice** explains what is missing. Routine inter-octave estimation and bands below the audiometric test floor do **not** trigger this notice — per-band basis and the coverage indicator carry that transparency instead.

Per-ear detail shows each **one-third-octave band** as **Measured**, **Estimated**, or **Missing** so you can see why the two numbers differ.

---

## Audiogram + count-the-dots overlay

The ASI section within Bullseye shows the patient's **audiogram** (both ears) with a
**count-the-dots** speech-audibility overlay for **each of the three conditions**:

- **Green dots** = audible speech energy (level in the band's speech range at or above the better-ear effective threshold)
- **Gray dots** = inaudible / masked speech energy
- **Dashed line** = better-ear effective threshold used for audibility (ear with higher band audibility per frequency). It is never softer than that ear's hearing threshold, and it equals the threshold when masking is not what limits audibility.
- The **audible fraction** of dots visually corresponds to that condition's **binaural** Arrow Speech Index score

This is a classic SII teaching visualization — it connects the abstract index value to the audiogram picture.

Sound-field thresholds can appear on the chart and are not part of the Arrow Speech Index.

The speech-audibility charts stay on the dB HL audiogram. On every condition chart the red and blue O/X marks are the patient's actual audiogram air-conduction thresholds; the aided-to-target and actual-aided charts additionally draw gray marks that simulate those thresholds with that condition's hearing-aid assistance, and the legend labels them as simulated. A missing aided gain band is withheld rather than drawn at the unaided threshold. Points recorded in dB SPL that match a supported conversion source (device values, ANSI/ASA S3.6-2025 for headphone or insert air conduction, or ISO 389-7:2019 for sound field) plot on the clinical dB HL chart at their stored converted hearing level with their source named; bone conduction and any SPL point missing a supported lookup key, or carrying an unrecognized level unit, remain dB SPL and stay off the dB HL chart and out of the score. Production Arrow Speech Index scoring keeps a point converted from dB SPL withheld until that conversion is accepted for the index. The score uses the hearing level directly and does not apply an earphone correction. The chart caption and the info control on the ASI audiogram panel state these rules.

### How this differs from the printed count-the-dots chart

ANSI S3.5 defines the **math and band-importance tables** for the Speech Intelligibility Index — not a fixed picture of dots. The familiar **printed count-the-dots chart** (Mueller-Killion) is a clinical **shortcut**: 100 fixed dots, each worth about 1%, laid out for an average conversational speech spectrum (~55–60 dB SPL).

Quiver's overlay is **computed live** from the patient's SII bands and actual thresholds for each condition. Dots are distributed by band importance over each band's **ANSI speech range** (±15 dB around the normal-effort speech level in that band); placement and audibility are **data-driven**, so the chart may look different from the static printed template while still approximating the binaural Arrow Speech Index. An info control on the ASI audiogram panel explains this distinction to clinicians.

### Why some dots sit on the top (−10 dB HL) line

You will often see a row of (usually gray) dots resting on the **−10 dB HL** line at the top of the chart, especially in the **high frequencies** (4–8 kHz). This is expected and not an error:

- **Negative dB HL is real, not "negative sound."** dB HL is a _relative_ scale where **0 dB HL is the average normal-hearing threshold** at each frequency. A negative value simply means "quieter than the average normal threshold" — the same reason a healthy audiogram can plot at −5 or −10.
- **Speech has very little energy up high.** The normal-effort speech spectrum level is only a few dB SPL at 4–8 kHz, so the **soft end** of a band's ±15 dB speech range converts to a _negative_ dB HL (e.g. the quietest 8 kHz speech dots compute to roughly −15 to −17 dB HL).
- **The audiogram only plots down to −10 dB HL.** Dots whose computed level falls below the plot's top edge are **pinned to the −10 line** so they remain visible, which is why they stack up rather than scatter above the grid.
- **This does not affect the score.** Audibility (green vs gray) is decided in dB SPL _before_ the dB HL conversion, so the audible-dot fraction still tracks the binaural Arrow Speech Index — only the cosmetic vertical position of the softest dots is affected.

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

- **Cross-level stimulus mismatch:** unaided and aided REM curves may use different presentation levels (documented in [NOAH clinical measures](./noah-clinical-measures.md#62-rems) §6.2). Scores may be affected; v1 does not normalize across levels.
- **Primary procedure:** ANSI one-third-octave bands with the **faithful ANSI §5 masking model** (self-speech masking, level-dependent spread slope, equivalent masking accumulation); **strict reference:** octave-band shortcut. Band importance matches ANSI Table 3 (sums to 1). The index uses the hearing level directly and does not apply an earphone RETSPL correction. SME should verify speech level, internal noise, and importance against licensed ANSI S3.5-1997 (R2007) tables.
- **No extrapolation:** frequencies outside the tested audiogram range are not estimated beyond a tight near-neighbor tolerance (e.g. a 3 kHz test point may resolve the adjacent 3150 Hz band); they otherwise reduce coverage instead.

---

## Related documentation

- [Arrow Speech Index — engineering specification](./arrow-speech-index-engineering.md)
- [Bullseye — clinical overview](./bullseye-clinical.md) — complementary REM fit metric
- FEAT-28 Care Report — planned counseling surface that will consume Arrow Speech Index
