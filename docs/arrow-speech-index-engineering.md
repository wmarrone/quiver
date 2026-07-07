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
| Provider viewer                    | [`apps/web/src/components/arrowSpeechIndex/ArrowSpeechIndexView.tsx`](../apps/web/src/components/arrowSpeechIndex/ArrowSpeechIndexView.tsx)                                                                                                                                                                           |

**Tests:** [`siiEngine.test.ts`](../apps/api/src/services/arrowSpeechIndex/__tests__/siiEngine.test.ts), [`asiEngine.test.ts`](../apps/api/src/services/arrowSpeechIndex/__tests__/asiEngine.test.ts), [`asiInterpolation.test.ts`](../apps/api/src/services/arrowSpeechIndex/__tests__/asiInterpolation.test.ts), [`arrowSpeechIndexController.test.ts`](../apps/api/src/__tests__/controllers/arrowSpeechIndexController.test.ts).

---

## Primary vs secondary scores

The API returns two related numbers per condition:

| Score                            | Field              | When available                                                                                                                                                                                                                                                                                     |
| -------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Arrow Speech Index (primary)** | `percent`          | **ANSI S3.5 one-third-octave procedure** (18 bands, full masking model). Computed whenever at least one band is covered (measured or interpolated). Renormalized to covered importance weights so the headline stays 0–100%. Optional **Arrow importance overlay** (SME/config; identity default). |
| **Strict ANSI SII (secondary)**  | `strictSiiPercent` | **Octave-band procedure** only when **all six** octave centers are **measured** (no interpolation) for that ear/condition. Otherwise `null` (displayed as N/A).                                                                                                                                    |

**Coverage** (`coverage`, 0–1) reports the fraction of total table band-importance weight (`Σ I_i` over the procedure's band table) represented by covered bands. Shown in the UI as “Based on NN% of speech importance” when `< 1`.

Per-band **source** (`measured` | `interpolated` | `missing`) is returned in `bands[].source` and in preview `measurementSources`. Chart detail also includes `thresholdSplDb`, `speechSplDb`, and effective `importance` per band.

---

## Primary procedure: one-third-octave (18 bands)

Center frequencies (Hz): **160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000**.

Coefficients from ANSI S3.5-2007 **Table 3** in `asiThirdOctaveConfig.ts` (SME must verify against licensed PDF).

### Full masking model (primary only)

Unlike the octave shortcut (`Z_i = N'_i`), the one-third-octave procedure uses:

```text
V_i = self-speech masking spectrum (with upward spread)
Z_i = equivalent masking spectrum = max(noise, V, spread from lower bands)
D_i = max(Z_i, X_i + T'_i)
A_i = L_i * K_i   (same level-distortion and audibility factor as octave)
```

Spread-of-masking slope: **25 dB per band step** (`SII_UPWARD_SPREAD_SLOPE_DB`).

### Arrow importance overlay

`applyArrowImportanceOverlay()` multiplies band importance by SME-configurable weights (default **identity**). Overlay is config-only in v1 — no user-facing controls.

---

## Secondary procedure: strict octave SII

Unchanged **6-band octave shortcut** for `strictSiiPercent`. Annex C Example C.1 anchor (~**0.504**) in `siiEngine.test.ts`.

---

## Frequency interpolation (`asiInterpolation.ts`)

Raw AUDG `tonePoints` and REM gain curves often include non-octave test frequencies (e.g. 3 kHz, 6 kHz). Before SII, each **primary** one-third-octave center and each **strict** octave center is resolved separately:

1. **Measured** — exact match, within 1 Hz, or nearest point within 15% relative frequency tolerance (same rule as Bullseye REM mapping).
2. **Interpolated** — log-frequency linear interpolation between bracketing measured points (in tested range only).
3. **Missing** — target frequency outside the tested range; **no extrapolation**.

Thresholds are interpolated in **dB HL**; REIG values are interpolated in **dB** after building a per-frequency REIG curve from REM I/O.

### Renormalization

For covered bands only:

```text
coverage = Σ I_i (covered) / Σ I_i (full band table)
rawSii   = Σ I_i · A_i   (covered bands)
ASI      = rawSii / Σ I_i (covered effective importance)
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

Result: **primary Arrow Speech Index < strict octave SII** for the same ear.

---

## Count-the-dots visualization

Classic SII “count the dots” maps ~100 dots across bands proportional to importance. Dots are spread across the SII 30 dB speech range per band; a dot is **audible** when its level (dB SPL) is above the better-ear effective threshold for that band. The audible fraction approximates the binaural ASI score.

**Note:** This is **not** the static Mueller-Killion printed template. Dot placement and audibility are derived from the patient's computed SII bands and thresholds per condition (see clinical doc for the printed-shortcut distinction).

Implementation:

- **Dot generation:** `buildCountTheDots()` in core-ui (better-ear band merge per frequency).
- **Chart feature:** `AudiogramChart` accepts optional `speechDots` and `speechThresholdCurve` props; dots render in-coordinate via Recharts `<Customized>` ([`audiogram-speech-dots.tsx`](../packages/core-ui/src/components/audiogram/audiogram-speech-dots.tsx)) — no manual margin math.
- **ASI panel:** [`AsiAudiogramPanel`](../packages/core-ui/src/components/arrowSpeechIndex/asi-audiogram-panel.tsx) shows **three charts** (unaided, aided-to-target, actual-aided), each with the standard both-ears audiogram plus that condition's better-ear dots. Threshold symbols come from patient-detail **AUDG**; per-band audibility from the compute response.

---

## Worked example: partial audiogram

Audiogram (left AC): 250–3000 Hz and 6000 Hz measured; **no 4000 or 8000 Hz** test points.

| Band        | Source       | Notes                                |
| ----------- | ------------ | ------------------------------------ |
| 250–2000 Hz | measured     | Direct octave matches                |
| 4000 Hz     | interpolated | From 3000 + 6000 Hz on log-freq axis |
| 8000 Hz     | missing      | Above highest test frequency         |

- **Strict ANSI SII:** `null` (N/A) — not all six centers measured.
- **Arrow Speech Index:** computed on five covered bands; `coverage ≈ 0.945` (missing 8000 Hz importance 0.0549); headline renormalized to 0–100%.
- **Diagnostics:** `partial_frequency` warning listing estimated and missing bands.

---

## ANSI S3.5-2007 procedure (octave band)

### Bands and coefficients

Octave center frequencies: **250, 500, 1000, 2000, 4000, 8000 Hz**.

Band importance `I_i` (average speech): see `SII_OCTAVE_BAND_IMPORTANCE` in `asiConfig.ts`.

Speech spectrum at **normal vocal effort**: `SII_OCTAVE_SPEECH_NORMAL`.

Reference internal noise `X_i`: `SII_OCTAVE_INTERNAL_NOISE`.

RETSPL for HL→SPL threshold conversion: `SII_RETSPL_DB`.

Default noise when absent: **-50 dB SPL** (ANSI §4.2).

### Monaural SII (`computeMonauralSii`)

Per band (octave procedure, ANSI §4.3.1):

```text
Z_i = N'_i                           // noise level; no spread-of-masking across bands
X'_i = X_i + T'_i                    // internal noise + equivalent threshold SPL
D_i = max(Z_i, X'_i)                 // equivalent disturbance
L_i = clamp(1 - (E'_i - U_i - 10 - J_i) / 160, 0, 1)
K_i = clamp((E'_i - D_i + 15) / 30, 0, 1)
A_i = L_i * K_i
SII = Σ I_i * A_i
```

Validation anchor: **Annex C Example C.1** — SII ≈ **0.504** with speech `[50,40,40,30,20,0]`, noise `[70,65,45,25,1,-15]`, threshold `[0,0,0,0,0,0]` (`siiEngine.test.ts`).

### Condition mapping

| Condition           | Threshold input             | Insertion gain                         |
| ------------------- | --------------------------- | -------------------------------------- |
| Unaided             | AUDG dB HL → SPL via RETSPL | 0                                      |
| Aided to NAL target | Same                        | Stored NAL REIG target (`targetGains`) |
| Actual aided        | Same                        | Measured REIG from REM                 |

Effective threshold SPL per band: `RETSPL + HL - REIG`.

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

### `POST /api/arrow-speech-index/preview`

| Requirement | Detail                                              |
| ----------- | --------------------------------------------------- |
| Feature     | `arrow-speech-index.viewer`                         |
| PHI         | `principal.canAccessPhi === true`                   |
| Body        | `patientSlug`, `audgMeasureSlug`, `remsMeasureSlug` |

Returns preview diagnostics without full condition scores. Writes audit event `ARROW_SPEECH_INDEX_VIEWED`.

### `POST /api/arrow-speech-index/compute`

Same gates as preview. Returns `ArrowSpeechIndexComputeResponse` with all three conditions. Requires audiogram (`canCompute === true`).

422 when audiogram missing.

---

## REM extract

Reuses Bullseye REM helpers from [`remTargetSpl.ts`](../apps/api/src/cdr/adapters/suno/remTargetSpl.ts):

- `resolveRemsForBullseye` at **65 dB SPL**
- Target fallback from prior REM session (same rules as Bullseye)
- No NAL recompute from audiogram

---

## Feature flag

- Key: **`arrow-speech-index.viewer`**
- Migration: `1745645100036-ArrowSpeechIndexViewerFeature.ts`
- Defaults: practice manager, provider, PCC on org types 2 and 3

---

## Related documentation

- [Arrow Speech Index — clinical overview](./arrow-speech-index-clinical.md)
- [Bullseye — engineering specification](./bullseye-engineering.md)
- [Noah / Suno data fidelity](./noah-suno-data-fidelity.md)
