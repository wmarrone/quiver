export type AudgBackfillCounts = {
  missingStimulusBefore: number
  missingStimulusAfter: number
  audg_stimulus_undetermined: number
  projectionCount: number
}

export function emptyAudgBackfillCounts(): AudgBackfillCounts {
  return {
    missingStimulusBefore: 0,
    missingStimulusAfter: 0,
    audg_stimulus_undetermined: 0,
    projectionCount: 0,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value != null && !Array.isArray(value)
}

/** Key-stable JSON so a re-run can compare stored AUDG bytes to the projection. */
export function stableJson(value: unknown): string {
  return JSON.stringify(sortValue(value))
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue)
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value).sort()) {
    if (value[key] === undefined) continue
    out[key] = sortValue(value[key])
  }
  return out
}

export function audgDataBytesEqual(stored: unknown, projected: unknown): boolean {
  return stableJson(stored) === stableJson(projected)
}

function omittedStimulus(value: unknown): boolean {
  if (value == null) return true
  if (typeof value !== 'string') return true
  return value.trim().length === 0
}

function earsOf(data: unknown): Record<string, unknown>[] {
  if (!isRecord(data) || !Array.isArray(data.ears)) return []
  return data.ears.filter(isRecord)
}

function isStoredOmission(ear: Record<string, unknown> | undefined): boolean {
  if (ear == null) return false
  if (ear.earSide !== 'left' && ear.earSide !== 'right') return false
  return omittedStimulus(ear.stimulusOutput)
}

export function accountAudgPair(stored: unknown, projected: unknown): AudgBackfillCounts {
  const storedEars = earsOf(stored)
  const projectedEars = earsOf(projected)
  const counts = emptyAudgBackfillCounts()
  const width = Math.max(storedEars.length, projectedEars.length)
  for (let i = 0; i < width; i++) {
    const storedEar = storedEars[i]
    const projectedEar = projectedEars[i]
    const omission = isStoredOmission(storedEar)
    if (omission) counts.missingStimulusBefore++
    if (projectedEar != null && omittedStimulus(projectedEar.stimulusOutput)) {
      counts.audg_stimulus_undetermined++
    }
    if (omission && (projectedEar == null || omittedStimulus(projectedEar.stimulusOutput))) {
      counts.missingStimulusAfter++
    }
  }
  if (projected != null && !audgDataBytesEqual(stored, projected)) {
    counts.projectionCount = 1
  }
  return counts
}

export function addAudgBackfillCounts(target: AudgBackfillCounts, extra: AudgBackfillCounts): void {
  target.missingStimulusBefore += extra.missingStimulusBefore
  target.missingStimulusAfter += extra.missingStimulusAfter
  target.audg_stimulus_undetermined += extra.audg_stimulus_undetermined
  target.projectionCount += extra.projectionCount
}
