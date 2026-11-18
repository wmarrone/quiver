# Arrow Speech Index — engineering specification

Audience: engineers and analysts reproducing or validating Arrow Speech Index scores.

For clinical meaning, see [Arrow Speech Index — clinical overview](./arrow-speech-index-clinical.md).

---

## Code map

| Responsibility                     | Module                                                                                                                                                                                                                                                                                                                |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ANSI octave coefficients           | [`asiConfig.ts`](../apps/api/src/services/arrowSpeechIndex/asiConfig.ts)                                                                                                                                                                                                                                              |
| ANSI 1/3-octave coefficients       | [`asiThirdOctaveConfig.ts`](../apps/api/src/services/arrowSpeechIndex/asiThirdOctaveConfig.ts)                                                                                                                                                                                                                        |
| Band-table types + helpers         | [`asiBandConfig.ts`](../apps/api/src/services/arrowSpeechIndex/asiBandConfig.ts)                                                                                                                                                                                                                                      |
| Monaural / binaural SII engine     | [`siiEngine.ts`](../apps/api/src/services/arrowSpeechIndex/siiEngine.ts)                                                                                                                                                                                                                                              |
| Arrow importance overlay           | [`asiArrowWeighting.ts`](../apps/api/src/services/arrowSpeechIndex/asiArrowWeighting.ts)                                                                                                                                                                                                                              |
| Frequency interpolation            | [`apps/api/src/services/arrowSpeechIndex/asiInterpolation.ts`](../apps/api/src/services/arrowSpeechIndex/asiInterpolation.ts)                                                                                                                                                                                         |
| Condition orchestration + binaural | [`apps/api/src/services/arrowSpeechIndex/asiEngine.ts`](../apps/api/src/services/arrowSpeechIndex/asiEngine.ts)                                                                                                                                                                                                       |
| AUDG/REMS extract                  | [`apps/api/src/services/arrowSpeechIndex/asiMeasureExtract.ts`](../apps/api/src/services/arrowSpeechIndex/asiMeasureExtract.ts)                                                                                                                                                                                       |
| CDR load + target fallback         | [`apps/api/src/services/arrowSpeechIndex/asiComputeLoad.ts`](../apps/api/src/services/arrowSpeechIndex/asiComputeLoad.ts)                                                                                                                                                                                             |
| Diagnostics / missing data         | [`apps/api/src/services/arrowSpeechIndex/asiDiagnostics.ts`](../apps/api/src/services/arrowSpeechIndex/asiDiagnostics.ts)                                                                                                                                                                                             |
| HTTP API                           | [`apps/api/src/controllers/arrowSpeechIndexController.ts`](../apps/api/src/controllers/arrowSpeechIndexController.ts), [`apps/api/src/routes/arrowSpeechIndex.ts`](../apps/api/src/routes/arrowSpeechIndex.ts)                                                                                                        |
| Response types                     | [`packages/types/src/api/arrowSpeechIndex.ts`](../packages/types/src/api/arrowSpeechIndex.ts)                                                                                                                                                                                                                         |
| Display card (reusable)            | [`packages/core-ui/src/components/arrowSpeechIndex/`](../packages/core-ui/src/components/arrowSpeechIndex/)                                                                                                                                                                                                           |
| Count-the-dots overlay + audiogram | [`asi-count-the-dots.ts`](../packages/core-ui/src/components/arrowSpeechIndex/asi-count-the-dots.ts), [`audiogram-speech-dots.tsx`](../packages/core-ui/src/components/audiogram/audiogram-speech-dots.tsx), [`asi-audiogram-panel.tsx`](../packages/core-ui/src/components/arrowSpeechIndex/asi-audiogram-panel.tsx) |
| Bullseye Viewer/Simulator panels   | [`apps/web/src/components/bullseye/BullseyeAsiResultsPanel.tsx`](../apps/web/src/components/bullseye/BullseyeAsiResultsPanel.tsx)                                                                                                                                                                                     |

**Tests:** [`siiEngine.test.ts`](../apps/api/src/services/arrowSpeechIndex/__tests__/siiEngine.test.ts), [`asiEngine.test.ts`](../apps/api/src/services/arrowSpeechIndex/__tests__/asiEngine.test.ts), [`asiInterpolation.test.ts`](../apps/api/src/services/arrowSpeechIndex/__tests__/asiInterpolation.test.ts), [`asiSimulator.test.ts`](../apps/api/src/services/arrowSpeechIndex/__tests__/asiSimulator.test.ts), [`arrowSpeechIndexController.test.ts`](../apps/api/src/__tests__/controllers/arrowSpeechIndexController.test.ts).

---

## Primary vs secondary scores

The API returns two related numbers per condition:

| Score                            | Field              | When available                                                                                                                                                                                                                                                                                                                                               |
| -------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Arrow Speech Index (primary)** | `percent`          | **ANSI S3.5 one-third-octave procedure** (18 bands, faithful ANSI §5 masking model). Computed whenever at least one band is covered (measured or interpolated). Renormalized to covered **effective** importance weights so the headline stays 0–100 (displayed without a `%` symbol). Optional **Arrow importance overlay** (SME/config; identity default). |
| **Strict ANSI SII (secondary)**  | `strictSiiPercent` | **Octave-band procedure** only when **all six** octave centers are **measured** (no interpolation) for that ear/condition. Otherwise `null` (displayed as N/A).                                                                                                                                                                                              |

**Coverage** (`coverage`, 0–1) reports the fraction of total **effective** band-importance weight (`Σ effective I_i` over the procedure's band table, including any Arrow overlay) represented by covered bands. Shown in the UI as “Based on NN% of speech importance” when `< 1`.

Per-band **source** (`measured` | `interpolated` | `missing`) is returned in `bands[].source` and in preview `measurementSources`. Chart detail also includes `thresholdSplDb`, `speechSplDb`, and effective `importance` per band.

---

## Primary procedure: one-third-octave (18 bands)

Center frequencies (Hz): **160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000**.

Coefficients from ANSI S3.5-1997 (R2007) **Table 3** in `asiThirdOctaveConfig.ts`. **Band importance** is transcribed from Table 3 and sums to **1.0** (load-time invariant). Speech spectrum and internal noise are transcribed from reference implementations; **SME must verify** them, and band importance, against the licensed PDF. Hearing loss enters as X′ = X + T′, with T′ in dB HL. The internal-noise level X already contains the 0 dB HL reference, so this path does not use an earphone RETSPL.

### Full masking model (primary only)

Unlike the octave shortcut (`Z_i = N'_i`), the one-third-octave procedure uses the ANSI §5 equivalent-disturbance model:

```text
V_i = E'_i - 24                          // self-speech masking
B_i = max(N'_i, V_i)                     // combined noise + self-speech floor
C_i = -80 + 0.6 * (B_i + 10·log10 f_i)   // level-dependent upward-spread slope (per band)
Z_i = 10·log10( 10^0.1·N'_i + Σ_{k<i} 10^0.1·(B_k + 3.32·C_k·log10(f_i/f_k)) )
X'_i = X_i + T'_i                        // internal noise + hearing threshold in dB HL
D_i = max(Z_i, X'_i)                     // equivalent disturbance
L_i = clamp(1 - (E'_i - U_i - 10 - J_i) / 160, 0, 1)
K_i = clamp((E'_i - D_i + 15) / 30, 0, 1)
A_i = L_i * K_i
```

Implementation: `computeSelfSpeechMaskingSpectrum` + `computeEquivalentMaskingSpectrum` in `siiEngine.ts`.

### Arrow importance overlay

`applyArrowImportanceOverlay()` multiplies band importance by SME-configurable weights (default **identity**) and **renormalizes** so `Σ effectiveImportance` over the band set equals `Σ importance`. Coverage denominators use the same effective-importance basis as numerators.

---

## Secondary procedure: strict octave SII

Unchanged **6-band octave shortcut** for `strictSiiPercent`. Annex C Example C.1 anchor (~**0.504**) in `siiEngine.test.ts`.

---

## Audiogram ears that enter the index

`extractAsiMeasurements` keeps a tone point only when `isAcScoringEar` is true: stimulus `AC` on a left or right ear. Sound field, bone conduction, a binaural point, `OTHER`, and a missing stimulus stay on the chart and do not enter the index. On that ear, the extractor then skips points for which `isToneThreshold` is false, including `CouldNotTest`, `DidNotTest`, `NotMeasurable`, `Unrecognized`, and a point with no status. A gap between the remaining real thresholds still interpolates. The placeholder level is not an input to that interpolation. Scoring formulas do not change. The missing-stimulus rule is unchanged: a missing or empty stimulus is not air conduction.

Both audiogram maps then call `hearingLevelDb`. A point whose `levelUnit` is `spl` or `unknown` contributes no threshold. Absent `levelUnit` and `hl` use the raw `levelDb`. The extractors do not read `StimulusdBWeighting` from the conditions bag.

## Frequency interpolation (`asiInterpolation.ts`)

Raw AUDG `tonePoints` and REM gain curves often include non-octave test frequencies (e.g. 3 kHz, 6 kHz). Before SII, each **primary** one-third-octave center and each **strict** octave center is resolved separately:

1. **Measured** — exact match (within 1 Hz), or nearest measured point within **6% relative frequency tolerance** (`ASI_FREQUENCY_MATCH_TOLERANCE`) when the target is inside the tested range **or** when snapping to the outermost measured point (e.g. 3000 Hz test → 3150 Hz center; 6000 Hz → 6300 Hz).
2. **Interpolated** — log-frequency linear interpolation between bracketing measured points (in tested range only).
3. **Missing** — target frequency outside the tested range beyond the near-neighbor tolerance; **no extrapolation**.

Thresholds are interpolated in **dB HL**; REIG values are interpolated in **dB** after building a per-frequency REIG curve from REM I/O.

### Renormalization

For covered bands only:

```text
coverage = Σ effective I_i (covered) / Σ effective I_i (full band table, after overlay)
rawSii   = Σ effective I_i · A_i   (covered bands)
ASI      = rawSii / Σ effective I_i (covered)
```

Strict SII uses the same ANSI formulas but requires all six bands with `source === 'measured'` and sums without renormalization.

Aided coverage counts a band only when **both** audiogram threshold and REIG are non-missing (measured or interpolated).

---

## Worked example: 3 kHz notch

Audiogram (left AC): flat 20–25 dB HL at octaves except **70 dB HL at 3000 Hz** (notch).

| Procedure                | 3150 Hz band                         | Effect                                                    |
| ------------------------ | ------------------------------------ | --------------------------------------------------------- |
| **Primary (1/3-octave)** | **Measured** from 3000 Hz test point | Notch reduces audibility at 3150 Hz band directly         |
| **Strict (octave)**      | 4000 Hz measured at 25 dB HL         | Notch ignored — 3 kHz does not affect 4 kHz octave center |

Result: **primary Arrow Speech Index differs from strict octave SII** for the same ear — the 3150 Hz band audibility is reduced by the notch while the strict 4 kHz octave center remains unaffected.

---

## Count-the-dots visualization

Classic SII “count the dots” maps ~100 dots across bands proportional to **effective** importance. Per better-ear band, dots are distributed uniformly in **dB SPL** over `[E_i - 15, E_i + 15]` (the ANSI 30 dB audibility range for that band's normal-effort speech level), then plotted on the audiogram at `(E_i ± 15) − X_i`. A dot is **audible** when its speech level is at or above the band's **effective (masked) disturbance** `D_i`. `D_i` is the engine disturbance, the greater of the masking level and internal noise plus the hearing level. The audibility factor recovers that disturbance only while it is not clamped; a fully inaudible band still keeps the engine disturbance. This makes each band's audible-dot fraction equal its audibility and the total audible fraction equal the binaural ASI headline. The dashed better-ear curve is drawn at `D_i − X_i` (dB HL). That level equals the better ear's hearing threshold when masking is not limiting, and it is never softer than that threshold. The better ear per band is the ear with **higher audibility** (tie: lower effective threshold), matching engine glimpsing.

**Note:** This is **not** the static Mueller-Killion printed template. Dot placement and audibility are derived from the patient's computed SII bands and thresholds per condition (see clinical doc for the printed-shortcut distinction).

### Plot-floor clamping (−10 dB HL pile-up)

Dot levels are generated in **dB SPL** and converted to plot dB HL via `levelDbHl = levelSpl − X_i`, where `X_i` is the band's internal-noise level. The audiogram Y-domain is `AUDIOGRAM_DB_HL_DOMAIN = [-10, 120]`. A coordinate outside that domain is still returned with `offScale: true`, and the drawn Y is clamped with `clampAudiogramDbHl()` ([`audg-data.ts`](../packages/core-ui/src/components/audiogram/audg-data.ts)) in [`audiogram-speech-dots.tsx`](../packages/core-ui/src/components/audiogram/audiogram-speech-dots.tsx). QVR-192 owns any later change to how those off-scale dots are drawn.

Negative dB HL is legitimate (dB HL is referenced to the normal-hearing threshold, `0 dB HL`, so values below it are simply better-than-average / very quiet). The clamp is **display-only**: audibility (`audible: levelSpl >= D_i`) is evaluated in dB SPL before the HL conversion, so the audible-dot fraction and its correspondence to the binaural ASI are unaffected — only the cosmetic vertical position of sub-floor dots changes. We intentionally do **not** drop sub-floor dots (that would bias the audible fraction) or extend the axis (that would break the standard audiogram range).

Implementation:

- **Dot generation:** the API pre-computes per-condition, per-band count-the-dots overlay coordinates in dB HL (`plotCoordinates`). Each dot is `(E ± 15) − X` and the dashed curve is `D − X`. `buildCountTheDots()` in core-ui projects those server coordinates directly onto the overlay, and the browser holds no offset table. A missing aided gain band is withheld rather than falling back to the unaided threshold. Coordinates outside `AUDIOGRAM_DB_HL_DOMAIN` carry `offScale: true` for QVR-192, which owns any future rendering change without introducing a new marker design here.
- **Chart feature:** `AudiogramChart` accepts optional `speechDots` and `speechThresholdCurve` props; dots render in-coordinate via [`audiogram-speech-dots.tsx`](../packages/core-ui/src/components/audiogram/audiogram-speech-dots.tsx) — no manual margin math.
- **ASI panel:** [`AsiAudiogramPanel`](../packages/core-ui/src/components/arrowSpeechIndex/asi-audiogram-panel.tsx) shows **three charts** (unaided, aided-to-target, actual-aided) on the dB HL audiogram, passing each condition its own threshold series plus that condition's server-computed dB HL speech-dot coordinates.
- **SPL conversion gate:** production Arrow Speech Index extraction does not consume a point converted from SPL until that residual is accepted or QVR-107 lands. That gate is the SPL-to-HL conversion. The score itself adds the hearing level, already in dB HL, to internal noise and does not apply an earphone RETSPL. This page does not list speech, noise, or importance values. Those columns in `asiThirdOctaveConfig.ts` still need an expert check against the licensed S3.5 document, and that check is QVR-107.

---

## Worked example: partial audiogram

Audiogram (left AC): 250–3000 Hz and 6000 Hz measured; **no 4000 or 8000 Hz** test points.

| Band        | Source       | Notes                                |
| ----------- | ------------ | ------------------------------------ |
| 250–2000 Hz | measured     | Direct octave matches                |
| 4000 Hz     | interpolated | From 3000 + 6000 Hz on log-freq axis |
| 8000 Hz     | missing      | Above highest test frequency         |

- **Strict ANSI SII:** `null` (N/A) — not all six centers measured.
- **Arrow Speech Index:** computed on 17 covered bands; `coverage ≈ 0.982` (missing 8000 Hz importance **0.0185**); headline renormalized to 0–100.
- **Diagnostics:** no primary `partial_frequency` notice for routine 4000 Hz interpolation; strict-path notice still lists estimated/missing octave centers. A primary notice fires only for **in-range gaps** (missing bands strictly between lowest and highest covered centers).

---

## ANSI S3.5-1997 (R2007) procedure (octave band)

### Bands and coefficients

Octave center frequencies: **250, 500, 1000, 2000, 4000, 8000 Hz**.

Band importance `I_i` (average speech): see `SII_OCTAVE_BAND_IMPORTANCE` in `asiConfig.ts`.

Speech spectrum at **normal vocal effort**: `SII_OCTAVE_SPEECH_NORMAL`.

Reference internal noise `X_i`: `SII_OCTAVE_INTERNAL_NOISE`. Hearing threshold `T'` is the audiometric level in dB HL. There is no RETSPL step.

Default noise when absent: **-50 dB SPL** (ANSI §4.2).

### Monaural SII (`computeMonauralSii`)

Per band (octave procedure, ANSI §4.3.1):

```text
Z_i = N'_i                           // noise level; no spread-of-masking across bands
X'_i = X_i + T'_i                    // internal noise + hearing threshold in dB HL
D_i = max(Z_i, X'_i)                 // equivalent disturbance
L_i = clamp(1 - (E'_i - U_i - 10 - J_i) / 160, 0, 1)
K_i = clamp((E'_i - D_i + 15) / 30, 0, 1)
A_i = L_i * K_i
SII = Σ I_i * A_i
```

Validation anchor: **Annex C Example C.1** — SII ≈ **0.504** with speech `[50,40,40,30,20,0]`, noise `[70,65,45,25,1,-15]`, threshold `[0,0,0,0,0,0]` (`siiEngine.test.ts`).

### Condition mapping

| Condition           | Threshold input | Insertion gain                         |
| ------------------- | --------------- | -------------------------------------- |
| Unaided             | AUDG dB HL      | 0                                      |
| Aided to NAL target | Same            | Stored NAL REIG target (`targetGains`) |
| Actual aided        | Same            | Measured REIG from REM                 |

Hearing level added to internal noise per band: `HL − REIG`. Gain is 0 when the condition is unaided.

---

## Binaural combination

**Better-ear glimpsing:**

```text
A_i,binaural = max(A_i,left, A_i,right)
SII_binaural = Σ I_i * A_i,binaural
```

When only one ear has data, the binaural headline equals that ear's monaural SII.

---

## API

Base path: **`/api/arrow-speech-index`**

### `POST /api/arrow-speech-index/compute`

| Requirement | Detail                                              |
| ----------- | --------------------------------------------------- |
| Feature     | `bullseye.viewer`                                   |
| PHI         | `principal.canAccessPhi === true`                   |
| Body        | `patientSlug`, `audgMeasureSlug`, `remsMeasureSlug` |

Returns `ArrowSpeechIndexComputeResponse` with all three conditions. Requires audiogram
(`canCompute === true`). The Bullseye preview records the shared `FITTING_DATA_VIEWED` audit event;
ASI compute does not write a duplicate event.

422 when audiogram missing.

### `POST /api/arrow-speech-index/simulate`

| Requirement | Detail                                                         |
| ----------- | -------------------------------------------------------------- |
| Feature     | `bullseye.simulator`                                           |
| PHI         | Not required; the request contains manual, non-CDR inputs      |
| Body        | `measurements.{audiogram,targetRem,actualRem}` ear × frequency |

Manual maps are resolved onto the primary third-octave and strict octave grids using the same
in-range interpolation rules as CDR inputs.

---

## REM extract

Reuses Bullseye REM helpers from [`remTargetSpl.ts`](../apps/api/src/cdr/adapters/suno/remTargetSpl.ts):

- `resolveRemsForBullseye` at **65 dB SPL**
- Target fallback from prior REM session (same rules as Bullseye)
- No NAL recompute from audiogram

---

## Feature flag

- Viewer access: **`bullseye.viewer`**
- Simulator access: **`bullseye.simulator`**
- The former `arrow-speech-index.viewer` key and standalone route/nav were retired by
  `1745645100037-RetireArrowSpeechIndexFeature.ts`.
- ASI is rendered inside the Bullseye Viewer and Simulator. The Viewer uses one compute action and
  runs each engine independently when its inputs are sufficient, including unaided-only ASI when
  Bullseye cannot score. The Simulator invokes both engines in one debounced update cycle.

---

## Related documentation

- [Arrow Speech Index — clinical overview](./arrow-speech-index-clinical.md)
- [Bullseye — engineering specification](./bullseye-engineering.md)
- [NOAH clinical measures](./noah-clinical-measures.md)
