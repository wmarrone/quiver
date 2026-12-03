import {
  P02_WALL_FOOTER,
  p02ScreenDataSchema,
  p02WallViewModelSchema,
  type P02ScreenData,
  type P02WallViewModel,
  type UnaidedResultsScore,
} from '@quiver/types'
import type { ScreenInput, ScreenViewModel } from '../../contract'

/** Exact five-key allowlist permitted on the P02 patient wall view model (BH224P-1, BH224P-2). */
export const P02_WALL_VIEW_MODEL_KEYS = [
  'readiness',
  'score',
  'perEarImpact',
  'olderResultBanner',
  'footer',
] as const

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

const MONTH_YEAR_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

/**
 * Format an ISO `YYYY-MM-DD` date as month and year only (`"Results from March 2025"`).
 * Never renders a day of month (BH224P-2).
 */
export function formatOlderResultBanner(measuredDate: string): string {
  const match = ISO_DATE_RE.exec(measuredDate)
  if (match == null) {
    throw new RangeError(`Expected YYYY-MM-DD date, received: ${measuredDate}`)
  }
  const year = Number(match[1])
  const month = Number(match[2])
  const utcFirstOfMonth = new Date(Date.UTC(year, month - 1, 1))
  return `Results from ${MONTH_YEAR_FORMATTER.format(utcFirstOfMonth)}`
}

function parseP02Input(data: unknown): P02ScreenData | null {
  const parsed = p02ScreenDataSchema.safeParse(data)
  return parsed.success ? parsed.data : null
}

function isP02DataReady(parsed: P02ScreenData): boolean {
  const { results, presentEarlierAudiogram } = parsed
  if (!results.audiogramAvailable || results.score == null) return false
  return results.measuredOnVisitDate || presentEarlierAudiogram
}

function cloneAllowlistedScore(score: UnaidedResultsScore): UnaidedResultsScore {
  if (score.kind === 'asi') {
    return {
      kind: 'asi',
      value: score.value,
      scaleMax: score.scaleMax,
      wallLabel: score.wallLabel,
    }
  }
  return {
    kind: 'hear_number',
    value: score.value,
    scaleMax: score.scaleMax,
    wallLabel: score.wallLabel,
    formulaVersion: score.formulaVersion,
  }
}

export const P02_NOT_READY_VIEW_MODEL: P02WallViewModel = {
  readiness: 'not_ready',
  score: null,
  perEarImpact: [],
  olderResultBanner: null,
  footer: P02_WALL_FOOTER,
}

export const P02_PREVIEW_VIEW_MODEL: P02WallViewModel = {
  readiness: 'ready',
  score: {
    kind: 'asi',
    value: 68,
    scaleMax: 100,
    wallLabel: 'Your Speech Access Score',
  },
  perEarImpact: [
    { ear: 'left', severityLabel: 'Mild' },
    { ear: 'right', severityLabel: 'Moderate' },
  ],
  olderResultBanner: null,
  footer: P02_WALL_FOOTER,
}

export function p02Readiness(input: ScreenInput): 'ready' | 'not_ready' {
  const parsed = parseP02Input(input.data)
  if (parsed == null) return 'not_ready'
  return isP02DataReady(parsed) ? 'ready' : 'not_ready'
}

export function buildP02ViewModel(input: ScreenInput): P02WallViewModel {
  const parsed = parseP02Input(input.data)
  const score = parsed?.results.score ?? null
  if (parsed == null || score == null || !isP02DataReady(parsed)) {
    return {
      readiness: 'not_ready',
      score: null,
      perEarImpact: [],
      olderResultBanner: null,
      footer: P02_WALL_FOOTER,
    }
  }

  const { results, presentEarlierAudiogram } = parsed
  const olderResultBanner =
    !results.measuredOnVisitDate && presentEarlierAudiogram && results.measuredDate != null
      ? formatOlderResultBanner(results.measuredDate)
      : null

  return p02WallViewModelSchema.parse({
    readiness: 'ready',
    score: cloneAllowlistedScore(score),
    perEarImpact: results.perEarImpact.map((item) => ({
      ear: item.ear,
      severityLabel: item.severityLabel,
    })),
    olderResultBanner,
    footer: P02_WALL_FOOTER,
  })
}

export function parseP02WallViewModel(viewModel: ScreenViewModel): P02WallViewModel {
  const parsed = p02WallViewModelSchema.safeParse(viewModel)
  return parsed.success ? parsed.data : P02_NOT_READY_VIEW_MODEL
}
