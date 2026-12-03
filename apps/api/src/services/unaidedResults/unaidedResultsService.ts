import type { UnaidedResultsCounselingDto } from '@quiver/types'
import { analyzeUnaidedResults, type UnaidedResultsAnalysisOptions } from './unaidedResultsAnalysis'
import type { UnaidedResultsStore } from './unaidedResultsStore'

export type GetUnaidedResultsOutcome =
  | { kind: 'not_found' }
  | {
      kind: 'ok'
      patientId: number
      measureSlug: string | null
      dto: UnaidedResultsCounselingDto
    }

export interface UnaidedResultsService {
  getUnaidedResults(params: {
    orgId: number
    patientSlug: string
    visitSlug: string
  }): Promise<GetUnaidedResultsOutcome>
}

/**
 * Strictly read-only service for Arrow Care unaided audiogram counseling results (QVR-224).
 * Zero writeback to external EHR/NOAH systems, zero workspace writes, zero unit conversion.
 */
export function createUnaidedResultsService(
  store: UnaidedResultsStore,
  options: UnaidedResultsAnalysisOptions = {},
): UnaidedResultsService {
  return {
    async getUnaidedResults({ orgId, patientSlug, visitSlug }): Promise<GetUnaidedResultsOutcome> {
      const visit = await store.resolveLiveVisit(orgId, patientSlug, visitSlug)
      if (visit == null) return { kind: 'not_found' }

      const measures = await store.listActiveAudiogramMeasures(orgId, visit.patientId)
      const analyzed = analyzeUnaidedResults(visit, measures, options)

      return {
        kind: 'ok',
        patientId: visit.patientId,
        measureSlug: analyzed.measureSlug,
        dto: analyzed.dto,
      }
    },
  }
}
