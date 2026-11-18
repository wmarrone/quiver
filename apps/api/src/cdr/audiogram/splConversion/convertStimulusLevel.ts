import type {
  AudgConversionEdition,
  AudgConversionWithheldReason,
  AudgStimulusOutput,
  AudgToneConversion,
  AudgTransducer,
} from '@quiver/types'
import { editionForTransducer, type AudgReferenceTable } from './referenceTable'

export type StimulusConversionPointInput = {
  frequencyHz: number
  levelDb: number
  earphoneModel?: string
  deviceHearingLevelDb?: number
}

export type StimulusConversionEarContext = {
  stimulusOutput?: AudgStimulusOutput
  transducer?: AudgTransducer
  earphoneModel?: string
}

export type StimulusConversionLookupInput = {
  edition?: AudgConversionEdition
  frequencyHz: number
  transducer: AudgTransducer
  earphoneModel?: string
}

export type StimulusConversionResult =
  | {
      leftAsSpl: false
      value: number
      conversion: AudgToneConversion
    }
  | {
      leftAsSpl: true
      reason: AudgConversionWithheldReason
    }

/**
 * Looks up the signed offset (dB) for a stored or candidate lookup key.
 * Returns null when the edition, transducer, earphone model, or frequency is absent.
 */
export function lookupOffsetDb(
  table: AudgReferenceTable,
  lookup: StimulusConversionLookupInput,
): number | null {
  const edition = lookup.edition ?? editionForTransducer(lookup.transducer)
  if (edition == null) return null

  const section = table.sections.find(
    (candidate) => candidate.edition === edition && candidate.transducer === lookup.transducer,
  )
  if (section == null) return null

  if (section.keyedBy === 'frequency_and_earphone_model') {
    if (lookup.earphoneModel == null || lookup.earphoneModel.length === 0) return null
    const row = section.rows.find(
      (entry) =>
        entry.frequencyHz === lookup.frequencyHz && entry.earphoneModel === lookup.earphoneModel,
    )
    return row?.offsetDb ?? null
  }

  if (lookup.earphoneModel != null) return null
  const row = section.rows.find((entry) => entry.frequencyHz === lookup.frequencyHz)
  return row?.offsetDb ?? null
}

/**
 * Pure SPL-to-HL conversion for a single tone point.
 *
 * Precedence:
 * 1. Device-provided hearing level (`deviceHearingLevelDb`) when finite (non-bone).
 * 2. Bone conduction (`stimulusOutput === 'BC'` or `transducer === 'bone'`) stays SPL.
 * 3. Air conduction (`AC`) on `headphone` or `insert` uses ANSI S3.6-2025.
 * 4. Sound field (`SF`) on `sound_field` uses ISO 389-7:2019.
 * 5. Everything else stays SPL with no interpolation, substitute transducer, or default earphone.
 *
 * Formula:
 * - Table source: `hearingLevelDbConverted = levelDb + lookupOffsetDb(table, lookup)`
 * - Device source: `hearingLevelDbConverted = deviceHearingLevelDb`
 */
export function convertStimulusLevel(
  point: StimulusConversionPointInput,
  earContext: StimulusConversionEarContext,
  table: AudgReferenceTable | null,
): StimulusConversionResult {
  if (earContext.stimulusOutput === 'BC' || earContext.transducer === 'bone') {
    return { leftAsSpl: true, reason: 'bone' }
  }

  if (!Number.isFinite(point.frequencyHz) || point.frequencyHz <= 0) {
    return { leftAsSpl: true, reason: 'missing_frequency' }
  }

  if (
    typeof point.deviceHearingLevelDb === 'number' &&
    Number.isFinite(point.deviceHearingLevelDb)
  ) {
    if (earContext.transducer == null) {
      return { leftAsSpl: true, reason: 'missing_transducer' }
    }
    return {
      leftAsSpl: false,
      value: point.deviceHearingLevelDb,
      conversion: {
        source: 'device',
        lookup: {
          frequencyHz: point.frequencyHz,
          transducer: earContext.transducer,
        },
      },
    }
  }

  if (earContext.stimulusOutput === 'AC') {
    if (earContext.transducer == null) {
      return { leftAsSpl: true, reason: 'missing_transducer' }
    }
    if (earContext.transducer === 'sound_field') {
      return { leftAsSpl: true, reason: 'sf_transducer_mismatch' }
    }
    return convertFromEditionSection({
      point,
      earContext,
      table,
      source: 'ansi_s3_6',
      edition: 'ansi_s3_6_2025',
      transducer: earContext.transducer,
    })
  }

  if (earContext.stimulusOutput === 'SF') {
    if (earContext.transducer == null) {
      return { leftAsSpl: true, reason: 'missing_transducer' }
    }
    if (earContext.transducer !== 'sound_field') {
      return { leftAsSpl: true, reason: 'sf_transducer_mismatch' }
    }
    return convertFromEditionSection({
      point,
      earContext,
      table,
      source: 'iso_389_7',
      edition: 'iso_389_7_2019',
      transducer: 'sound_field',
    })
  }

  if (earContext.transducer === 'sound_field') {
    return { leftAsSpl: true, reason: 'sf_transducer_mismatch' }
  }

  return { leftAsSpl: true, reason: 'stimulus_not_convertible' }
}

function convertFromEditionSection(params: {
  point: StimulusConversionPointInput
  earContext: StimulusConversionEarContext
  table: AudgReferenceTable | null
  source: 'ansi_s3_6' | 'iso_389_7'
  edition: 'ansi_s3_6_2025' | 'iso_389_7_2019'
  transducer: 'headphone' | 'insert' | 'sound_field'
}): StimulusConversionResult {
  const { point, earContext, table, source, edition, transducer } = params
  if (table == null) {
    return { leftAsSpl: true, reason: 'table_unavailable' }
  }

  const hasEdition = table.sections.some((candidate) => candidate.edition === edition)
  if (!hasEdition) {
    return { leftAsSpl: true, reason: 'missing_edition' }
  }

  const section = table.sections.find(
    (candidate) => candidate.edition === edition && candidate.transducer === transducer,
  )
  if (section == null) {
    return { leftAsSpl: true, reason: 'missing_transducer' }
  }

  const earphoneModel = point.earphoneModel ?? earContext.earphoneModel
  if (section.keyedBy === 'frequency_and_earphone_model') {
    if (earphoneModel == null || earphoneModel.length === 0) {
      return { leftAsSpl: true, reason: 'missing_earphone_model' }
    }
    const modelExists = section.rows.some((row) => row.earphoneModel === earphoneModel)
    if (!modelExists) {
      return { leftAsSpl: true, reason: 'missing_earphone_model' }
    }
  }

  const lookup =
    section.keyedBy === 'frequency_and_earphone_model'
      ? {
          edition,
          frequencyHz: point.frequencyHz,
          transducer,
          earphoneModel: earphoneModel!,
        }
      : {
          edition,
          frequencyHz: point.frequencyHz,
          transducer,
        }

  const offsetDb = lookupOffsetDb(table, lookup)
  if (offsetDb == null) {
    return { leftAsSpl: true, reason: 'missing_frequency' }
  }

  const value = point.levelDb + offsetDb
  const conversion: AudgToneConversion =
    source === 'ansi_s3_6'
      ? {
          source: 'ansi_s3_6',
          edition: 'ansi_s3_6_2025',
          tableId: table.tableId,
          tableVersion: table.tableVersion,
          lookup:
            section.keyedBy === 'frequency_and_earphone_model'
              ? {
                  frequencyHz: point.frequencyHz,
                  transducer: transducer as 'headphone' | 'insert',
                  earphoneModel: earphoneModel!,
                }
              : {
                  frequencyHz: point.frequencyHz,
                  transducer: transducer as 'headphone' | 'insert',
                },
        }
      : {
          source: 'iso_389_7',
          edition: 'iso_389_7_2019',
          tableId: table.tableId,
          tableVersion: table.tableVersion,
          lookup: {
            frequencyHz: point.frequencyHz,
            transducer: 'sound_field',
          },
        }

  return {
    leftAsSpl: false,
    value,
    conversion,
  }
}
