import {
  mappingImpactResponseSchema,
  cdrInvoiceDetailResponseSchema,
  cdrInvoiceListResponseSchema,
  cdrLineItemListResponseSchema,
  cdrPatientDetailResponseSchema,
  cdrPatientDeviceListResponseSchema,
  cdrPatientListResponseSchema,
  cdrPatientVisitListResponseSchema,
  noahActionTreeResponseSchema,
  noahActionReadableResponseSchema,
  noahClinicalReviewDetailResponseSchema,
  noahDeletedChartResponseSchema,
  noahDeletedListResponseSchema,
  cdrPaymentDetailResponseSchema,
  cdrPaymentListResponseSchema,
  cdrVisitListResponseSchema,
  patientIntakeChartResponseSchema,
  patientIntakeForVisitResponseSchema,
  unaidedResultsCounselingDtoSchema,
  unmatchedIntakeListResponseSchema,
  type PatientIntakeChartResponse,
  type PatientIntakeForVisitResponse,
  type ParsedUnmatchedIntakesListQuery,
  type UnmatchedIntakeListResponse,
  type CdrAppointmentTypeMappingListResponse,
  type CdrAppointmentTypeMappingRow,
  type CdrClinicalMeasuresSyncRunResponse,
  type CdrDeviceListSortKey,
  type CdrEhrListsResponse,
  type CdrInboundDropsResponse,
  type CdrInboundInboxResponse,
  type PutSageExportAllowlistRequest,
  type SageExportAllowlistResponse,
  type SageExportPublishListResponse,
  type CdrEhrUserResponse,
  type CdrFeeMappingListResponse,
  type CdrFeeMappingRow,
  type MappingImpactKind,
  type MappingImpactResponse,
  type CdrInvoiceDetailResponse,
  type CdrInvoiceListResponse,
  type CdrInvoiceListSortKey,
  type CdrLineItemListResponse,
  type CdrLineItemListSortKey,
  type CdrPatientDeviceListResponse,
  type CdrPatientListSortKey,
  type CdrPatientVisitListResponse,
  type CdrPaymentDetailResponse,
  type CdrPaymentListResponse,
  type CdrPaymentListSortKey,
  type CdrPatientDetailResponse,
  type NoahDeletedChartResponse,
  type NoahDeletedListResponse,
  type CdrPatientListResponse,
  type NoahActionTreeResponse,
  type NoahActionReadableResponse,
  type NoahClinicalReviewDetailResponse,
  type NoahClinicalReviewListResponse,
  type CdrVisitListResponse,
  type CdrVisitListSortKey,
  type ListSortOrder,
  type OrgEhrConnectionSyncResponse,
  type PatchCdrAppointmentTypeMappingRequest,
  type PatchCdrEhrUserRequest,
  type PutCdrFeeMappingRequest,
  type CdrAdjustmentTypeMappingListResponse,
  type PutCdrAdjustmentTypeMappingRequest,
  type UnaidedResultsCounselingDto,
} from '@quiver/types'
import type { ApiRequester } from './client.js'
import { parseWithSchema } from './parseResponse.js'

type OffsetListQuery = {
  page?: number
  limit?: number
  sort?: string
  order?: ListSortOrder
}

export type CdrPatientsListQuery = OffsetListQuery & {
  q?: string
  sort?: CdrPatientListSortKey
  includeDeactivated?: boolean
  /** When true, only patients with at least one active insurance policy row. */
  hasInsurancePolicy?: boolean
  /** When true, only patients with at least one active REMS measure row. */
  hasRemsMeasures?: boolean
}

export type CdrInvoicesListQuery = OffsetListQuery & {
  q?: string
  sort?: CdrInvoiceListSortKey
  patientSlug?: string
  locationSlug?: string
  staffSlug?: string
  includeDeactivated?: boolean
}

export type CdrLineItemsListQuery = OffsetListQuery & {
  q?: string
  sort?: CdrLineItemListSortKey
  patientSlug?: string
  invoiceSlug?: string
  lineItemSlug?: string
  locationSlug?: string
  staffSlug?: string
  includeDeactivated?: boolean
}

export type CdrPaymentsListQuery = OffsetListQuery & {
  q?: string
  sort?: CdrPaymentListSortKey
  patientSlug?: string
  invoiceSlug?: string
  lineItemSlug?: string
  locationSlug?: string
  staffSlug?: string
  transactionType?: string
  includeDeactivated?: boolean
}

export type CdrVisitsListQuery = OffsetListQuery & {
  q?: string
  sort?: CdrVisitListSortKey
  patientSlug?: string
  locationSlug?: string
  staffSlug?: string
  status?: string
  scheduledFrom?: string
  scheduledTo?: string
  includeDeactivated?: boolean
}

export type CdrPatientVisitsListQuery = OffsetListQuery & {
  sort?: CdrVisitListSortKey
}

export type CdrPatientDevicesListQuery = OffsetListQuery & {
  sort?: CdrDeviceListSortKey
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
    ...(query.page != null ? { page: query.page } : {}),
    ...(query.limit != null ? { limit: query.limit } : {}),
    ...(query.sort != null ? { sort: query.sort } : {}),
    ...(query.order != null ? { order: query.order } : {}),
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

export type NoahPatientsListQuery = OffsetListQuery & {
  q?: string
  sort?: CdrPatientListSortKey
  includeDeactivated?: boolean
}

export type CdrApi = {
  listNoahPatients(
    query?: NoahPatientsListQuery,
    xOrgContext?: string,
  ): Promise<NoahClinicalReviewListResponse>
  getNoahPatient(slug: string, xOrgContext?: string): Promise<NoahClinicalReviewDetailResponse>
  getNoahActionTree(
    slug: string,
    captureSlug: string,
    cursor?: string,
    xOrgContext?: string,
  ): Promise<NoahActionTreeResponse>
  getNoahActionReadable(
    slug: string,
    captureSlug: string,
    xOrgContext?: string,
  ): Promise<NoahActionReadableResponse>
  listPatients(query?: CdrPatientsListQuery, xOrgContext?: string): Promise<CdrPatientListResponse>
  getPatient(slug: string, xOrgContext?: string): Promise<CdrPatientDetailResponse>
  listVisits(query?: CdrVisitsListQuery, xOrgContext?: string): Promise<CdrVisitListResponse>
  listPatientVisits(
    slug: string,
    query?: CdrPatientVisitsListQuery,
    xOrgContext?: string,
  ): Promise<CdrPatientVisitListResponse>
  getVisitUnaidedResults(
    patientSlug: string,
    visitSlug: string,
    xOrgContext?: string,
    options?: { signal?: AbortSignal },
  ): Promise<UnaidedResultsCounselingDto>
  getPatientIntake(
    patientSlug: string,
    xOrgContext?: string,
    options?: { signal?: AbortSignal },
  ): Promise<PatientIntakeChartResponse>
  getPatientVisitIntake(
    patientSlug: string,
    visitSlug: string,
    xOrgContext?: string,
    options?: { signal?: AbortSignal },
  ): Promise<PatientIntakeForVisitResponse>
  listUnmatchedIntakes(
    query?: Partial<ParsedUnmatchedIntakesListQuery>,
    xOrgContext?: string,
    options?: { signal?: AbortSignal },
  ): Promise<UnmatchedIntakeListResponse>
  listPatientDevices(
    slug: string,
    query?: CdrPatientDevicesListQuery,
    xOrgContext?: string,
  ): Promise<CdrPatientDeviceListResponse>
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
  listAdjustmentTypeMappings(
    xOrgContext?: string,
    options?: { includeExamples?: boolean },
  ): Promise<CdrAdjustmentTypeMappingListResponse>
  putAdjustmentTypeMapping(
    body: PutCdrAdjustmentTypeMappingRequest,
    xOrgContext?: string,
  ): Promise<CdrAdjustmentTypeMappingListResponse>
  deleteAdjustmentTypeMapping(
    slug: string,
    xOrgContext?: string,
  ): Promise<CdrAdjustmentTypeMappingListResponse>
  listEhrUsers(query?: CdrEhrUsersListQuery, xOrgContext?: string): Promise<CdrEhrUserResponse[]>
  listEhrLists(xOrgContext?: string): Promise<CdrEhrListsResponse>
  listInboundDrops(): Promise<CdrInboundDropsResponse>
  listInboundInbox(): Promise<CdrInboundInboxResponse>
  listSageExportAllowlist(): Promise<SageExportAllowlistResponse>
  putSageExportAllowlist(body: PutSageExportAllowlistRequest): Promise<SageExportAllowlistResponse>
  listSageExportPublishes(): Promise<SageExportPublishListResponse>
  patchEhrUser(
    slug: string,
    body: PatchCdrEhrUserRequest,
    xOrgContext?: string,
  ): Promise<CdrEhrUserResponse>
  listNoahDeleted(
    query?: { page?: number; pageSize?: number },
    xOrgContext?: string,
  ): Promise<NoahDeletedListResponse>
  getPatientNoahDeleted(slug: string, xOrgContext?: string): Promise<NoahDeletedChartResponse>
  getMappingImpact(kind: MappingImpactKind, xOrgContext?: string): Promise<MappingImpactResponse>
}

export function createCdrApi(client: ApiRequester): CdrApi {
  return {
    async listNoahPatients(query, xOrgContext) {
      const raw = await client.request<unknown>('GET', '/api/cdr/noah/patients', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.q != null ? { q: query.q } : {}),
          ...(query?.page != null ? { page: query.page } : {}),
          ...(query?.limit != null ? { limit: query.limit } : {}),
          ...(query?.sort != null ? { sort: query.sort } : {}),
          ...(query?.order != null ? { order: query.order } : {}),
          ...(query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : {}),
        },
      })
      return parseWithSchema(
        cdrPatientListResponseSchema,
        raw,
        'NoahClinicalReviewListResponse',
      ) as NoahClinicalReviewListResponse
    },
    async getNoahPatient(slug, xOrgContext) {
      const raw = await client.request<unknown>(
        'GET',
        `/api/cdr/noah/patients/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
      return parseWithSchema(
        noahClinicalReviewDetailResponseSchema,
        raw,
        'NoahClinicalReviewDetailResponse',
      ) as NoahClinicalReviewDetailResponse
    },
    async getNoahActionTree(slug, captureSlug, cursor, xOrgContext) {
      const raw = await client.request<unknown>(
        'GET',
        `/api/cdr/noah/patients/${encodeURIComponent(slug)}/actions/${encodeURIComponent(captureSlug)}/tree`,
        {
          ...ctx(xOrgContext),
          ...(cursor != null && cursor.length > 0 ? { query: { cursor } } : {}),
        },
      )
      return parseWithSchema(
        noahActionTreeResponseSchema,
        raw,
        'NoahActionTreeResponse',
      ) as NoahActionTreeResponse
    },
    async getNoahActionReadable(slug, captureSlug, xOrgContext) {
      const raw = await client.request<unknown>(
        'GET',
        `/api/cdr/noah/patients/${encodeURIComponent(slug)}/actions/${encodeURIComponent(captureSlug)}/readable`,
        ctx(xOrgContext),
      )
      return parseWithSchema(
        noahActionReadableResponseSchema,
        raw,
        'NoahActionReadableResponse',
      ) as NoahActionReadableResponse
    },
    async listPatients(query, xOrgContext) {
      const raw = await client.request<unknown>('GET', '/api/cdr/patients', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.q != null ? { q: query.q } : {}),
          ...(query?.page != null ? { page: query.page } : {}),
          ...(query?.limit != null ? { limit: query.limit } : {}),
          ...(query?.sort != null ? { sort: query.sort } : {}),
          ...(query?.order != null ? { order: query.order } : {}),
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
    async listVisits(query, xOrgContext) {
      const raw = await client.request<unknown>('GET', '/api/cdr/visits', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.q != null ? { q: query.q } : {}),
          ...(query?.patientSlug != null ? { patientSlug: query.patientSlug } : {}),
          ...(query?.locationSlug != null ? { locationSlug: query.locationSlug } : {}),
          ...(query?.staffSlug != null ? { staffSlug: query.staffSlug } : {}),
          ...(query?.status != null ? { status: query.status } : {}),
          ...(query?.scheduledFrom != null ? { scheduledFrom: query.scheduledFrom } : {}),
          ...(query?.scheduledTo != null ? { scheduledTo: query.scheduledTo } : {}),
          ...(query?.page != null ? { page: query.page } : {}),
          ...(query?.limit != null ? { limit: query.limit } : {}),
          ...(query?.sort != null ? { sort: query.sort } : {}),
          ...(query?.order != null ? { order: query.order } : {}),
          ...(query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : {}),
        },
      })
      return parseWithSchema(
        cdrVisitListResponseSchema,
        raw,
        'CdrVisitListResponse',
      ) as CdrVisitListResponse
    },
    async listPatientVisits(slug, query, xOrgContext) {
      const raw = await client.request<unknown>(
        'GET',
        `/api/cdr/patients/${encodeURIComponent(slug)}/visits`,
        {
          ...ctx(xOrgContext),
          query: {
            ...(query?.page != null ? { page: query.page } : {}),
            ...(query?.limit != null ? { limit: query.limit } : {}),
            ...(query?.sort != null ? { sort: query.sort } : {}),
            ...(query?.order != null ? { order: query.order } : {}),
          },
        },
      )
      return parseWithSchema(
        cdrPatientVisitListResponseSchema,
        raw,
        'CdrPatientVisitListResponse',
      ) as CdrPatientVisitListResponse
    },
    async getVisitUnaidedResults(patientSlug, visitSlug, xOrgContext, options) {
      const raw = await client.request<unknown>(
        'GET',
        `/api/cdr/patients/${encodeURIComponent(patientSlug)}/visits/${encodeURIComponent(visitSlug)}/unaided-results`,
        {
          ...ctx(xOrgContext),
          ...(options?.signal != null ? { signal: options.signal } : {}),
        },
      )
      return parseWithSchema(unaidedResultsCounselingDtoSchema, raw, 'UnaidedResultsCounselingDto')
    },
    async listPatientDevices(slug, query, xOrgContext) {
      const raw = await client.request<unknown>(
        'GET',
        `/api/cdr/patients/${encodeURIComponent(slug)}/devices`,
        {
          ...ctx(xOrgContext),
          query: {
            ...(query?.page != null ? { page: query.page } : {}),
            ...(query?.limit != null ? { limit: query.limit } : {}),
            ...(query?.sort != null ? { sort: query.sort } : {}),
            ...(query?.order != null ? { order: query.order } : {}),
          },
        },
      )
      return parseWithSchema(
        cdrPatientDeviceListResponseSchema,
        raw,
        'CdrPatientDeviceListResponse',
      ) as CdrPatientDeviceListResponse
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
    async listLineItems(query, xOrgContext) {
      const raw = await client.request<unknown>('GET', '/api/cdr/line-items', {
        ...ctx(xOrgContext),
        query: listQueryParams(query),
      })
      return parseWithSchema(
        cdrLineItemListResponseSchema,
        raw,
        'CdrLineItemListResponse',
      ) as CdrLineItemListResponse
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
    listAdjustmentTypeMappings(xOrgContext, options) {
      const examples = options?.includeExamples === false ? '?examples=0' : ''
      return client.request<CdrAdjustmentTypeMappingListResponse>(
        'GET',
        `/api/cdr/adjustment-type-mappings${examples}`,
        ctx(xOrgContext),
      )
    },
    putAdjustmentTypeMapping(body, xOrgContext) {
      return client.request<CdrAdjustmentTypeMappingListResponse>(
        'PUT',
        '/api/cdr/adjustment-type-mappings',
        { ...ctx(xOrgContext), body },
      )
    },
    deleteAdjustmentTypeMapping(slug, xOrgContext) {
      return client.request<CdrAdjustmentTypeMappingListResponse>(
        'DELETE',
        `/api/cdr/adjustment-type-mappings/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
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
    listEhrLists(xOrgContext) {
      return client.request<CdrEhrListsResponse>('GET', '/api/cdr/ehr-lists', ctx(xOrgContext))
    },
    listInboundDrops() {
      return client.request<CdrInboundDropsResponse>('GET', '/api/cdr/inbound-drops')
    },
    listInboundInbox() {
      return client.request<CdrInboundInboxResponse>('GET', '/api/cdr/inbound-inbox')
    },
    listSageExportAllowlist() {
      return client.request<SageExportAllowlistResponse>('GET', '/api/cdr/sage-export-allowlist')
    },
    putSageExportAllowlist(body) {
      return client.request<SageExportAllowlistResponse>('PUT', '/api/cdr/sage-export-allowlist', {
        body,
      })
    },
    listSageExportPublishes() {
      return client.request<SageExportPublishListResponse>('GET', '/api/cdr/sage-export-publishes')
    },
    patchEhrUser(slug, body, xOrgContext) {
      return client.request<CdrEhrUserResponse>(
        'PATCH',
        `/api/cdr/ehr-users/${encodeURIComponent(slug)}`,
        { ...ctx(xOrgContext), body },
      )
    },
    async listNoahDeleted(query, xOrgContext) {
      const raw = await client.request<unknown>('GET', '/api/cdr/noah/deleted', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.page != null ? { page: query.page } : {}),
          ...(query?.pageSize != null ? { pageSize: query.pageSize } : {}),
        },
      })
      return parseWithSchema(noahDeletedListResponseSchema, raw, 'NoahDeletedListResponse')
    },
    async getPatientNoahDeleted(slug, xOrgContext) {
      const raw = await client.request<unknown>(
        'GET',
        `/api/cdr/patients/${encodeURIComponent(slug)}/noah-deleted`,
        ctx(xOrgContext),
      )
      return parseWithSchema(noahDeletedChartResponseSchema, raw, 'NoahDeletedChartResponse')
    },
    async getPatientIntake(patientSlug, xOrgContext, options) {
      const raw = await client.request<unknown>(
        'GET',
        `/api/cdr/patients/${encodeURIComponent(patientSlug)}/intake`,
        { ...ctx(xOrgContext), ...(options?.signal != null ? { signal: options.signal } : {}) },
      )
      return parseWithSchema(patientIntakeChartResponseSchema, raw, 'PatientIntakeChartResponse')
    },
    async getPatientVisitIntake(patientSlug, visitSlug, xOrgContext, options) {
      const raw = await client.request<unknown>(
        'GET',
        `/api/cdr/patients/${encodeURIComponent(patientSlug)}/visits/${encodeURIComponent(visitSlug)}/intake`,
        { ...ctx(xOrgContext), ...(options?.signal != null ? { signal: options.signal } : {}) },
      )
      return parseWithSchema(
        patientIntakeForVisitResponseSchema,
        raw,
        'PatientIntakeForVisitResponse',
      )
    },
    async listUnmatchedIntakes(query, xOrgContext, options) {
      const raw = await client.request<unknown>('GET', '/api/cdr/unmatched-intakes', {
        ...ctx(xOrgContext),
        ...(options?.signal != null ? { signal: options.signal } : {}),
        query: {
          ...(query?.page != null ? { page: query.page } : {}),
          ...(query?.limit != null ? { limit: query.limit } : {}),
          ...(query?.sort != null ? { sort: query.sort } : {}),
          ...(query?.order != null ? { order: query.order } : {}),
        },
      })
      return parseWithSchema(unmatchedIntakeListResponseSchema, raw, 'UnmatchedIntakeListResponse')
    },
    async getMappingImpact(kind, xOrgContext) {
      const raw = await client.request<unknown>('GET', '/api/cdr/mapping-impact', {
        ...ctx(xOrgContext),
        query: { kind },
      })
      return parseWithSchema(mappingImpactResponseSchema, raw, 'MappingImpactResponse')
    },
  }
}
