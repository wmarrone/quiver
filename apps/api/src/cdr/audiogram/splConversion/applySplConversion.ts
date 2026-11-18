import {
  audgDataV1WriteSchema,
  isToneThreshold,
  type AudgDataV1,
  type AudgTonePointV1,
} from '@quiver/types'
import { convertStimulusLevel } from './convertStimulusLevel'
import type { AudgReferenceTable } from './referenceTable'

/**
 * Walks `audg.ears[].tonePoints` and applies SPL-to-HL conversion to `spl`
 * threshold points only. Raw `levelDb` and `levelUnit` stay byte-identical.
 * Points with `hl`, `unknown`, or absent `levelUnit`, as well as `uncomfortableLevel`
 * and speech sections, are left untouched.
 *
 * Validates the resulting document against `audgDataV1WriteSchema` so a lone
 * conversion half can never be emitted.
 */
export function applySplConversion(audg: AudgDataV1, table: AudgReferenceTable | null): AudgDataV1 {
  const ears = audg.ears.map((ear) => {
    const tonePoints = ear.tonePoints.map((point): AudgTonePointV1 => {
      if (point.levelUnit !== 'spl') {
        return point
      }
      if (
        !isToneThreshold(point.status) ||
        point.levelDb == null ||
        !Number.isFinite(point.levelDb)
      ) {
        return point
      }

      const {
        hearingLevelDbConverted: _prevConverted,
        conversion: _prevConversion,
        conversionWithheld: _prevWithheld,
        ...rest
      } = point

      const converted = convertStimulusLevel(
        {
          frequencyHz: point.frequencyHz,
          levelDb: point.levelDb,
          earphoneModel: point.earphoneModel,
        },
        {
          stimulusOutput: ear.stimulusOutput,
          transducer: ear.transducer,
          earphoneModel: ear.earphoneModel,
        },
        table,
      )

      if (converted.leftAsSpl) {
        return {
          ...rest,
          conversionWithheld: { reason: converted.reason },
        }
      }

      return {
        ...rest,
        hearingLevelDbConverted: converted.value,
        conversion: converted.conversion,
      }
    })

    return {
      ...ear,
      tonePoints,
    }
  })

  const next: AudgDataV1 = {
    ...audg,
    ears,
  }

  return audgDataV1WriteSchema.parse(next)
}
