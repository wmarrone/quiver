import type {
  ApplyRptSetupSuggestionsRequest,
  ApplyRptSetupSuggestionsResponse,
  CreateRptProviderAssignmentRequest,
  PatchRptProviderAssignmentRequest,
  PutRptLocationMonthlyHoursRequest,
  RecomputeRptLocationMonthlyHoursRequest,
  PatientCohortRecomputeAccepted,
  PatientCohortRecomputeStatus,
  RecomputeRptPatientCohortsRequest,
  RptLocationMonthlyHoursGridResponse,
  RptPatientCohortStatusQuery,
  RptPatientCohortStatusResponse,
  RptPatientCohortRebuildRangeResponse,
  RptProviderLocationAssignmentResponse,
  RptProviderSummary,
  RptSetupSuggestionsQuery,
  RptSetupSuggestionsResponse,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type RptLocationMonthlyHoursQuery = {
  from: string
  to: string
}

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type RptApi = {
  listProviders(xOrgContext?: string): Promise<RptProviderSummary[]>
  listProviderAssignments(xOrgContext?: string): Promise<RptProviderLocationAssignmentResponse[]>
  createProviderAssignment(
    body: CreateRptProviderAssignmentRequest,
    xOrgContext?: string,
  ): Promise<RptProviderLocationAssignmentResponse>
  patchProviderAssignment(
    slug: string,
    body: PatchRptProviderAssignmentRequest,
    xOrgContext?: string,
  ): Promise<RptProviderLocationAssignmentResponse>
  removeProviderAssignment(slug: string, xOrgContext?: string): Promise<void>
  listLocationMonthlyHours(
    query: RptLocationMonthlyHoursQuery,
    xOrgContext?: string,
  ): Promise<RptLocationMonthlyHoursGridResponse>
  putLocationMonthlyHours(
    locationSlug: string,
    year: number,
    month: number,
    body: PutRptLocationMonthlyHoursRequest,
    xOrgContext?: string,
  ): Promise<RptLocationMonthlyHoursGridResponse['cells'][number]>
  recomputeLocationMonthlyHours(
    body: RecomputeRptLocationMonthlyHoursRequest,
    xOrgContext?: string,
  ): Promise<void>
  listPatientCohortStatus(
    query: RptPatientCohortStatusQuery,
    xOrgContext?: string,
  ): Promise<RptPatientCohortStatusResponse>
  getPatientCohortRebuildRange(xOrgContext?: string): Promise<RptPatientCohortRebuildRangeResponse>
  recomputePatientCohorts(
    body: RecomputeRptPatientCohortsRequest,
    xOrgContext?: string,
  ): Promise<PatientCohortRecomputeAccepted>
  getPatientCohortRecompute(
    slug: string,
    xOrgContext?: string,
  ): Promise<PatientCohortRecomputeStatus>
  getProviderAssignmentSuggestions(
    query?: RptSetupSuggestionsQuery,
    xOrgContext?: string,
  ): Promise<RptSetupSuggestionsResponse>
  applyProviderAssignmentSuggestions(
    body: ApplyRptSetupSuggestionsRequest,
    xOrgContext?: string,
  ): Promise<ApplyRptSetupSuggestionsResponse>
}

export function createRptApi(client: ApiRequester): RptApi {
  return {
    listProviders(xOrgContext) {
      return client.request<RptProviderSummary[]>('GET', '/api/rpt/providers', ctx(xOrgContext))
    },

    listProviderAssignments(xOrgContext) {
      return client.request<RptProviderLocationAssignmentResponse[]>(
        'GET',
        '/api/rpt/provider-assignments',
        ctx(xOrgContext),
      )
    },

    createProviderAssignment(body, xOrgContext) {
      return client.request<RptProviderLocationAssignmentResponse>(
        'POST',
        '/api/rpt/provider-assignments',
        { ...ctx(xOrgContext), body },
      )
    },

    patchProviderAssignment(slug, body, xOrgContext) {
      return client.request<RptProviderLocationAssignmentResponse>(
        'PATCH',
        `/api/rpt/provider-assignments/${encodeURIComponent(slug)}`,
        { ...ctx(xOrgContext), body },
      )
    },

    removeProviderAssignment(slug, xOrgContext) {
      return client.request<void>(
        'DELETE',
        `/api/rpt/provider-assignments/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
    },

    listLocationMonthlyHours(query, xOrgContext) {
      return client.request<RptLocationMonthlyHoursGridResponse>(
        'GET',
        '/api/rpt/location-monthly-hours',
        {
          ...ctx(xOrgContext),
          query: { from: query.from, to: query.to },
        },
      )
    },

    putLocationMonthlyHours(locationSlug, year, month, body, xOrgContext) {
      return client.request<RptLocationMonthlyHoursGridResponse['cells'][number]>(
        'PUT',
        `/api/rpt/location-monthly-hours/${encodeURIComponent(locationSlug)}/${year}/${month}`,
        { ...ctx(xOrgContext), body },
      )
    },

    recomputeLocationMonthlyHours(body, xOrgContext) {
      return client.request<void>('POST', '/api/rpt/location-monthly-hours/recompute', {
        ...ctx(xOrgContext),
        body,
      })
    },

    listPatientCohortStatus(query, xOrgContext) {
      return client.request<RptPatientCohortStatusResponse>('GET', '/api/rpt/patient-cohorts', {
        ...ctx(xOrgContext),
        query: { from: query.from, to: query.to },
      })
    },

    getPatientCohortRebuildRange(xOrgContext) {
      return client.request<RptPatientCohortRebuildRangeResponse>(
        'GET',
        '/api/rpt/patient-cohorts/rebuild-range',
        ctx(xOrgContext),
      )
    },

    recomputePatientCohorts(body, xOrgContext) {
      return client.request<PatientCohortRecomputeAccepted>(
        'POST',
        '/api/rpt/patient-cohorts/recompute',
        {
          ...ctx(xOrgContext),
          body,
        },
      )
    },

    getPatientCohortRecompute(slug, xOrgContext) {
      return client.request<PatientCohortRecomputeStatus>(
        'GET',
        `/api/rpt/patient-cohorts/recomputes/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
    },

    getProviderAssignmentSuggestions(query, xOrgContext) {
      return client.request<RptSetupSuggestionsResponse>(
        'GET',
        '/api/rpt/provider-assignments/suggestions',
        {
          ...ctx(xOrgContext),
          query:
            query?.timeZoneByLocationSlug != null
              ? { timeZoneByLocationSlug: JSON.stringify(query.timeZoneByLocationSlug) }
              : undefined,
        },
      )
    },

    applyProviderAssignmentSuggestions(body, xOrgContext) {
      return client.request<ApplyRptSetupSuggestionsResponse>(
        'POST',
        '/api/rpt/provider-assignments/suggestions/apply',
        { ...ctx(xOrgContext), body },
      )
    },
  }
}
