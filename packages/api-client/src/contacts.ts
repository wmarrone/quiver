import type { ContactResponse } from '@quiver/types'
import type { ApiRequester } from './client.js'

export type ContactListQuery = {
  includeDeactivated?: boolean
}

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type ContactsApi = {
  list(query?: ContactListQuery, xOrgContext?: string): Promise<ContactResponse[]>
}

/** Minimal contacts client for operational UI selectors (full CRUD deferred). */
export function createContactsApi(client: ApiRequester): ContactsApi {
  return {
    list(query, xOrgContext) {
      return client.request<ContactResponse[]>('GET', '/api/contacts', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : {}),
        },
      })
    },
  }
}
