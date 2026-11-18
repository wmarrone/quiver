import {
  BULLSEYE_FREQUENCIES,
  BULLSEYE_INPUT_LEVEL_DB_SPL,
  type BullseyeFrequency,
} from './bullseyeConfig'
import {
  audgDataV1Schema,
  remsDataV1Schema,
  type AudgDataV1,
  type RemsDataV1,
} from '../../cdr/adapters/suno/sunoNoahHimsaProjections'
import {
  gainModeActualAtFrequency,
  levelAtRemFrequency,
  reagGainAtFrequency,
  rearSplAtFrequency,
  resolveRemsForBullseye,
  reugGainAtFrequency,
  reurSplAtFrequency,
} from '../../cdr/adapters/suno/remTargetSpl'
import {
  hearingLevelDb,
  isAcScoringEar,
  toneThresholdPoints,
  type AudgConversionSource,
  type AudgTonePointV1,
  type BullseyeAudiogramConvertedMap,
  type BullseyeTargetProvenance,
} from '@quiver/types'

export type BullseyeEarFreqValues = {
  left: Partial<Record<BullseyeFrequency, number>>
  right: Partial<Record<BullseyeFrequency, number>>
}

export type BullseyeEarConversionValues = {
  left: Partial<Record<BullseyeFrequency, AudgConversionSource>>
  right: Partial<Record<BullseyeFrequency, AudgConversionSource>>
}

export type BullseyeRemUnit = 'gain'

export type BullseyeExtractedMeasurements = {
  audiogram: BullseyeEarFreqValues
  audiogramConverted?: BullseyeEarConversionValues
  targetRem: BullseyeEarFreqValues
  actualRem: BullseyeEarFreqValues
  reugGain: BullseyeEarFreqValues
  reagGain: BullseyeEarFreqValues
  /** Unaided eardrum SPL (REUR) when gain I/O is unavailable in stored REM data. */
  reurSpl: BullseyeEarFreqValues
  /** Aided eardrum SPL (REAR @ presentation level) when gain I/O is unavailable. */
  rearSpl: BullseyeEarFreqValues
  targetRemUnit: BullseyeRemUnit
  signalLevelDbSpl: number
  targetProvenance?: BullseyeTargetProvenance
}

function parseAudg(data: unknown): AudgDataV1 | null {
  const parsed = audgDataV1Schema.safeParse(data)
  return parsed.success ? parsed.data : null
}

function parseRems(data: unknown): RemsDataV1 | null {
  const parsed = remsDataV1Schema.safeParse(data)
  return parsed.success ? parsed.data : null
}

function hearingLevelPoints(
  points: ReadonlyArray<AudgTonePointV1 & { levelDb: number }>,
): Array<{ frequencyHz: number; levelDb: number }> {
  const out: Array<{ frequencyHz: number; levelDb: number }> = []
  for (const point of points) {
    const level = hearingLevelDb(point)
    if (level == null) continue
    out.push({ frequencyHz: point.frequencyHz, levelDb: level })
  }
  return out
}

function levelAtBullseyeFrequency(
  points: ReadonlyArray<AudgTonePointV1 & { levelDb: number }>,
  freq: BullseyeFrequency,
): number | undefined {
  return levelAtRemFrequency(hearingLevelPoints(points), freq)
}

function convertedSourceAtBullseyeFrequency(
  points: ReadonlyArray<AudgTonePointV1 & { levelDb: number }>,
  freq: BullseyeFrequency,
): AudgConversionSource | undefined {
  let matched: AudgConversionSource | undefined
  for (const point of points) {
    if (point.frequencyHz !== freq) continue
    const level = hearingLevelDb(point)
    if (level == null) continue
    matched =
      point.levelUnit === 'spl' && point.conversion != null ? point.conversion.source : undefined
  }
  return matched
}

function extractAudiogramFromAudg(data: unknown): {
  audiogram: BullseyeEarFreqValues
  audiogramConverted: BullseyeEarConversionValues
} {
  const audg = parseAudg(data)
  const out: BullseyeEarFreqValues = { left: {}, right: {} }
  const converted: BullseyeEarConversionValues = { left: {}, right: {} }
  if (audg == null) return { audiogram: out, audiogramConverted: converted }

  for (const ear of audg.ears) {
    if (!isAcScoringEar(ear)) continue
    const side = ear.earSide
    const thresholds = toneThresholdPoints(ear.tonePoints)
    for (const freq of BULLSEYE_FREQUENCIES) {
      const level = levelAtBullseyeFrequency(thresholds, freq)
      if (level != null) {
        out[side][freq] = level
        const source = convertedSourceAtBullseyeFrequency(thresholds, freq)
        if (source != null) {
          converted[side][freq] = source
        } else {
          delete converted[side][freq]
        }
      }
    }
  }
  return { audiogram: out, audiogramConverted: converted }
}

function applyRemsToMaps(
  rems: RemsDataV1,
  targetRem: BullseyeEarFreqValues,
  actualRem: BullseyeEarFreqValues,
  reugGain: BullseyeEarFreqValues,
  reagGain: BullseyeEarFreqValues,
  reurSpl: BullseyeEarFreqValues,
  rearSpl: BullseyeEarFreqValues,
): void {
  if (rems.earSide !== 'left' && rems.earSide !== 'right') return
  const side = rems.earSide
  const resolved = resolveRemsForBullseye(rems, BULLSEYE_INPUT_LEVEL_DB_SPL)

  for (const freq of BULLSEYE_FREQUENCIES) {
    const targetLevel = levelAtRemFrequency(resolved.targetGains, freq)
    if (targetLevel != null) {
      targetRem[side][freq] = targetLevel
    }
    const actualLevel = gainModeActualAtFrequency(resolved, freq)
    if (actualLevel != null) {
      actualRem[side][freq] = actualLevel
    }
    const reug = reugGainAtFrequency(resolved, freq)
    if (reug != null) {
      reugGain[side][freq] = reug
    }
    const reag = reagGainAtFrequency(resolved, freq)
    if (reag != null) {
      reagGain[side][freq] = reag
    }
    const reur = reurSplAtFrequency(resolved, freq)
    if (reur != null) {
      reurSpl[side][freq] = reur
    }
    const rear = rearSplAtFrequency(resolved, freq)
    if (rear != null) {
      rearSpl[side][freq] = rear
    }
  }
}

function extractRemEarMaps(remsList: RemsDataV1[]): {
  targetRem: BullseyeEarFreqValues
  actualRem: BullseyeEarFreqValues
  reugGain: BullseyeEarFreqValues
  reagGain: BullseyeEarFreqValues
  reurSpl: BullseyeEarFreqValues
  rearSpl: BullseyeEarFreqValues
  signalLevelDbSpl: number
} {
  const targetRem: BullseyeEarFreqValues = { left: {}, right: {} }
  const actualRem: BullseyeEarFreqValues = { left: {}, right: {} }
  const reugGain: BullseyeEarFreqValues = { left: {}, right: {} }
  const reagGain: BullseyeEarFreqValues = { left: {}, right: {} }
  const reurSpl: BullseyeEarFreqValues = { left: {}, right: {} }
  const rearSpl: BullseyeEarFreqValues = { left: {}, right: {} }
  let signalLevelDbSpl = BULLSEYE_INPUT_LEVEL_DB_SPL

  for (const rems of remsList) {
    applyRemsToMaps(rems, targetRem, actualRem, reugGain, reagGain, reurSpl, rearSpl)
    const resolved = resolveRemsForBullseye(rems, BULLSEYE_INPUT_LEVEL_DB_SPL)
    signalLevelDbSpl = resolved.signalLevelDbSpl
  }

  return { targetRem, actualRem, reugGain, reagGain, reurSpl, rearSpl, signalLevelDbSpl }
}

export function extractBullseyeMeasurements(
  audgData: unknown,
  remsDataList: unknown[],
  options?: { targetProvenance?: BullseyeTargetProvenance },
): BullseyeExtractedMeasurements | null {
  const { audiogram, audiogramConverted } = extractAudiogramFromAudg(audgData)
  const remsList = remsDataList.map(parseRems).filter((r): r is RemsDataV1 => r != null)
  if (remsList.length === 0) return null

  const { targetRem, actualRem, reugGain, reagGain, reurSpl, rearSpl, signalLevelDbSpl } =
    extractRemEarMaps(remsList)

  const hasRemData =
    Object.keys(targetRem.left).length +
      Object.keys(targetRem.right).length +
      Object.keys(actualRem.left).length +
      Object.keys(actualRem.right).length >
    0
  if (!hasRemData) return null

  const hasConverted =
    Object.keys(audiogramConverted.left).length + Object.keys(audiogramConverted.right).length > 0

  return {
    audiogram,
    ...(hasConverted ? { audiogramConverted } : {}),
    targetRem,
    actualRem,
    reugGain,
    reagGain,
    reurSpl,
    rearSpl,
    targetRemUnit: 'gain',
    signalLevelDbSpl,
    targetProvenance: options?.targetProvenance,
  }
}

export function toEarFreqMap(values: BullseyeEarFreqValues): {
  left: Record<string, number | null>
  right: Record<string, number | null>
} {
  const left: Record<string, number | null> = {}
  const right: Record<string, number | null> = {}
  for (const freq of BULLSEYE_FREQUENCIES) {
    const key = String(freq)
    left[key] = values.left[freq] ?? null
    right[key] = values.right[freq] ?? null
  }
  return { left, right }
}

export function toAudiogramConvertedMap(
  values: BullseyeEarConversionValues | undefined,
): BullseyeAudiogramConvertedMap | undefined {
  if (values == null) return undefined
  const left: Record<string, AudgConversionSource> = {}
  const right: Record<string, AudgConversionSource> = {}
  for (const freq of BULLSEYE_FREQUENCIES) {
    const key = String(freq)
    if (values.left[freq] != null) left[key] = values.left[freq]!
    if (values.right[freq] != null) right[key] = values.right[freq]!
  }
  if (Object.keys(left).length === 0 && Object.keys(right).length === 0) return undefined
  return { left, right }
}

function mapToEarFreqValues(map: {
  left: Record<string, number | null>
  right: Record<string, number | null>
}): BullseyeEarFreqValues {
  const out: BullseyeEarFreqValues = { left: {}, right: {} }
  for (const freq of BULLSEYE_FREQUENCIES) {
    const key = String(freq)
    const leftVal = map.left[key]
    const rightVal = map.right[key]
    if (leftVal != null && Number.isFinite(leftVal)) out.left[freq] = leftVal
    if (rightVal != null && Number.isFinite(rightVal)) out.right[freq] = rightVal
  }
  return out
}

export function earFreqMapsToMeasurements(maps: {
  audiogram: { left: Record<string, number | null>; right: Record<string, number | null> }
  targetRem: { left: Record<string, number | null>; right: Record<string, number | null> }
  actualRem: { left: Record<string, number | null>; right: Record<string, number | null> }
}): BullseyeExtractedMeasurements {
  return {
    audiogram: mapToEarFreqValues(maps.audiogram),
    targetRem: mapToEarFreqValues(maps.targetRem),
    actualRem: mapToEarFreqValues(maps.actualRem),
    reugGain: { left: {}, right: {} },
    reagGain: { left: {}, right: {} },
    reurSpl: { left: {}, right: {} },
    rearSpl: { left: {}, right: {} },
    targetRemUnit: 'gain',
    signalLevelDbSpl: BULLSEYE_INPUT_LEVEL_DB_SPL,
  }
}

/** Merge target gains from a fallback REM measure into primary ear maps. */
export function mergeTargetGainsFromFallback(
  primary: RemsDataV1,
  fallback: RemsDataV1,
): RemsDataV1 {
  if (primary.earSide !== fallback.earSide) return primary
  const resolvedPrimary = resolveRemsForBullseye(primary, BULLSEYE_INPUT_LEVEL_DB_SPL)
  if (resolvedPrimary.targetGains.length > 0) return primary

  const resolvedFallback = resolveRemsForBullseye(fallback, BULLSEYE_INPUT_LEVEL_DB_SPL)
  if (resolvedFallback.targetGains.length === 0) return primary

  return {
    ...primary,
    targetGains: resolvedFallback.targetGains,
    signalLevelDbSpl: resolvedFallback.signalLevelDbSpl ?? primary.signalLevelDbSpl,
    targetMode: 'gain',
  }
}

/** Returns true when the REM measure has NAL target gains at the Bullseye input level. */
export function remsHasTargetGains(rems: RemsDataV1): boolean {
  const resolved = resolveRemsForBullseye(rems, BULLSEYE_INPUT_LEVEL_DB_SPL)
  return resolved.targetGains.length > 0
}

export type RemMeasureRef = {
  slug: string
  observedAt: Date | null
  data: unknown
}

function measureObservedAtMs(observedAt: Date | null): number {
  return observedAt?.getTime() ?? 0
}

function findTargetFallbackMeasure(
  current: RemMeasureRef,
  currentRems: RemsDataV1,
  audgObservedAt: Date | null,
  candidates: RemMeasureRef[],
): RemMeasureRef | null {
  const audgMs = measureObservedAtMs(audgObservedAt)
  const currentMs = measureObservedAtMs(current.observedAt)

  const eligible = candidates
    .filter((m) => {
      if (m.slug === current.slug) return false
      const parsed = parseRems(m.data)
      if (parsed == null) return false
      if (parsed.earSide !== currentRems.earSide) return false
      if (!remsHasTargetGains(parsed)) return false
      const ms = measureObservedAtMs(m.observedAt)
      if (audgMs > 0 && ms < audgMs) return false
      if (currentMs > 0 && ms > currentMs) return false
      return true
    })
    .sort((a, b) => measureObservedAtMs(b.observedAt) - measureObservedAtMs(a.observedAt))

  return eligible[0] ?? null
}

export function resolveRemsWithTargetFallback(params: {
  audgObservedAt: Date | null
  selectedMeasures: RemMeasureRef[]
  allPatientRemMeasures: RemMeasureRef[]
}): { remsDataList: unknown[]; targetProvenance?: BullseyeTargetProvenance } {
  const { audgObservedAt, selectedMeasures, allPatientRemMeasures } = params
  const remsDataList: unknown[] = []
  let fallbackUsed: RemMeasureRef | null = null

  for (const measure of selectedMeasures) {
    const parsed = parseRems(measure.data)
    if (parsed == null) continue

    if (remsHasTargetGains(parsed)) {
      remsDataList.push(measure.data)
      continue
    }

    const fallback = findTargetFallbackMeasure(
      measure,
      parsed,
      audgObservedAt,
      allPatientRemMeasures,
    )
    if (fallback == null) {
      remsDataList.push(measure.data)
      continue
    }

    const fallbackRems = parseRems(fallback.data)
    if (fallbackRems == null) {
      remsDataList.push(measure.data)
      continue
    }

    remsDataList.push(mergeTargetGainsFromFallback(parsed, fallbackRems))
    if (fallbackUsed == null) fallbackUsed = fallback
  }

  const targetProvenance: BullseyeTargetProvenance | undefined =
    fallbackUsed != null
      ? {
          source: 'prior_session',
          priorRemMeasureSlug: fallbackUsed.slug,
          priorMeasureDate: fallbackUsed.observedAt?.toISOString().slice(0, 10),
        }
      : undefined

  return { remsDataList, targetProvenance }
}

export function selectedMeasuresLackTargets(measures: RemMeasureRef[]): boolean {
  return measures.some((m) => {
    const parsed = parseRems(m.data)
    return parsed != null && !remsHasTargetGains(parsed)
  })
}
