import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type {
  CreateExternalCredentialRequest,
  CredentialTypeKey,
  ExternalCredentialHostTypeKey,
  ExternalCredentialResponse,
  PatchExternalCredentialRequest,
  RotateExternalCredentialSecretRequest,
} from '@quiver/types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function useExternalCredentialsForHost(
  hostType: ExternalCredentialHostTypeKey,
  hostSlug: string | undefined,
  options?: { includeDeactivated?: boolean },
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const includeDeactivated = options?.includeDeactivated === true
  const enabled = hostSlug != null && hostSlug.length > 0
  return useQuery({
    queryKey: [
      'external-credentials',
      {
        hostType,
        hostSlug: hostSlug ?? null,
        includeDeactivated,
        xOrgContext: xOrgContext ?? null,
      },
    ],
    queryFn: () =>
      client.externalCredentials.list(
        { hostType, hostSlug: hostSlug!, includeDeactivated },
        xOrgContext,
      ),
    enabled,
  })
}

/** Credentials linked to a specific vendor contract (`linked_vendor_contract_id`). */
export function useLinkedExternalCredentials(
  contractSlug: string | undefined,
  options?: { includeDeactivated?: boolean; enabled?: boolean },
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const includeDeactivated = options?.includeDeactivated === true
  const enabled = (options?.enabled ?? true) && contractSlug != null && contractSlug.length > 0
  return useQuery({
    queryKey: [
      'external-credentials',
      {
        linkedContractSlug: contractSlug ?? null,
        includeDeactivated,
        xOrgContext: xOrgContext ?? null,
      },
    ],
    queryFn: async () => {
      const rows = await client.externalCredentials.list(
        { linkedContractSlug: contractSlug!, includeDeactivated },
        xOrgContext,
      )
      // Defensive client-side filter: tolerates an older API that ignores `linkedContractSlug`.
      return rows.filter(
        (c) => c.linkedContract?.visible === true && c.linkedContract.slug === contractSlug,
      )
    },
    enabled,
  })
}

/** Org-wide Directory registry (all hosts in visible scope). */
export function useOrgExternalCredentials(options?: {
  includeDeactivated?: boolean
  credentialType?: CredentialTypeKey
}) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const includeDeactivated = options?.includeDeactivated === true
  const credentialType = options?.credentialType
  return useQuery({
    queryKey: [
      'external-credentials',
      {
        scope: 'org',
        includeDeactivated,
        credentialType: credentialType ?? null,
        xOrgContext: xOrgContext ?? null,
      },
    ],
    queryFn: () =>
      client.externalCredentials.list(
        {
          includeDeactivated,
          ...(credentialType != null ? { credentialType } : {}),
        },
        xOrgContext,
      ),
  })
}

export function useExternalCredentialRotations(slug: string | undefined) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const enabled = slug != null && slug.length > 0
  return useQuery({
    queryKey: [
      'external-credential-rotations',
      { slug: slug ?? null, xOrgContext: xOrgContext ?? null },
    ],
    queryFn: () => client.externalCredentials.listRotations(slug!, xOrgContext),
    enabled,
  })
}

export function useCreateExternalCredentialMutation() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: CreateExternalCredentialRequest) =>
      client.externalCredentials.create(body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['external-credentials'] })
    },
  })
}

export function usePatchExternalCredentialMutation() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ slug, body }: { slug: string; body: PatchExternalCredentialRequest }) =>
      client.externalCredentials.update(slug, body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['external-credentials'] })
    },
  })
}

export function useRotateExternalCredentialMutation() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ slug, body }: { slug: string; body: RotateExternalCredentialSecretRequest }) =>
      client.externalCredentials.rotateSecret(slug, body, xOrgContext),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ['external-credentials'] })
      void qc.invalidateQueries({
        queryKey: ['external-credential-rotations', { slug: vars.slug }],
      })
    },
  })
}

export function useRevealExternalCredentialMutation() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (slug: string) => client.externalCredentials.reveal(slug, xOrgContext),
  })
}

export function useDeactivateExternalCredentialMutation() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (slug: string) => client.externalCredentials.remove(slug, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['external-credentials'] })
    },
  })
}

export type { ExternalCredentialResponse }
