import type {
  AuthDomainReconcileResponse,
  AuthDomainResponse,
  CreateAuthDomainRequest,
  PatchAuthDomainRequest,
  PostVerifyResponse,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type AuthDomainsApi = {
  listByOrg(orgSlug: string, xOrgContext?: string): Promise<AuthDomainResponse[]>
  createForOrg(
    orgSlug: string,
    body: CreateAuthDomainRequest,
    xOrgContext?: string,
  ): Promise<AuthDomainResponse>
  get(slug: string, xOrgContext?: string): Promise<AuthDomainResponse>
  patch(
    slug: string,
    body: PatchAuthDomainRequest,
    xOrgContext?: string,
  ): Promise<AuthDomainResponse>
  delete(slug: string, xOrgContext?: string): Promise<void>
  verify(slug: string, xOrgContext?: string): Promise<PostVerifyResponse>
  reconcile(xOrgContext?: string): Promise<AuthDomainReconcileResponse>
}

export function createAuthDomainsApi(client: ApiRequester): AuthDomainsApi {
  return {
    listByOrg(orgSlug, xOrgContext) {
      return client.request<AuthDomainResponse[]>(
        'GET',
        `/api/orgs/${encodeURIComponent(orgSlug)}/auth-domains`,
        ctx(xOrgContext),
      )
    },

    createForOrg(orgSlug, body, xOrgContext) {
      return client.request<AuthDomainResponse>(
        'POST',
        `/api/orgs/${encodeURIComponent(orgSlug)}/auth-domains`,
        { ...ctx(xOrgContext), body },
      )
    },

    get(slug, xOrgContext) {
      return client.request<AuthDomainResponse>(
        'GET',
        `/api/auth-domains/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
    },

    patch(slug, body, xOrgContext) {
      return client.request<AuthDomainResponse>(
        'PATCH',
        `/api/auth-domains/${encodeURIComponent(slug)}`,
        { ...ctx(xOrgContext), body },
      )
    },

    delete(slug, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/auth-domains/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
    },

    verify(slug, xOrgContext) {
      return client.request<PostVerifyResponse>(
        'POST',
        `/api/auth-domains/${encodeURIComponent(slug)}/verify`,
        ctx(xOrgContext),
      )
    },

    reconcile(xOrgContext) {
      return client.request<AuthDomainReconcileResponse>(
        'POST',
        '/api/internal/auth-domains/reconcile',
        ctx(xOrgContext),
      )
    },
  }
}
