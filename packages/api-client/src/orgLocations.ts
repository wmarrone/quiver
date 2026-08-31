import type {
  AttachLocationEhrLinkRequest,
  LocationEhrLinkListResponse,
  LocationEhrLinkResponse,
  LocationMergeResponse,
  LocationMergeRunResponse,
  MergeLocationRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type OrgLocationsApi = {
  listEhrLinks(orgSlug: string): Promise<LocationEhrLinkListResponse>
  attachEhrLink(
    orgSlug: string,
    locationSlug: string,
    body: AttachLocationEhrLinkRequest,
  ): Promise<LocationEhrLinkResponse>
  setCdrPrimary(
    orgSlug: string,
    locationSlug: string,
    linkSlug: string,
  ): Promise<LocationEhrLinkResponse>
  merge(
    orgSlug: string,
    sourceSlug: string,
    body: MergeLocationRequest,
  ): Promise<LocationMergeResponse>
  getMerge(orgSlug: string, runSlug: string): Promise<LocationMergeRunResponse>
}

export function createOrgLocationsApi(client: ApiRequester): OrgLocationsApi {
  const base = (orgSlug: string) => `/api/orgs/${encodeURIComponent(orgSlug)}`
  return {
    listEhrLinks(orgSlug) {
      return client.request<LocationEhrLinkListResponse>('GET', `${base(orgSlug)}/location-ehr-links`)
    },
    attachEhrLink(orgSlug, locationSlug, body) {
      return client.request<LocationEhrLinkResponse>(
        'POST',
        `${base(orgSlug)}/locations/${encodeURIComponent(locationSlug)}/ehr-links`,
        { body },
      )
    },
    setCdrPrimary(orgSlug, locationSlug, linkSlug) {
      return client.request<LocationEhrLinkResponse>(
        'PATCH',
        `${base(orgSlug)}/locations/${encodeURIComponent(locationSlug)}/ehr-links/${encodeURIComponent(linkSlug)}/cdr-primary`,
      )
    },
    merge(orgSlug, sourceSlug, body) {
      return client.request<LocationMergeResponse>(
        'POST',
        `${base(orgSlug)}/locations/${encodeURIComponent(sourceSlug)}/merge`,
        { body },
      )
    },
    getMerge(orgSlug, runSlug) {
      return client.request<LocationMergeRunResponse>(
        'GET',
        `${base(orgSlug)}/locations/merges/${encodeURIComponent(runSlug)}`,
      )
    },
  }
}
