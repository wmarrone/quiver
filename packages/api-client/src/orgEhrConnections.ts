import type {
  CdrIngestionRunListResponse,
  OrgEhrInboundFilesResponse,
  OrgEhrConnectionImportBillingCsvResponse,
  OrgEhrConnectionImportNoahKbXmlResponse,
  OrgEhrConnectionImportPaymentsCsvResponse,
  OrgEhrConnectionResponse,
  OrgEhrConnectionSyncResponse,
  OrgEhrConnectionTestResponse,
  PutBearerTokenRequest,
  PatchAutoSyncRequest,
  PatchPendingFullResyncRequest,
  PatchPendingFileImportRequest,
  SyncAppointmentsFromRequest,
  SyncHarvestRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type OrgEhrConnectionsApi = {
  get(orgSlug: string): Promise<OrgEhrConnectionResponse>
  put(orgSlug: string, body: PutBearerTokenRequest): Promise<OrgEhrConnectionResponse>
  patchAutoSync(orgSlug: string, body: PatchAutoSyncRequest): Promise<OrgEhrConnectionResponse>
  patchPendingFullResync(
    orgSlug: string,
    body: PatchPendingFullResyncRequest,
  ): Promise<OrgEhrConnectionResponse>
  patchPendingFileImport(
    orgSlug: string,
    body: PatchPendingFileImportRequest,
  ): Promise<OrgEhrConnectionResponse>
  remove(orgSlug: string): Promise<void>
  test(orgSlug: string): Promise<OrgEhrConnectionTestResponse>
  hydrateMetadata(orgSlug: string): Promise<OrgEhrConnectionSyncResponse>
  sync(orgSlug: string, body?: SyncHarvestRequest): Promise<OrgEhrConnectionSyncResponse>
  syncAppointments(
    orgSlug: string,
    body: SyncAppointmentsFromRequest,
  ): Promise<OrgEhrConnectionSyncResponse>
  syncClinicalMeasures(orgSlug: string): Promise<OrgEhrConnectionSyncResponse>
  importBillingCsv(
    orgSlug: string,
    csvText: string,
    fileName?: string,
  ): Promise<OrgEhrConnectionImportBillingCsvResponse>
  importPaymentsCsv(
    orgSlug: string,
    csvText: string,
    fileName?: string,
  ): Promise<OrgEhrConnectionImportPaymentsCsvResponse>
  importNoahKbXml(
    orgSlug: string,
    xmlText: string,
    fileName?: string,
  ): Promise<OrgEhrConnectionImportNoahKbXmlResponse>
  listRuns(orgSlug: string, limit?: number): Promise<CdrIngestionRunListResponse>
  listInboundFiles(orgSlug: string): Promise<OrgEhrInboundFilesResponse>
}

export function createOrgEhrConnectionsApi(client: ApiRequester): OrgEhrConnectionsApi {
  const base = (orgSlug: string) => `/api/orgs/${encodeURIComponent(orgSlug)}/ehr-connection`
  return {
    get(orgSlug) {
      return client.request<OrgEhrConnectionResponse>('GET', base(orgSlug))
    },
    put(orgSlug, body) {
      return client.request<OrgEhrConnectionResponse>('PUT', base(orgSlug), { body })
    },
    patchAutoSync(orgSlug, body) {
      return client.request<OrgEhrConnectionResponse>('PATCH', `${base(orgSlug)}/auto-sync`, {
        body,
      })
    },
    patchPendingFullResync(orgSlug, body) {
      return client.request<OrgEhrConnectionResponse>('PATCH', `${base(orgSlug)}/full-resync`, {
        body,
      })
    },
    patchPendingFileImport(orgSlug, body) {
      return client.request<OrgEhrConnectionResponse>(
        'PATCH',
        `${base(orgSlug)}/pending-file-import`,
        { body },
      )
    },
    remove(orgSlug) {
      return client.request<void>('DELETE', base(orgSlug))
    },
    test(orgSlug) {
      return client.request<OrgEhrConnectionTestResponse>('POST', `${base(orgSlug)}/test`)
    },
    hydrateMetadata(orgSlug) {
      return client.request<OrgEhrConnectionSyncResponse>(
        'POST',
        `${base(orgSlug)}/hydrate-metadata`,
      )
    },
    sync(orgSlug, body) {
      return client.request<OrgEhrConnectionSyncResponse>('POST', `${base(orgSlug)}/sync`, {
        body: body ?? { mode: 'incremental' },
      })
    },
    syncAppointments(orgSlug, body) {
      return client.request<OrgEhrConnectionSyncResponse>(
        'POST',
        `${base(orgSlug)}/sync-appointments`,
        { body },
      )
    },
    syncClinicalMeasures(orgSlug) {
      return client.request<OrgEhrConnectionSyncResponse>(
        'POST',
        `${base(orgSlug)}/sync-clinical-measures`,
      )
    },
    importBillingCsv(orgSlug, csvText, fileName) {
      return client.request<OrgEhrConnectionImportBillingCsvResponse>(
        'POST',
        `${base(orgSlug)}/import-billing-csv`,
        {
          body: csvText,
          headers: {
            'Content-Type': 'text/csv',
            ...(fileName != null ? { 'X-Import-Filename': fileName } : {}),
          },
        },
      )
    },
    importPaymentsCsv(orgSlug, csvText, fileName) {
      return client.request<OrgEhrConnectionImportPaymentsCsvResponse>(
        'POST',
        `${base(orgSlug)}/import-payments-csv`,
        {
          body: csvText,
          headers: {
            'Content-Type': 'text/csv',
            ...(fileName != null ? { 'X-Import-Filename': fileName } : {}),
          },
        },
      )
    },
    importNoahKbXml(orgSlug, xmlText, fileName) {
      return client.request<OrgEhrConnectionImportNoahKbXmlResponse>(
        'POST',
        `${base(orgSlug)}/import-noah-kb-xml`,
        {
          body: xmlText,
          headers: {
            'Content-Type': 'text/xml',
            ...(fileName != null ? { 'X-Import-Filename': fileName } : {}),
          },
        },
      )
    },
    listRuns(orgSlug, limit) {
      return client.request<CdrIngestionRunListResponse>('GET', `${base(orgSlug)}/runs`, {
        query: limit != null ? { limit } : undefined,
      })
    },
    listInboundFiles(orgSlug) {
      return client.request<OrgEhrInboundFilesResponse>('GET', `${base(orgSlug)}/inbound-files`)
    },
  }
}
