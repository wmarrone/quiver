import type {
  CdrIngestionRunListResponse,
  OrgEhrConnectionResponse,
  OrgEhrConnectionSyncResponse,
  OrgEhrConnectionTestResponse,
  PutBearerTokenRequest,
  SyncAppointmentsFromRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type OrgEhrConnectionsApi = {
  get(orgSlug: string): Promise<OrgEhrConnectionResponse>
  put(orgSlug: string, body: PutBearerTokenRequest): Promise<OrgEhrConnectionResponse>
  remove(orgSlug: string): Promise<void>
  test(orgSlug: string): Promise<OrgEhrConnectionTestResponse>
  sync(orgSlug: string): Promise<OrgEhrConnectionSyncResponse>
  syncAppointments(
    orgSlug: string,
    body: SyncAppointmentsFromRequest,
  ): Promise<OrgEhrConnectionSyncResponse>
  syncClinicalMeasures(orgSlug: string): Promise<OrgEhrConnectionSyncResponse>
  listRuns(orgSlug: string, limit?: number): Promise<CdrIngestionRunListResponse>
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
    remove(orgSlug) {
      return client.request<void>('DELETE', base(orgSlug))
    },
    test(orgSlug) {
      return client.request<OrgEhrConnectionTestResponse>('POST', `${base(orgSlug)}/test`)
    },
    sync(orgSlug) {
      return client.request<OrgEhrConnectionSyncResponse>('POST', `${base(orgSlug)}/sync`)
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
    listRuns(orgSlug, limit) {
      return client.request<CdrIngestionRunListResponse>('GET', `${base(orgSlug)}/runs`, {
        query: limit != null ? { limit } : undefined,
      })
    },
  }
}
