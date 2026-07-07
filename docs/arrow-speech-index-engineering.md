# Arrow Speech Index — engineering specification

Audience: engineers and analysts reproducing or validating Arrow Speech Index scores.

For clinical meaning, see [Arrow Speech Index — clinical overview](./arrow-speech-index-clinical.md).

---

## Code map

| Responsibility                     | Module                                                                                                                                                                                                         |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ANSI SII coefficients              | [`apps/api/src/services/arrowSpeechIndex/asiConfig.ts`](../apps/api/src/services/arrowSpeechIndex/asiConfig.ts)                                                                                                |
| Monaural SII engine                | [`apps/api/src/services/arrowSpeechIndex/siiEngine.ts`](../apps/api/src/services/arrowSpeechIndex/siiEngine.ts)                                                                                                |
| Condition orchestration + binaural | [`apps/api/src/services/arrowSpeechIndex/asiEngine.ts`](../apps/api/src/services/arrowSpeechIndex/asiEngine.ts)                                                                                                |
| AUDG/REMS extract                  | [`apps/api/src/services/arrowSpeechIndex/asiMeasureExtract.ts`](../apps/api/src/services/arrowSpeechIndex/asiMeasureExtract.ts)                                                                                |
| CDR load + target fallback         | [`apps/api/src/services/arrowSpeechIndex/asiComputeLoad.ts`](../apps/api/src/services/arrowSpeechIndex/asiComputeLoad.ts)                                                                                      |
| Diagnostics / missing data         | [`apps/api/src/services/arrowSpeechIndex/asiDiagnostics.ts`](../apps/api/src/services/arrowSpeechIndex/asiDiagnostics.ts)                                                                                      |
| HTTP API                           | [`apps/api/src/controllers/arrowSpeechIndexController.ts`](../apps/api/src/controllers/arrowSpeechIndexController.ts), [`apps/api/src/routes/arrowSpeechIndex.ts`](../apps/api/src/routes/arrowSpeechIndex.ts) |
| Response types                     | [`packages/types/src/api/arrowSpeechIndex.ts`](../packages/types/src/api/arrowSpeechIndex.ts)                                                                                                                  |
| Display card (reusable)            | [`packages/core-ui/src/components/arrowSpeechIndex/`](../packages/core-ui/src/components/arrowSpeechIndex/)                                                                                                    |
| Provider viewer                    | [`apps/web/src/components/arrowSpeechIndex/ArrowSpeechIndexView.tsx`](../apps/web/src/components/arrowSpeechIndex/ArrowSpeechIndexView.tsx)                                                                    |

**Tests:** [`siiEngine.test.ts`](../apps/api/src/services/arrowSpeechIndex/__tests__/siiEngine.test.ts), [`asiEngine.test.ts`](../apps/api/src/services/arrowSpeechIndex/__tests__/asiEngine.test.ts), [`arrowSpeechIndexController.test.ts`](../apps/api/src/__tests__/controllers/arrowSpeechIndexController.test.ts).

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
