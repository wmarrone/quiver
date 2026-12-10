import { canonicalizeTonePointStatus, isToneThreshold } from '@quiver/types'

const KNOWN_STIMULUS = new Set(['AC', 'BC', 'SF', 'OTHER'])
const KNOWN_EAR = new Set(['left', 'right', 'binaural', 'unknown'])
const KNOWN_LEVEL_UNIT = new Set(['hl', 'spl', 'unknown'])
const KNOWN_LATERALIZATION = new Set(['left', 'right', 'midline', 'unknown'])
const KNOWN_TRANSDUCER = new Set(['headphone', 'insert', 'bone', 'sound_field'])

const TONE_SECTION_KEYS = ['ears', 'uncomfortableLevel', 'mostComfortableLevel'] as const

const SPEECH_SECTION_KEYS = [
  'speechDiscrimination',
  'speechReception',
  'speechMostComfortableLevel',
  'speechUncomfortableLevel',
] as const

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value != null && !Array.isArray(value)
}

function dropNonFinite(record: Record<string, unknown>, key: string): void {
  if (!(key in record)) return
  const value = record[key]
  if (typeof value === 'number' && Number.isFinite(value)) return
  delete record[key]
}

function tolerateToneAdditionalPoint(raw: unknown): unknown {
  if (!isPlainRecord(raw)) return undefined
  const next: Record<string, unknown> = {
    ...raw,
    status: canonicalizeTonePointStatus(raw.status),
  }
  dropNonFinite(next, 'levelDb')
  dropNonFinite(next, 'maskingLevelDb')
  const finiteLevel = typeof next.levelDb === 'number' && Number.isFinite(next.levelDb)
  if (isToneThreshold(next.status) && !finiteLevel) return undefined
  return next
}

function tolerateTonePoint(point: unknown): unknown {
  if (!isPlainRecord(point)) return point
  const next: Record<string, unknown> = {
    ...point,
    status: canonicalizeTonePointStatus(point.status),
  }
  if ('levelUnit' in point) {
    if (typeof point.levelUnit !== 'string' || !KNOWN_LEVEL_UNIT.has(point.levelUnit)) {
      next.levelUnit = 'unknown'
    }
  }
  dropNonFinite(next, 'levelDb')
  dropNonFinite(next, 'maskingLevelDb')
  if ('additionalMaskingPoint' in next) {
    const tolerated = tolerateToneAdditionalPoint(next.additionalMaskingPoint)
    if (tolerated == null) delete next.additionalMaskingPoint
    else next.additionalMaskingPoint = tolerated
  }
  const finiteLevel = typeof next.levelDb === 'number' && Number.isFinite(next.levelDb)
  if (isToneThreshold(next.status) && !finiteLevel) return null
  return next
}

function tolerateSection(section: unknown): unknown {
  if (!isPlainRecord(section)) return section
  const next = { ...section }
  if (typeof next.stimulusOutput === 'string' && !KNOWN_STIMULUS.has(next.stimulusOutput)) {
    next.stimulusOutput = 'OTHER'
  }
  if (typeof next.earSide === 'string' && !KNOWN_EAR.has(next.earSide)) {
    next.earSide = 'unknown'
  }
  return next
}

function tolerateToneSection(section: unknown): unknown {
  const next = tolerateSection(section)
  if (!isPlainRecord(next) || !Array.isArray(next.tonePoints)) return next
  return {
    ...next,
    tonePoints: next.tonePoints
      .map(tolerateTonePoint)
      .filter((point): point is NonNullable<typeof point> => point != null),
  }
}

function tolerateSpeechPoint(point: unknown): unknown {
  if (!isPlainRecord(point)) return point
  const next: Record<string, unknown> = { ...point }
  dropNonFinite(next, 'stimulusLevelDb')
  dropNonFinite(next, 'scorePercent')
  dropNonFinite(next, 'maskingLevelDb')
  if ('additionalMaskingPoint' in next) {
    if (isPlainRecord(next.additionalMaskingPoint)) {
      const amp: Record<string, unknown> = { ...next.additionalMaskingPoint }
      dropNonFinite(amp, 'stimulusLevelDb')
      dropNonFinite(amp, 'maskingLevelDb')
      next.additionalMaskingPoint = amp
    } else {
      delete next.additionalMaskingPoint
    }
  }
  return next
}

function tolerateSpeechSection(section: unknown): unknown {
  const next = tolerateSection(section)
  if (!isPlainRecord(next) || !Array.isArray(next.points)) return next
  return { ...next, points: next.points.map(tolerateSpeechPoint) }
}

function dropUnknownTransducer(record: Record<string, unknown>): void {
  if (typeof record.transducer === 'string' && !KNOWN_TRANSDUCER.has(record.transducer)) {
    delete record.transducer
  }
}

function tolerateWeber(weber: unknown): unknown {
  if (!isPlainRecord(weber)) return weber
  const next: Record<string, unknown> = { ...weber }
  if (next.earSide !== 'binaural') next.earSide = 'binaural'
  dropUnknownTransducer(next)
  if (Array.isArray(next.points)) {
    next.points = next.points.map((point) => {
      if (!isPlainRecord(point)) return point
      if (
        typeof point.lateralization !== 'string' ||
        !KNOWN_LATERALIZATION.has(point.lateralization)
      ) {
        return { ...point, lateralization: 'unknown' }
      }
      return point
    })
  }
  return next
}

function tolerateAdditionalMasking(rows: unknown): unknown {
  if (!Array.isArray(rows)) return rows
  return rows.map((row) => {
    if (!isPlainRecord(row)) return row
    const next: Record<string, unknown> = { ...row }
    if (typeof next.earSide === 'string' && !KNOWN_EAR.has(next.earSide)) {
      next.earSide = 'unknown'
    }
    if (typeof next.stimulusOutput === 'string' && !KNOWN_STIMULUS.has(next.stimulusOutput)) {
      next.stimulusOutput = 'OTHER'
    }
    dropUnknownTransducer(next)
    return next
  })
}

/** Coerce stored enums and drop levels that cannot sit on a strict tone point. */
export function tolerateAudgEnums(data: unknown): unknown {
  if (!isPlainRecord(data)) return data
  const next: Record<string, unknown> = { ...data }
  for (const key of TONE_SECTION_KEYS) {
    const sections = next[key]
    if (!Array.isArray(sections)) continue
    next[key] = sections.map(tolerateToneSection)
  }
  for (const key of SPEECH_SECTION_KEYS) {
    const sections = next[key]
    if (!Array.isArray(sections)) continue
    next[key] = sections.map(tolerateSpeechSection)
  }
  if (next.weber != null) next.weber = tolerateWeber(next.weber)
  if (next.additionalMasking != null) {
    next.additionalMasking = tolerateAdditionalMasking(next.additionalMasking)
  }
  return next
}
