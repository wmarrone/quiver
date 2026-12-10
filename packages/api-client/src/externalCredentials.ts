import type {
  CreateExternalCredentialRequest,
  CredentialTypeKey,
  ExternalCredentialResponse,
  ExternalCredentialRotationResponse,
  PatchExternalCredentialRequest,
  RevealExternalCredentialResponse,
  RotateExternalCredentialSecretRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type ExternalCredentialListQuery = {
  /** When both hostType and hostSlug are set, list is host-scoped. Omit both for org registry. */
  hostType?: string
  hostSlug?: string
  /** Filter credentials linked to a specific vendor contract (mutually exclusive with hostType/hostSlug). */
  linkedContractSlug?: string
  /** Optional filter on org-wide registry by credential type key. */
  credentialType?: CredentialTypeKey
  includeDeactivated?: boolean
}

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type ExternalCredentialsApi = {
  list(
    query: ExternalCredentialListQuery,
    xOrgContext?: string,
  ): Promise<ExternalCredentialResponse[]>
  create(
    body: CreateExternalCredentialRequest,
    xOrgContext?: string,
  ): Promise<ExternalCredentialResponse>
  update(
    slug: string,
    body: PatchExternalCredentialRequest,
    xOrgContext?: string,
  ): Promise<ExternalCredentialResponse>
  rotateSecret(
    slug: string,
    body: RotateExternalCredentialSecretRequest,
    xOrgContext?: string,
  ): Promise<ExternalCredentialResponse>
  listRotations(slug: string, xOrgContext?: string): Promise<ExternalCredentialRotationResponse[]>
  reveal(slug: string, xOrgContext?: string): Promise<RevealExternalCredentialResponse>
  remove(slug: string, xOrgContext?: string): Promise<void>
}

export function createExternalCredentialsApi(client: ApiRequester): ExternalCredentialsApi {
  return {
    list(query, xOrgContext) {
      return client.request<ExternalCredentialResponse[]>('GET', '/api/external-credentials', {
        ...ctx(xOrgContext),
        query: {
          ...(query.hostType != null ? { hostType: query.hostType } : {}),
          ...(query.hostSlug != null ? { hostSlug: query.hostSlug } : {}),
          ...(query.linkedContractSlug != null
            ? { linkedContractSlug: query.linkedContractSlug }
            : {}),
          ...(query.credentialType != null ? { credentialType: query.credentialType } : {}),
          ...(query.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : {}),
        },
      })
    },

    create(body, xOrgContext) {
      return client.request<ExternalCredentialResponse>('POST', '/api/external-credentials', {
        ...ctx(xOrgContext),
        body,
      })
    },

    update(slug, body, xOrgContext) {
      return client.request<ExternalCredentialResponse>(
        'PATCH',
        `/api/external-credentials/${encodeURIComponent(slug)}`,
        { ...ctx(xOrgContext), body },
      )
    },

    rotateSecret(slug, body, xOrgContext) {
      return client.request<ExternalCredentialResponse>(
        'PUT',
        `/api/external-credentials/${encodeURIComponent(slug)}/secret`,
        { ...ctx(xOrgContext), body },
      )
    },

    listRotations(slug, xOrgContext) {
      return client.request<ExternalCredentialRotationResponse[]>(
        'GET',
        `/api/external-credentials/${encodeURIComponent(slug)}/rotations`,
        ctx(xOrgContext),
      )
    },

    reveal(slug, xOrgContext) {
      return client.request<RevealExternalCredentialResponse>(
        'POST',
        `/api/external-credentials/${encodeURIComponent(slug)}/reveal`,
        { ...ctx(xOrgContext), body: {} },
      )
    },

    remove(slug, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/external-credentials/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
    },
  }
}
