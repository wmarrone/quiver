import type {
  CdrClinicalMeasuresSyncRunResponse,
  CdrPatientDetailResponse,
  CdrPatientListResponse,
  OrgEhrConnectionSyncResponse,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type CdrPatientsListQuery = {
  q?: string
  limit?: number
  cursor?: string
  includeDeactivated?: boolean
  /** When true, only patients with at least one active insurance policy row. */
  hasInsurancePolicy?: boolean
}

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type CdrApi = {
  listPatients(query?: CdrPatientsListQuery, xOrgContext?: string): Promise<CdrPatientListResponse>
  getPatient(slug: string, xOrgContext?: string): Promise<CdrPatientDetailResponse>
  syncPatientClinicalMeasures(
    slug: string,
    xOrgContext?: string,
  ): Promise<OrgEhrConnectionSyncResponse>
  getClinicalMeasuresSyncRun(
    runSlug: string,
    xOrgContext?: string,
  ): Promise<CdrClinicalMeasuresSyncRunResponse>
}

export function createCdrApi(client: ApiRequester): CdrApi {
  return {
    listPatients(query, xOrgContext) {
      return client.request<CdrPatientListResponse>('GET', '/api/cdr/patients', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.q != null ? { q: query.q } : {}),
          ...(query?.limit != null ? { limit: query.limit } : {}),
          ...(query?.cursor != null ? { cursor: query.cursor } : {}),
          ...(query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : {}),
          ...(query?.hasInsurancePolicy === true ? { hasInsurancePolicy: true } : {}),
        },
      })
    },
    getPatient(slug, xOrgContext) {
      return client.request<CdrPatientDetailResponse>(
        'GET',
        `/api/cdr/patients/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
    },
    syncPatientClinicalMeasures(slug, xOrgContext) {
      return client.request<OrgEhrConnectionSyncResponse>(
        'POST',
        `/api/cdr/patients/${encodeURIComponent(slug)}/sync-clinical-measures`,
        ctx(xOrgContext),
      )
    },
    getClinicalMeasuresSyncRun(runSlug, xOrgContext) {
      return client.request<CdrClinicalMeasuresSyncRunResponse>(
        'GET',
        `/api/cdr/clinical-measures-sync-runs/${encodeURIComponent(runSlug)}`,
        ctx(xOrgContext),
      )
    },
  }
}
