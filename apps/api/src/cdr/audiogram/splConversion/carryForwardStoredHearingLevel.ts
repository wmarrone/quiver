import {
  audgToneConversionSchema,
  hearingLevelDb,
  isToneThreshold,
  type AudgToneConversion,
} from '@quiver/types'

export type CarryForwardResult<T = unknown> = {
  projected: T
  held: number
  downgraded: number
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value != null && !Array.isArray(value)
}

export function audgCarryForwardEarKey(ear: Record<string, unknown>): string {
  const earSide = typeof ear.earSide === 'string' ? ear.earSide : ''
  const stimulus = typeof ear.stimulusOutput === 'string' ? ear.stimulusOutput : ''
  const transducer = typeof ear.transducer === 'string' ? ear.transducer : ''
  const haCondition =
    typeof ear.hearingInstrumentCondition === 'string' ? ear.hearingInstrumentCondition : ''
  return `${earSide}:${stimulus}:${transducer}:${haCondition}`
}

function storedValidConversion(
  point: Record<string, unknown>,
): { value: number; conversion: AudgToneConversion } | null {
  if (point.levelUnit !== 'spl') return null
  const value = hearingLevelDb({
    levelDb: typeof point.levelDb === 'number' ? point.levelDb : null,
    levelUnit: 'spl',
    hearingLevelDbConverted:
      typeof point.hearingLevelDbConverted === 'number' ? point.hearingLevelDbConverted : null,
    conversion: point.conversion,
    conversionWithheld: point.conversionWithheld,
  })
  if (value == null) return null
  const parsed = audgToneConversionSchema.safeParse(point.conversion)
  if (!parsed.success) return null
  return { value, conversion: parsed.data }
}

function makeUnconvertedProjectedPoint(point: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...point }
  delete next.hearingLevelDbConverted
  delete next.conversion
  if (
    next.levelUnit === 'spl' &&
    isToneThreshold(next.status) &&
    typeof next.levelDb === 'number'
  ) {
    next.conversionWithheld = { reason: 'table_unavailable' }
  } else {
    delete next.conversionWithheld
  }
  return next
}

function lookupMatchesProjected(
  storedConversion: AudgToneConversion,
  projectedEar: Record<string, unknown>,
  projectedPoint: Record<string, unknown>,
): boolean {
  const lookup = storedConversion.lookup
  if (lookup.frequencyHz !== projectedPoint.frequencyHz) return false
  if (lookup.transducer !== projectedEar.transducer) return false
  const storedModel = 'earphoneModel' in lookup ? lookup.earphoneModel : undefined
  const projectedModel =
    typeof projectedPoint.earphoneModel === 'string'
      ? projectedPoint.earphoneModel
      : typeof projectedEar.earphoneModel === 'string'
        ? projectedEar.earphoneModel
        : undefined
  return storedModel === projectedModel
}

/**
 * Fail-closed carry-forward when the reference table is unavailable.
 *
 * - When `tableAvailable` is true, returns `projected` untouched (`held: 0, downgraded: 0`).
 * - Pairs ears by `(earSide, stimulusOutput, transducer, hearingInstrumentCondition)`.
 * - Pairs points by `frequencyHz` within a paired ear.
 * - Copies `hearingLevelDbConverted` and `conversion` only when raw `levelDb`,
 *   `levelUnit === 'spl'`, and the full stored `conversion.lookup` match.
 * - If two or more points exist at one frequency on either side of a paired ear,
 *   stores all projected points at that frequency unconverted and counts each in `downgraded`.
 * - Never-converted points stay SPL.
 */
export function carryForwardStoredHearingLevel<T>(
  stored: unknown,
  projected: T,
  tableAvailable: boolean,
): CarryForwardResult<T> {
  if (tableAvailable) {
    return { projected, held: 0, downgraded: 0 }
  }
  if (!isPlainRecord(stored) || !isPlainRecord(projected)) {
    return { projected, held: 0, downgraded: 0 }
  }
  if (!Array.isArray(stored.ears) || !Array.isArray(projected.ears)) {
    return { projected, held: 0, downgraded: 0 }
  }

  let held = 0
  let downgraded = 0

  const storedPool = stored.ears
    .filter(isPlainRecord)
    .map((ear) => ({ ear, key: audgCarryForwardEarKey(ear), used: false }))

  const nextEars = projected.ears.map((rawProjectedEar) => {
    if (!isPlainRecord(rawProjectedEar) || !Array.isArray(rawProjectedEar.tonePoints)) {
      return rawProjectedEar
    }
    const key = audgCarryForwardEarKey(rawProjectedEar)
    const matchedStoredEntry = storedPool.find((entry) => !entry.used && entry.key === key)
    if (matchedStoredEntry == null) {
      return rawProjectedEar
    }
    matchedStoredEntry.used = true
    const storedEar = matchedStoredEntry.ear
    const storedPoints = Array.isArray(storedEar.tonePoints)
      ? storedEar.tonePoints.filter(isPlainRecord)
      : []

    const storedByFreq = new Map<number, Record<string, unknown>[]>()
    for (const sp of storedPoints) {
      if (typeof sp.frequencyHz !== 'number' || !Number.isFinite(sp.frequencyHz)) continue
      const list = storedByFreq.get(sp.frequencyHz) ?? []
      list.push(sp)
      storedByFreq.set(sp.frequencyHz, list)
    }

    const projectedByFreqCounts = new Map<number, number>()
    for (const pp of rawProjectedEar.tonePoints) {
      if (!isPlainRecord(pp)) continue
      if (typeof pp.frequencyHz !== 'number' || !Number.isFinite(pp.frequencyHz)) continue
      projectedByFreqCounts.set(
        pp.frequencyHz,
        (projectedByFreqCounts.get(pp.frequencyHz) ?? 0) + 1,
      )
    }

    const handledStoredFreqs = new Set<number>()

    const nextPoints = rawProjectedEar.tonePoints.map((rawPoint) => {
      if (!isPlainRecord(rawPoint)) return rawPoint
      const freq = rawPoint.frequencyHz
      if (typeof freq !== 'number' || !Number.isFinite(freq)) return rawPoint

      const storedAtFreq = storedByFreq.get(freq) ?? []
      const projectedCountAtFreq = projectedByFreqCounts.get(freq) ?? 0
      handledStoredFreqs.add(freq)

      // Duplicate frequency on either side of the pair: store unconverted, count each projected point once.
      if (storedAtFreq.length > 1 || projectedCountAtFreq > 1) {
        const anyStoredConverted = storedAtFreq.some((sp) => storedValidConversion(sp) != null)
        if (anyStoredConverted || storedAtFreq.length > 1) {
          downgraded += 1
        }
        return makeUnconvertedProjectedPoint(rawPoint)
      }

      if (storedAtFreq.length === 0) {
        return rawPoint
      }

      const storedSingle = storedAtFreq[0]!
      const prior = storedValidConversion(storedSingle)
      if (prior == null) {
        // Never converted on stored row — stays as projected SPL.
        return rawPoint
      }

      const sameRawAndUnit =
        rawPoint.levelUnit === 'spl' &&
        isToneThreshold(rawPoint.status) &&
        typeof rawPoint.levelDb === 'number' &&
        rawPoint.levelDb === storedSingle.levelDb &&
        lookupMatchesProjected(prior.conversion, rawProjectedEar, rawPoint)

      if (sameRawAndUnit) {
        held += 1
        const carried: Record<string, unknown> = {
          ...rawPoint,
          hearingLevelDbConverted: prior.value,
          conversion: prior.conversion,
        }
        delete carried.conversionWithheld
        return carried
      }

      downgraded += 1
      return makeUnconvertedProjectedPoint(rawPoint)
    })

    // Count stored conversions at frequencies absent from projectedEar as downgraded.
    for (const [freq, spList] of storedByFreq.entries()) {
      if (handledStoredFreqs.has(freq)) continue
      for (const sp of spList) {
        if (storedValidConversion(sp) != null) {
          downgraded += 1
        }
      }
    }

    return {
      ...rawProjectedEar,
      tonePoints: nextPoints,
    }
  })

  // Count stored conversions on ears that no longer pair (e.g. transducer changed).
  for (const entry of storedPool) {
    if (entry.used) continue
    const tonePoints = Array.isArray(entry.ear.tonePoints)
      ? entry.ear.tonePoints.filter(isPlainRecord)
      : []
    for (const sp of tonePoints) {
      if (storedValidConversion(sp) != null) {
        downgraded += 1
      }
    }
  }

  return {
    projected: {
      ...(projected as Record<string, unknown>),
      ears: nextEars,
    } as T,
    held,
    downgraded,
  }
}
