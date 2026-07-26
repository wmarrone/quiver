import type {
  OrgOperationalProfileResponse,
  PatchOrgOperationalProfileRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type OrgProfileApi = {
  get(xOrgContext?: string): Promise<OrgOperationalProfileResponse>
  update(
    body: PatchOrgOperationalProfileRequest,
    xOrgContext?: string,
  ): Promise<OrgOperationalProfileResponse>
  remove(xOrgContext?: string): Promise<void>
}

export function createOrgProfileApi(client: ApiRequester): OrgProfileApi {
  return {
    get(xOrgContext) {
      return client.request<OrgOperationalProfileResponse>(
        'GET',
        '/api/org-profile',
        ctx(xOrgContext),
      )
    },

    update(body, xOrgContext) {
      return client.request<OrgOperationalProfileResponse>('PATCH', '/api/org-profile', {
        ...ctx(xOrgContext),
        body,
      })
    },

    remove(xOrgContext) {
      return client.request<undefined>('DELETE', '/api/org-profile', ctx(xOrgContext))
    },
  }
}
