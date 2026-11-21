import type { AudgEarSide, AudgLevelUnit, AudgStimulusOutput, AudgTransducer } from '@quiver/types'

export type StimulusClassification = {
  stimulusOutput?: AudgStimulusOutput
  earSide?: Exclude<AudgEarSide, 'unknown'>
  transducer?: AudgTransducer
  /** Sanitized token, present only when the value is not a known class. */
  logValue?: string
}

const HIMSA_TOKEN = /^(airconductor|insertphone|boneconductor|freefield)(left|right|binaural)?$/i
const SHORT_CODE = /^(ac|bc|sf)$/i

const BY_BASE: Record<string, { stimulusOutput: AudgStimulusOutput; transducer: AudgTransducer }> =
  {
    airconductor: { stimulusOutput: 'AC', transducer: 'headphone' },
    insertphone: { stimulusOutput: 'AC', transducer: 'insert' },
    boneconductor: { stimulusOutput: 'BC', transducer: 'bone' },
    freefield: { stimulusOutput: 'SF', transducer: 'sound_field' },
  }

const BY_SIDE: Record<string, Exclude<AudgEarSide, 'unknown'>> = {
  left: 'left',
  right: 'right',
  binaural: 'binaural',
}

/** Cap and strip controls before an unrecognized token is logged. No PHI. */
export const UNRECOGNIZED_STIMULUS_LOG_CAP = 64

/**
 * Unrecognized stimulus token, or an unrecognized Weber / additional-masking shape.
 * A shape event has no token. Blank stimulus tokens are not logged.
 */
export type UnrecognizedTokenLog =
  | {
      field: 'StimulusSignalOutput'
      token: string
    }
  | {
      field: 'StimulusdBWeighting'
      token: string
    }
  | {
      field: 'Weber'
      shape: 'unrecognized'
    }
  | {
      field: 'AdditionalMasking'
      shape: 'unrecognized'
    }
  | {
      field: 'Weber'
      shape: 'non-normal-status'
      omittedCount: number
    }
  | {
      field: 'AdditionalMasking'
      shape: 'non-normal-status'
      omittedCount: number
    }

function isStrippedControl(code: number): boolean {
  if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true
  if (code === 0x200e || code === 0x200f || code === 0x2028 || code === 0x2029) return true
  if (code >= 0x202a && code <= 0x202e) return true
  if (code >= 0x2066 && code <= 0x2069) return true
  return false
}

export function sanitizeUnrecognizedStimulus(raw: string): string {
  let out = ''
  for (const ch of raw) {
    const code = ch.codePointAt(0)
    if (code == null || isStrippedControl(code)) continue
    out += ch
    if (out.length >= UNRECOGNIZED_STIMULUS_LOG_CAP) break
  }
  return out
}

/**
 * Whole-token StimulusSignalOutput classifier. Substrings such as "ac" inside
 * another word are not air conduction. Missing and blank values stay unset.
 */
export function classifyStimulusSignalOutput(
  raw: unknown,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): StimulusClassification {
  if (typeof raw !== 'string') return {}
  const trimmed = raw.trim()
  if (trimmed.length === 0) return {}

  const himsa = HIMSA_TOKEN.exec(trimmed)
  if (himsa != null) {
    const base = BY_BASE[himsa[1]!.toLowerCase()]!
    const side = himsa[2] != null ? BY_SIDE[himsa[2].toLowerCase()] : undefined
    return {
      stimulusOutput: base.stimulusOutput,
      earSide: side,
      transducer: base.transducer,
    }
  }

  const short = SHORT_CODE.exec(trimmed)
  if (short != null) {
    return { stimulusOutput: short[1]!.toUpperCase() as AudgStimulusOutput }
  }

  const logValue = sanitizeUnrecognizedStimulus(trimmed)
  if (logValue.length > 0) {
    onUnrecognized?.({ field: 'StimulusSignalOutput', token: logValue })
  }
  return { stimulusOutput: 'OTHER', logValue }
}

export type StimulusDbWeightingRead = {
  levelUnit: AudgLevelUnit
  /** Sanitized unrecognized token. Present only when a string token is not HL or SPL. */
  logValue?: string
}

/**
 * Raw StimulusdBWeighting value. An empty element is kept (it is not the HIMSA
 * default). The first present key wins, including an empty string.
 */
export function stimulusDbWeightingRaw(record: Record<string, unknown> | null): unknown {
  if (record == null) return undefined
  if ('StimulusdBWeighting' in record) return record.StimulusdBWeighting
  if ('stimulusdBWeighting' in record) return record.stimulusdBWeighting
  if ('stimulusDbWeighting' in record) return record.stimulusDbWeighting
  return undefined
}

/**
 * Whole-token StimulusdBWeighting read. An absent element is the HIMSA format
 * 500 default, hearing level. Empty, whitespace, and any other token fail closed.
 */
export function readStimulusDbWeighting(
  raw: unknown,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): StimulusDbWeightingRead {
  if (raw === undefined) return { levelUnit: 'hl' }
  if (typeof raw !== 'string') return { levelUnit: 'unknown' }
  const trimmed = raw.trim()
  const token = trimmed.toLowerCase()
  if (token === 'hl') return { levelUnit: 'hl' }
  if (token === 'spl') return { levelUnit: 'spl' }
  const logValue = sanitizeUnrecognizedStimulus(trimmed)
  if (logValue.length > 0) {
    onUnrecognized?.({ field: 'StimulusdBWeighting', token: logValue })
  }
  return { levelUnit: 'unknown', logValue }
}

/** Whole-word audiogram ear. Does not return the device or measure ear catalog. */
export function audgEarSideFromHimsaText(side: unknown): AudgEarSide | undefined {
  if (typeof side !== 'string') return undefined
  const token = side.trim().toLowerCase()
  if (token === 'left' || token === 'right' || token === 'binaural' || token === 'unknown') {
    return token
  }
  return undefined
}
