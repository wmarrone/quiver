import {
  cdrInvoiceDetailResponseSchema,
  cdrInvoiceListResponseSchema,
  cdrPatientDetailResponseSchema,
  cdrPatientListResponseSchema,
  cdrPaymentDetailResponseSchema,
  cdrPaymentListResponseSchema,
  type CdrAppointmentTypeMappingListResponse,
  type CdrAppointmentTypeMappingRow,
  type CdrClinicalMeasuresSyncRunResponse,
  type CdrEhrUserResponse,
  type CdrFeeMappingListResponse,
  type CdrFeeMappingRow,
  type CdrInvoiceDetailResponse,
  type CdrInvoiceListResponse,
  type CdrLineItemListResponse,
  type CdrPaymentDetailResponse,
  type CdrPaymentListResponse,
  type CdrPatientDetailResponse,
  type CdrPatientListResponse,
  type OrgEhrConnectionSyncResponse,
  type PatchCdrAppointmentTypeMappingRequest,
  type PatchCdrEhrUserRequest,
  type PutCdrFeeMappingRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'
import { parseWithSchema } from './parseResponse.js'

export type CdrPatientsListQuery = {
  q?: string
  limit?: number
  cursor?: string
  includeDeactivated?: boolean
  /** When true, only patients with at least one active insurance policy row. */
  hasInsurancePolicy?: boolean
  /** When true, only patients with at least one active REMS measure row. */
  hasRemsMeasures?: boolean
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
  lineItemSlug?: string
  locationSlug?: string
  staffSlug?: string
  limit?: number
  cursor?: string
  includeDeactivated?: boolean
}

export type CdrPaymentsListQuery = {
  q?: string
  patientSlug?: string
  invoiceSlug?: string
  lineItemSlug?: string
  locationSlug?: string
  staffSlug?: string
  transactionType?: string
  limit?: number
  cursor?: string
  includeDeactivated?: boolean
}

export type CdrEhrUsersListQuery = {
  includeDeactivated?: boolean
  isProvider?: boolean
}

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

function listQueryParams(
  query: CdrInvoicesListQuery | CdrLineItemsListQuery | CdrPaymentsListQuery | undefined,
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
    ...('lineItemSlug' in query && query.lineItemSlug != null
      ? { lineItemSlug: query.lineItemSlug }
      : {}),
    ...('transactionType' in query && query.transactionType != null
      ? { transactionType: query.transactionType }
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
  listPayments(query?: CdrPaymentsListQuery, xOrgContext?: string): Promise<CdrPaymentListResponse>
  getPayment(slug: string, xOrgContext?: string): Promise<CdrPaymentDetailResponse>
  syncPatientClinicalMeasures(
    slug: string,
    xOrgContext?: string,
  ): Promise<OrgEhrConnectionSyncResponse>
  getClinicalMeasuresSyncRun(
    runSlug: string,
    xOrgContext?: string,
  ): Promise<CdrClinicalMeasuresSyncRunResponse>
  listAppointmentTypeMappings(xOrgContext?: string): Promise<CdrAppointmentTypeMappingListResponse>
  patchAppointmentTypeMapping(
    slug: string,
    body: PatchCdrAppointmentTypeMappingRequest,
    xOrgContext?: string,
  ): Promise<CdrAppointmentTypeMappingRow>
  listFeeMappings(xOrgContext?: string): Promise<CdrFeeMappingListResponse>
  putFeeMapping(body: PutCdrFeeMappingRequest, xOrgContext?: string): Promise<CdrFeeMappingRow>
  listEhrUsers(query?: CdrEhrUsersListQuery, xOrgContext?: string): Promise<CdrEhrUserResponse[]>
  patchEhrUser(
    slug: string,
    body: PatchCdrEhrUserRequest,
    xOrgContext?: string,
  ): Promise<CdrEhrUserResponse>
}

export function createCdrApi(client: ApiRequester): CdrApi {
  return {
    async listPatients(query, xOrgContext) {
      const raw = await client.request<unknown>('GET', '/api/cdr/patients', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.q != null ? { q: query.q } : {}),
          ...(query?.limit != null ? { limit: query.limit } : {}),
          ...(query?.cursor != null ? { cursor: query.cursor } : {}),
          ...(query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : {}),
          ...(query?.hasInsurancePolicy === true ? { hasInsurancePolicy: true } : {}),
          ...(query?.hasRemsMeasures === true ? { hasRemsMeasures: true } : {}),
        },
      })
      return parseWithSchema(
        cdrPatientListResponseSchema,
        raw,
        'CdrPatientListResponse',
      ) as CdrPatientListResponse
    },
    async getPatient(slug, xOrgContext) {
      const raw = await client.request<unknown>(
        'GET',
        `/api/cdr/patients/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
      return parseWithSchema(
        cdrPatientDetailResponseSchema,
        raw,
        'CdrPatientDetailResponse',
      ) as CdrPatientDetailResponse
    },
    async listInvoices(query, xOrgContext) {
      const raw = await client.request<unknown>('GET', '/api/cdr/invoices', {
        ...ctx(xOrgContext),
        query: listQueryParams(query),
      })
      return parseWithSchema(
        cdrInvoiceListResponseSchema,
        raw,
        'CdrInvoiceListResponse',
      ) as CdrInvoiceListResponse
    },
    async getInvoice(slug, xOrgContext) {
      const raw = await client.request<unknown>(
        'GET',
        `/api/cdr/invoices/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
      return parseWithSchema(
        cdrInvoiceDetailResponseSchema,
        raw,
        'CdrInvoiceDetailResponse',
      ) as CdrInvoiceDetailResponse
    },
    listLineItems(query, xOrgContext) {
      return client.request<CdrLineItemListResponse>('GET', '/api/cdr/line-items', {
        ...ctx(xOrgContext),
        query: listQueryParams(query),
      })
    },
    async listPayments(query, xOrgContext) {
      const raw = await client.request<unknown>('GET', '/api/cdr/payments', {
        ...ctx(xOrgContext),
        query: listQueryParams(query),
      })
      return parseWithSchema(
        cdrPaymentListResponseSchema,
        raw,
        'CdrPaymentListResponse',
      ) as CdrPaymentListResponse
    },
    async getPayment(slug, xOrgContext) {
      const raw = await client.request<unknown>(
        'GET',
        `/api/cdr/payments/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
      return parseWithSchema(
        cdrPaymentDetailResponseSchema,
        raw,
        'CdrPaymentDetailResponse',
      ) as CdrPaymentDetailResponse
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
    listAppointmentTypeMappings(xOrgContext) {
      return client.request<CdrAppointmentTypeMappingListResponse>(
        'GET',
        '/api/cdr/appointment-types',
        ctx(xOrgContext),
      )
    },
    patchAppointmentTypeMapping(slug, body, xOrgContext) {
      return client.request<CdrAppointmentTypeMappingRow>(
        'PATCH',
        `/api/cdr/appointment-types/${encodeURIComponent(slug)}`,
        { ...ctx(xOrgContext), body },
      )
    },
    listFeeMappings(xOrgContext) {
      return client.request<CdrFeeMappingListResponse>(
        'GET',
        '/api/cdr/fee-mappings',
        ctx(xOrgContext),
      )
    },
    putFeeMapping(body, xOrgContext) {
      return client.request<CdrFeeMappingRow>('PUT', '/api/cdr/fee-mappings', {
        ...ctx(xOrgContext),
        body,
      })
    },
    listEhrUsers(query, xOrgContext) {
      return client.request<CdrEhrUserResponse[]>('GET', '/api/cdr/ehr-users', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : {}),
          ...(query?.isProvider != null ? { isProvider: query.isProvider } : {}),
        },
      })
    },
    patchEhrUser(slug, body, xOrgContext) {
      return client.request<CdrEhrUserResponse>(
        'PATCH',
        `/api/cdr/ehr-users/${encodeURIComponent(slug)}`,
        { ...ctx(xOrgContext), body },
      )
    },
  }
}
