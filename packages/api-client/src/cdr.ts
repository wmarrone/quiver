import type {
  CdrClinicalMeasuresSyncRunResponse,
  CdrInvoiceDetailResponse,
  CdrInvoiceListResponse,
  CdrLineItemListResponse,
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

export type CdrInvoicesListQuery = {
  q?: string
  patientSlug?: string
  locationSlug?: string
  staffSlug?: string
  limit?: number
  cursor?: string
  includeDeactivated?: boolean
}

export type CdrLineItemsListQuery = {
  q?: string
  patientSlug?: string
  invoiceSlug?: string
  locationSlug?: string
  staffSlug?: string
  limit?: number
  cursor?: string
  includeDeactivated?: boolean
}

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

function listQueryParams(
  query: CdrInvoicesListQuery | CdrLineItemsListQuery | undefined,
): Record<string, string | number | boolean> {
  if (query == null) return {}
  return {
    ...(query.q != null ? { q: query.q } : {}),
    ...(query.patientSlug != null ? { patientSlug: query.patientSlug } : {}),
    ...(query.locationSlug != null ? { locationSlug: query.locationSlug } : {}),
    ...(query.staffSlug != null ? { staffSlug: query.staffSlug } : {}),
    ...(query.limit != null ? { limit: query.limit } : {}),
    ...(query.cursor != null ? { cursor: query.cursor } : {}),
    ...(query.includeDeactivated != null ? { includeDeactivated: query.includeDeactivated } : {}),
    ...('invoiceSlug' in query && query.invoiceSlug != null
      ? { invoiceSlug: query.invoiceSlug }
      : {}),
  }
}

export type CdrApi = {
  listPatients(query?: CdrPatientsListQuery, xOrgContext?: string): Promise<CdrPatientListResponse>
  getPatient(slug: string, xOrgContext?: string): Promise<CdrPatientDetailResponse>
  listInvoices(query?: CdrInvoicesListQuery, xOrgContext?: string): Promise<CdrInvoiceListResponse>
  getInvoice(slug: string, xOrgContext?: string): Promise<CdrInvoiceDetailResponse>
  listLineItems(
    query?: CdrLineItemsListQuery,
    xOrgContext?: string,
  ): Promise<CdrLineItemListResponse>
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
    listInvoices(query, xOrgContext) {
      return client.request<CdrInvoiceListResponse>('GET', '/api/cdr/invoices', {
        ...ctx(xOrgContext),
        query: listQueryParams(query),
      })
    },
    getInvoice(slug, xOrgContext) {
      return client.request<CdrInvoiceDetailResponse>(
        'GET',
        `/api/cdr/invoices/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
    },
    listLineItems(query, xOrgContext) {
      return client.request<CdrLineItemListResponse>('GET', '/api/cdr/line-items', {
        ...ctx(xOrgContext),
        query: listQueryParams(query),
      })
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
