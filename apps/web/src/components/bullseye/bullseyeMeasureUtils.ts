import type { CdrPatientMeasureItem } from '@quiver/types'

import { groupRemMeasuresBySession } from '@/lib/remMeasureSessions'

export type { RemEarSide, RemMeasureSessionGroup } from '@/lib/remMeasureSessions'

export {
  extractNoahSessionId,
  extractRemEarSide,
  formatRemEarSummary,
  formatRemSessionGroupLabel,
  groupRemMeasuresBySession,
  groupRemMeasuresForPicker,
  resolveRemPickerSlug,
} from '@/lib/remMeasureSessions'

export function pickDefaultMeasurePair(measures: CdrPatientMeasureItem[]): {
  audgMeasureSlug: string | null
  remsMeasureSlug: string | null
} {
  const audgMeasures = measures.filter((m) => m.typeCode === 'AUDG' && m.data != null)
  const remGroups = groupRemMeasuresBySession(measures).filter((g) =>
    g.measureSlugs.some((slug) => measures.find((m) => m.slug === slug)?.data != null),
  )

  if (audgMeasures.length === 0 || remGroups.length === 0) {
    return { audgMeasureSlug: null, remsMeasureSlug: null }
  }

  for (const audg of audgMeasures) {
    if (audg.visitSlug == null) continue
    const match = remGroups.find((g) => g.visitSlug === audg.visitSlug)
    if (match != null) {
      return { audgMeasureSlug: audg.slug, remsMeasureSlug: match.primarySlug }
    }
  }

  return {
    audgMeasureSlug: audgMeasures[0]?.slug ?? null,
    remsMeasureSlug: remGroups[0]?.primarySlug ?? null,
  }
}

export function formatMeasureOptionLabel(measure: CdrPatientMeasureItem): string {
  const date =
    measure.observedAt != null ? new Date(measure.observedAt).toLocaleString() : 'Unknown date'
  const visit = measure.visitSlug != null ? ` · visit ${measure.visitSlug}` : ''
  return `${date}${visit} (${measure.slug})`
}
