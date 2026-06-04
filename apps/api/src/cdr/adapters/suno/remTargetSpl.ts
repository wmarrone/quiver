/**
 * REM target SPL semantics — field meanings and Noah mapping: docs/noah-suno-data-fidelity.md §3.4
 */

import { gainDb, reigDb, reigFromSplComponents } from '@quiver/types'
import { isRecord } from './guards'

function parseNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim().length > 0) {
    const n = parseFloat(v)
    return Number.isFinite(n) ? n : null
  }
  return null
}

export type RemPoint = {
  frequencyHz: number
  /** Output SPL (legacy when input/output not stored separately). */
  levelDb: number
  inputDb?: number
  outputDb?: number
}

export type RemCurveKind = 'aided' | 'unaided' | 'occluded' | 'insertion' | 'other'

export type RemCurve = {
  kind: RemCurveKind
  points: RemPoint[]
  signalLevelDbSpl?: number
  measurementConditions?: Record<string, unknown>
}

export type RemTargetMode = 'spl' | 'gain'

export type RemTargetsBlock = {
  signalLevelDbSpl?: number
  points: RemPoint[]
}

export type RemsDataForResolve = {
  targetGains?: RemPoint[]
  targetSpl?: RemPoint[]
  /** @deprecated legacy alias for targetGains */
  targets?: RemPoint[]
  signalLevelDbSpl?: number
  targetMode?: RemTargetMode
  curves: RemCurve[]
}

const REM_CONDITION_KEYS = [
  'SignalLevel',
  'SignalType',
  'SignalOutput',
  'MeasurementIdentification',
] as const

export function parseSignalLevelDb(source: unknown): number | undefined {
  if (!isRecord(source)) return undefined
  const raw = source.SignalLevel ?? source['@SignalLevel'] ?? source.StimulusLevel
  const level = parseNum(raw)
  return level ?? undefined
}

export function subsetRemMeasurementConditions(
  conditions: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (conditions == null) return undefined
  const out: Record<string, unknown> = {}
  for (const key of REM_CONDITION_KEYS) {
    if (conditions[key] !== undefined) out[key] = conditions[key]
  }
  return Object.keys(out).length > 0 ? out : undefined
}

export function pickRemTargetsBySignalLevel(
  blocks: RemTargetsBlock[],
  preferredDb = 65,
): RemTargetsBlock | null {
  if (blocks.length === 0) return null
  const withLevel = blocks.filter((b) => b.signalLevelDbSpl != null)
  const pool = withLevel.length > 0 ? withLevel : blocks
  let best = pool[0]!
  let bestDist =
    best.signalLevelDbSpl != null ? Math.abs(best.signalLevelDbSpl - preferredDb) : Infinity
  for (const block of pool) {
    if (block.signalLevelDbSpl == null) continue
    const dist = Math.abs(block.signalLevelDbSpl - preferredDb)
    if (dist < bestDist) {
      best = block
      bestDist = dist
    }
  }
  return best
}

export function levelAtFrequency(points: RemPoint[], freq: number): number | undefined {
  const pt = pointAtExactRemFrequency(points, freq)
  return pt?.levelDb
}

/** Max relative frequency distance when mapping Noah REM points to Bullseye Hz columns. */
export const BULLSEYE_REM_NEAREST_MAX_RELATIVE_DELTA = 0.15

function pointAtExactRemFrequency(points: RemPoint[], freq: number): RemPoint | undefined {
  const exact = points.find((p) => p.frequencyHz === freq)
  if (exact != null) return exact
  return points.find((p) => Math.abs(p.frequencyHz - freq) < 1)
}

/** Closest REM point within relative tolerance (e.g. 1587 Hz → Bullseye 1500 Hz). */
export function pointAtRemFrequency(points: RemPoint[], freq: number): RemPoint | undefined {
  const exact = pointAtExactRemFrequency(points, freq)
  if (exact != null) return exact
  if (points.length === 0 || freq <= 0) return undefined

  let best: RemPoint | undefined
  let bestDist = Infinity
  for (const pt of points) {
    const relDist = Math.abs(pt.frequencyHz - freq) / freq
    if (relDist <= BULLSEYE_REM_NEAREST_MAX_RELATIVE_DELTA && relDist < bestDist) {
      best = pt
      bestDist = relDist
    }
  }
  return best
}

export function levelAtRemFrequency(points: RemPoint[], freq: number): number | undefined {
  return pointAtRemFrequency(points, freq)?.levelDb
}

function ioAtFrequency(
  points: RemPoint[],
  freq: number,
): { inputDb: number | undefined; outputDb: number | undefined } {
  const pt = pointAtRemFrequency(points, freq)
  if (pt == null) return { inputDb: undefined, outputDb: undefined }
  const outputDb = pt.outputDb ?? pt.levelDb
  const inputDb = pt.inputDb
  return { inputDb, outputDb }
}

/** Real-ear response gain: output − input. Requires both I/O fields (no SPL fallback). */
export function gainAtFrequency(points: RemPoint[], freq: number): number | undefined {
  const { inputDb, outputDb } = ioAtFrequency(points, freq)
  if (outputDb == null || inputDb == null) return undefined
  return gainDb(outputDb, inputDb)
}

/** Precomputed insertion gain from RealEarInsertionResponse (Output is already REIG). */
function insertionGainAtFrequency(points: RemPoint[], freq: number): number | undefined {
  return levelAtRemFrequency(points, freq)
}

export function reurSplAtFrequency(
  resolved: ResolvedRemsForBullseye,
  freq: number,
): number | undefined {
  if (resolved.unaidedCurve == null) return undefined
  return levelAtRemFrequency(resolved.unaidedCurve.points, freq)
}

export function rearSplAtFrequency(
  resolved: ResolvedRemsForBullseye,
  freq: number,
): number | undefined {
  if (resolved.aidedCurve == null) return undefined
  return levelAtRemFrequency(resolved.aidedCurve.points, freq)
}

/** True when both aided and unaided curves store reference/input mic levels at a frequency. */
export function remGainComponentsAvailable(
  resolved: ResolvedRemsForBullseye,
  freq: number,
): boolean {
  const unaidedIo = resolved.unaidedCurve
    ? ioAtFrequency(resolved.unaidedCurve.points, freq)
    : { inputDb: undefined, outputDb: undefined }
  const aidedIo = resolved.aidedCurve
    ? ioAtFrequency(resolved.aidedCurve.points, freq)
    : { inputDb: undefined, outputDb: undefined }
  return (
    unaidedIo.inputDb != null &&
    unaidedIo.outputDb != null &&
    aidedIo.inputDb != null &&
    aidedIo.outputDb != null
  )
}

export function interpolateSplAtHz(points: RemPoint[], freqHz: number): number | undefined {
  const exact = levelAtFrequency(points, freqHz)
  if (exact != null) return exact
  const sorted = [...points].sort((a, b) => a.frequencyHz - b.frequencyHz)
  if (sorted.length === 0) return undefined
  if (freqHz <= sorted[0]!.frequencyHz) return sorted[0]!.levelDb
  if (freqHz >= sorted[sorted.length - 1]!.frequencyHz) return sorted[sorted.length - 1]!.levelDb
  for (let i = 0; i < sorted.length - 1; i++) {
    const lo = sorted[i]!
    const hi = sorted[i + 1]!
    if (freqHz >= lo.frequencyHz && freqHz <= hi.frequencyHz) {
      const span = hi.frequencyHz - lo.frequencyHz
      if (span === 0) return lo.levelDb
      const t = (freqHz - lo.frequencyHz) / span
      return lo.levelDb + t * (hi.levelDb - lo.levelDb)
    }
  }
  return undefined
}

export function computeTargetSpl(targetGains: RemPoint[], unaidedPoints: RemPoint[]): RemPoint[] {
  const out: RemPoint[] = []
  for (const gain of targetGains) {
    const unaided = interpolateSplAtHz(unaidedPoints, gain.frequencyHz)
    if (unaided == null) continue
    out.push({ frequencyHz: gain.frequencyHz, levelDb: unaided + gain.levelDb })
  }
  return out
}

export function pickRemCurveBySignalLevel(
  curves: RemCurve[],
  kind: RemCurveKind,
  preferredDb: number,
): RemCurve | undefined {
  const matches = curves.filter((c) => c.kind === kind)
  if (matches.length === 0) return undefined
  const tagged = matches.filter((c) => c.signalLevelDbSpl != null)
  if (tagged.length === 0) return matches[0]
  let best = tagged[0]!
  let bestDist = Math.abs(best.signalLevelDbSpl! - preferredDb)
  for (const curve of tagged) {
    const dist = Math.abs(curve.signalLevelDbSpl! - preferredDb)
    if (dist < bestDist) {
      best = curve
      bestDist = dist
    }
  }
  return best
}

export function legacyTargetGains(rems: RemsDataForResolve): RemPoint[] {
  if (rems.targetGains != null && rems.targetGains.length > 0) return rems.targetGains
  return rems.targets ?? []
}

export type ResolvedRemsForBullseye = {
  targetGains: RemPoint[]
  targetSpl: RemPoint[] | null
  aidedCurve: RemCurve | undefined
  insertionCurve: RemCurve | undefined
  unaidedCurve: RemCurve | undefined
  targetMode: RemTargetMode
  signalLevelDbSpl: number
}

export function resolveRemsForBullseye(
  rems: RemsDataForResolve,
  preferredDb = 65,
): ResolvedRemsForBullseye {
  const signalLevelDbSpl = rems.signalLevelDbSpl ?? preferredDb
  const targetGains = legacyTargetGains(rems)
  const unaidedCurve =
    pickRemCurveBySignalLevel(rems.curves, 'unaided', preferredDb) ??
    rems.curves.find((c) => c.kind === 'unaided')
  const aidedCurve = pickRemCurveBySignalLevel(rems.curves, 'aided', signalLevelDbSpl)
  const insertionCurve = pickRemCurveBySignalLevel(rems.curves, 'insertion', signalLevelDbSpl)

  let targetSpl = rems.targetSpl != null && rems.targetSpl.length > 0 ? rems.targetSpl : null
  if (targetSpl == null && unaidedCurve != null && targetGains.length > 0) {
    const computed = computeTargetSpl(targetGains, unaidedCurve.points)
    targetSpl = computed.length > 0 ? computed : null
  }

  let targetMode: RemTargetMode
  if (rems.targetMode != null) {
    targetMode = rems.targetMode
  } else if (targetSpl != null && targetSpl.length > 0) {
    targetMode = 'spl'
  } else if (targetGains.length > 0) {
    targetMode = 'gain'
  } else {
    targetMode = 'spl'
  }

  return {
    targetGains,
    targetSpl,
    aidedCurve,
    insertionCurve,
    unaidedCurve,
    targetMode,
    signalLevelDbSpl,
  }
}

/** Bullseye actual REIG at a frequency (REAG − REUG when I/O is available). */
export function gainModeActualAtFrequency(
  resolved: ResolvedRemsForBullseye,
  freq: number,
): number | undefined {
  return reigAtFrequency(resolved, freq)
}

export function reugGainAtFrequency(
  resolved: ResolvedRemsForBullseye,
  freq: number,
): number | undefined {
  if (resolved.unaidedCurve == null) return undefined
  return gainAtFrequency(resolved.unaidedCurve.points, freq)
}

export function reagGainAtFrequency(
  resolved: ResolvedRemsForBullseye,
  freq: number,
): number | undefined {
  if (resolved.aidedCurve == null) return undefined
  return gainAtFrequency(resolved.aidedCurve.points, freq)
}

/**
 * REIG = REAG − REUG from aided/unaided I/O.
 * Falls back to stored insertion gain, then output-only SPL difference for legacy data.
 */
export function reigAtFrequency(
  resolved: ResolvedRemsForBullseye,
  freq: number,
): number | undefined {
  const unaidedIo = resolved.unaidedCurve
    ? ioAtFrequency(resolved.unaidedCurve.points, freq)
    : { inputDb: undefined, outputDb: undefined }
  const aidedIo = resolved.aidedCurve
    ? ioAtFrequency(resolved.aidedCurve.points, freq)
    : { inputDb: undefined, outputDb: undefined }

  const fromComponents = reigFromSplComponents(
    unaidedIo.inputDb,
    unaidedIo.outputDb,
    aidedIo.inputDb,
    aidedIo.outputDb,
  )
  if (fromComponents != null) return fromComponents

  const reug = reugGainAtFrequency(resolved, freq)
  const reag = reagGainAtFrequency(resolved, freq)
  if (reug != null && reag != null) return reigDb(reag, reug)

  if (resolved.insertionCurve != null) {
    const fromInsertion = insertionGainAtFrequency(resolved.insertionCurve.points, freq)
    if (fromInsertion != null) return fromInsertion
  }

  // Legacy fallback: Output-only curves (aided SPL − unaided SPL)
  const aided = resolved.aidedCurve
    ? levelAtRemFrequency(resolved.aidedCurve.points, freq)
    : undefined
  const unaided = resolved.unaidedCurve
    ? levelAtRemFrequency(resolved.unaidedCurve.points, freq)
    : undefined
  if (aided != null && unaided != null) return aided - unaided
  return undefined
}
