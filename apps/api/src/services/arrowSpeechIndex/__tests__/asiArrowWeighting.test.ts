import { describe, expect, it } from 'vitest'
import { applyArrowImportanceOverlay } from '../asiArrowWeighting'
import { computePrimaryMonauralSii } from '../siiEngine'
import { SII_THIRD_OCTAVE_FREQUENCIES } from '../asiThirdOctaveConfig'
import { buildAllBandInputsFromSourcedThresholds } from '../siiEngine'
import { retsplByFrequency } from '../asiBandConfig'
import { SII_THIRD_OCTAVE_BAND_TABLE } from '../asiThirdOctaveConfig'

describe('asiArrowWeighting', () => {
  it('identity overlay leaves bands unchanged', () => {
    const thresholds = Object.fromEntries(
      SII_THIRD_OCTAVE_FREQUENCIES.map((freq) => [
        freq,
        { valueDb: 30, source: 'measured' as const },
      ]),
    )
    const { inputs, thresholdSources } = buildAllBandInputsFromSourcedThresholds({
      frequencies: SII_THIRD_OCTAVE_FREQUENCIES,
      retsplByFreq: retsplByFrequency(SII_THIRD_OCTAVE_BAND_TABLE),
      thresholdByFreq: thresholds,
    })
    const raw = computePrimaryMonauralSii(inputs, thresholdSources).bands
    const overlaid = applyArrowImportanceOverlay(raw)
    expect(overlaid).toBe(raw)
  })

  it('down-weighting interpolated bands lowers score while preserving total importance', () => {
    const thresholds = Object.fromEntries(
      SII_THIRD_OCTAVE_FREQUENCIES.map((freq, index) => [
        freq,
        {
          valueDb: 30,
          source: index % 2 === 0 ? ('measured' as const) : ('interpolated' as const),
        },
      ]),
    )
    const { inputs, thresholdSources } = buildAllBandInputsFromSourcedThresholds({
      frequencies: SII_THIRD_OCTAVE_FREQUENCIES,
      retsplByFreq: retsplByFrequency(SII_THIRD_OCTAVE_BAND_TABLE),
      thresholdByFreq: thresholds,
    })
    const raw = computePrimaryMonauralSii(inputs, thresholdSources).bands
    const plain = raw.reduce((sum, b) => sum + b.weightedAudibility, 0)
    const downWeighted = applyArrowImportanceOverlay(raw, { interpolatedWeight: 0.5 })
    const tuned = downWeighted.reduce((sum, b) => sum + b.weightedAudibility, 0)
    expect(tuned).toBeLessThan(plain)

    const totalBefore = raw.reduce((sum, b) => sum + b.importance, 0)
    const totalAfter = downWeighted.reduce((sum, b) => sum + b.effectiveImportance, 0)
    expect(totalAfter).toBeCloseTo(totalBefore, 4)
  })
})
