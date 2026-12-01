import type {
  AssignableMasterDataResponse,
  OrgOperationalProfileResponse,
  PatchOrgOperationalProfileRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type OrgProfileGetQuery = {
  ownerPracticeSlug?: string
}

export type OrgProfileApi = {
  get(query?: OrgProfileGetQuery, xOrgContext?: string): Promise<OrgOperationalProfileResponse>
  /** Profile contact picker for the target org. Requires write access to that profile. */
  assignableContacts(
    query?: OrgProfileGetQuery,
    xOrgContext?: string,
  ): Promise<AssignableMasterDataResponse>
  update(
    body: PatchOrgOperationalProfileRequest,
    xOrgContext?: string,
  ): Promise<OrgOperationalProfileResponse>
  remove(query?: OrgProfileGetQuery, xOrgContext?: string): Promise<void>
}

export function createOrgProfileApi(client: ApiRequester): OrgProfileApi {
  return {
    get(query, xOrgContext) {
      const params = new URLSearchParams()
      if (query?.ownerPracticeSlug != null && query.ownerPracticeSlug.length > 0) {
        params.set('ownerPracticeSlug', query.ownerPracticeSlug)
      }
      const qs = params.toString()
      return client.request<OrgOperationalProfileResponse>(
        'GET',
        qs.length > 0 ? `/api/org-profile?${qs}` : '/api/org-profile',
        ctx(xOrgContext),
      )
    },

    assignableContacts(query, xOrgContext) {
      const params = new URLSearchParams()
      if (query?.ownerPracticeSlug != null && query.ownerPracticeSlug.length > 0) {
        params.set('ownerPracticeSlug', query.ownerPracticeSlug)
      }
      const qs = params.toString()
      return client.request<AssignableMasterDataResponse>(
        'GET',
        `/api/org-profile/assignable-contacts${qs.length > 0 ? `?${qs}` : ''}`,
        ctx(xOrgContext),
      )
    },

    update(body, xOrgContext) {
      return client.request<OrgOperationalProfileResponse>('PATCH', '/api/org-profile', {
        ...ctx(xOrgContext),
        body,
      })
    },

    remove(query, xOrgContext) {
      const params = new URLSearchParams()
      if (query?.ownerPracticeSlug != null && query.ownerPracticeSlug.length > 0) {
        params.set('ownerPracticeSlug', query.ownerPracticeSlug)
      }
      const qs = params.toString()
      return client.request<undefined>(
        'DELETE',
        qs.length > 0 ? `/api/org-profile?${qs}` : '/api/org-profile',
        ctx(xOrgContext),
      )
    },
  }
}
