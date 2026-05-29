import type { CdrPatientMeasureItem } from '@quiver/types'

export type RemEarSide = 'left' | 'right' | 'unknown'

export type RemMeasureSessionGroup = {
  /** Stable key for React lists. */
  key: string
  /** Slug passed to compute — prefer left ear when present. */
  primarySlug: string
  measures: CdrPatientMeasureItem[]
  measureSlugs: string[]
  observedAt: string | null
  visitSlug: string | null
  ears: RemEarSide[]
}

export type ClinicalMeasureRow =
  | { kind: 'measure'; measure: CdrPatientMeasureItem }
  | { kind: 'rem-session'; group: RemMeasureSessionGroup }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function extractNoahSessionId(measure: CdrPatientMeasureItem): string | null {
  const raw = measure.latestCapture?.rawPayload
  if (!isRecord(raw)) return null
  const session = raw._session
  if (!isRecord(session)) return null
  const id = session.session_id
  if (id == null || id === '') return null
  return String(id)
}

export function extractRemEarSide(measure: CdrPatientMeasureItem): RemEarSide | null {
  const earSide = measure.data?.earSide
  if (earSide === 'left' || earSide === 'right' || earSide === 'unknown') {
    return earSide
  }
  return null
}

function remSessionGroupKey(measure: CdrPatientMeasureItem): string {
  const sessionId = extractNoahSessionId(measure)
  if (sessionId != null) return `session:${sessionId}`

  const visit = measure.visitSlug ?? 'no-visit'
  const observed = measure.observedAt ?? 'unknown'
  return `fallback:${visit}:${observed}`
}

function sortMeasuresForDisplay(measures: CdrPatientMeasureItem[]): CdrPatientMeasureItem[] {
  const earOrder: Record<RemEarSide, number> = { left: 0, right: 1, unknown: 2 }
  return [...measures].sort((a, b) => {
    const aEar = extractRemEarSide(a) ?? 'unknown'
    const bEar = extractRemEarSide(b) ?? 'unknown'
    const byEar = earOrder[aEar] - earOrder[bEar]
    if (byEar !== 0) return byEar
    const aTime = a.observedAt != null ? Date.parse(a.observedAt) : 0
    const bTime = b.observedAt != null ? Date.parse(b.observedAt) : 0
    return aTime - bTime
  })
}

function pickPrimaryRemSlug(measures: CdrPatientMeasureItem[]): string {
  const left = measures.find((m) => extractRemEarSide(m) === 'left')
  if (left != null) return left.slug
  return sortMeasuresForDisplay(measures)[0]?.slug ?? measures[0]!.slug
}

function latestObservedAt(measures: CdrPatientMeasureItem[]): string | null {
  let latest: string | null = null
  let latestMs = -1
  for (const measure of measures) {
    if (measure.observedAt == null) continue
    const ms = Date.parse(measure.observedAt)
    if (Number.isFinite(ms) && ms > latestMs) {
      latestMs = ms
      latest = measure.observedAt
    }
  }
  return latest
}

export function formatRemEarSummary(ears: RemEarSide[]): string {
  const hasLeft = ears.includes('left')
  const hasRight = ears.includes('right')
  if (hasLeft && hasRight) return 'L + R'
  if (hasLeft) return 'Left'
  if (hasRight) return 'Right'
  if (ears.includes('unknown')) return 'Ear unknown'
  return 'REM session'
}

export function groupRemMeasuresBySession(
  measures: CdrPatientMeasureItem[],
): RemMeasureSessionGroup[] {
  const remsMeasures = measures.filter((m) => m.typeCode === 'REMS')
  const byKey = new Map<string, CdrPatientMeasureItem[]>()

  for (const measure of remsMeasures) {
    const key = remSessionGroupKey(measure)
    const bucket = byKey.get(key)
    if (bucket == null) byKey.set(key, [measure])
    else bucket.push(measure)
  }

  const groups = [...byKey.entries()].map(([key, bucket]) => {
    const sorted = sortMeasuresForDisplay(bucket)
    const ears = [
      ...new Set(sorted.map((m) => extractRemEarSide(m)).filter((e): e is RemEarSide => e != null)),
    ]
    return {
      key,
      primarySlug: pickPrimaryRemSlug(sorted),
      measures: sorted,
      measureSlugs: sorted.map((m) => m.slug),
      observedAt: latestObservedAt(sorted),
      visitSlug: sorted.find((m) => m.visitSlug != null)?.visitSlug ?? null,
      ears,
    }
  })

  return groups.sort((a, b) => {
    const aTime = a.observedAt != null ? Date.parse(a.observedAt) : 0
    const bTime = b.observedAt != null ? Date.parse(b.observedAt) : 0
    return bTime - aTime
  })
}

/** @deprecated Use groupRemMeasuresBySession */
export const groupRemMeasuresForPicker = groupRemMeasuresBySession

export function resolveRemPickerSlug(
  remsMeasureSlug: string | null,
  groups: RemMeasureSessionGroup[],
): string | null {
  if (remsMeasureSlug == null) return null
  const group = groups.find((g) => g.measureSlugs.includes(remsMeasureSlug))
  return group?.primarySlug ?? remsMeasureSlug
}

export function buildClinicalMeasureRows(measures: CdrPatientMeasureItem[]): ClinicalMeasureRow[] {
  const remGroups = groupRemMeasuresBySession(measures)
  const slugToGroup = new Map<string, RemMeasureSessionGroup>()
  for (const group of remGroups) {
    for (const measure of group.measures) {
      slugToGroup.set(measure.slug, group)
    }
  }

  const emittedGroups = new Set<string>()
  const rows: ClinicalMeasureRow[] = []

  for (const measure of measures) {
    if (measure.typeCode !== 'REMS') {
      rows.push({ kind: 'measure', measure })
      continue
    }

    const group = slugToGroup.get(measure.slug)
    if (group == null) {
      rows.push({ kind: 'measure', measure })
      continue
    }
    if (emittedGroups.has(group.key)) continue

    emittedGroups.add(group.key)
    rows.push({ kind: 'rem-session', group })
  }

  return rows
}

export function remSessionClinicalSummary(group: RemMeasureSessionGroup): string {
  const ears = formatRemEarSummary(group.ears)
  let curveCount = 0
  let hasTargets = false

  for (const measure of group.measures) {
    const curves = Array.isArray(measure.data?.curves) ? measure.data.curves : []
    curveCount += curves.length
    const targets = measure.data?.targetGains ?? measure.data?.targetSpl ?? measure.data?.targets
    if (Array.isArray(targets) && targets.length > 0) hasTargets = true
  }

  const curvePart =
    curveCount > 0
      ? `${curveCount} REM curve${curveCount === 1 ? '' : 's'}`
      : group.measures.length > 1
        ? 'REM session'
        : 'REM'
  const targetPart = hasTargets ? ' · targets' : ''
  return `${ears} · ${curvePart}${targetPart}`
}

export function formatRemDeviceSlugs(group: RemMeasureSessionGroup): string {
  const parts = group.measures.map((measure) => {
    const ear = extractRemEarSide(measure)
    const earLabel = ear === 'left' ? 'L' : ear === 'right' ? 'R' : ear === 'unknown' ? '?' : null
    const device = measure.deviceSlug ?? '—'
    return earLabel != null && group.measures.length > 1 ? `${earLabel}: ${device}` : device
  })

  const uniqueDevices = new Set(group.measures.map((m) => m.deviceSlug ?? ''))
  if (group.measures.length > 1 && uniqueDevices.size === 1) {
    return group.measures[0]?.deviceSlug ?? '—'
  }

  return parts.join(' · ')
}

export function formatRemSessionGroupLabel(group: RemMeasureSessionGroup): string {
  const date =
    group.observedAt != null ? new Date(group.observedAt).toLocaleString() : 'Unknown date'
  const visit = group.visitSlug != null ? ` · visit ${group.visitSlug}` : ''
  const ears = formatRemEarSummary(group.ears)
  return `${date} · ${ears}${visit}`
}
