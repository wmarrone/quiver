import type { ContactResponse, CreateContactRequest, PatchContactRequest } from '@quiver/types'
import type { ApiRequester } from './client.js'

export type ContactListQuery = {
  includeDeactivated?: boolean
}

export type ContactGetQuery = {
  includeDeactivated?: boolean
}

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type ContactsApi = {
  list(query?: ContactListQuery, xOrgContext?: string): Promise<ContactResponse[]>
  create(body: CreateContactRequest, xOrgContext?: string): Promise<ContactResponse>
  get(slug: string, query?: ContactGetQuery, xOrgContext?: string): Promise<ContactResponse>
  update(slug: string, body: PatchContactRequest, xOrgContext?: string): Promise<ContactResponse>
  remove(slug: string, xOrgContext?: string): Promise<void>
}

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

    create(body, xOrgContext) {
      return client.request<ContactResponse>('POST', '/api/contacts', {
        ...ctx(xOrgContext),
        body,
      })
    },

    get(slug, query, xOrgContext) {
      return client.request<ContactResponse>('GET', `/api/contacts/${encodeURIComponent(slug)}`, {
        ...ctx(xOrgContext),
        query:
          query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : undefined,
      })
    },

    update(slug, body, xOrgContext) {
      return client.request<ContactResponse>('PATCH', `/api/contacts/${encodeURIComponent(slug)}`, {
        ...ctx(xOrgContext),
        body,
      })
    },

    remove(slug, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/contacts/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
    },
  }
}
