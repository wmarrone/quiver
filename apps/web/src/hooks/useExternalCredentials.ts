import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type {
  CreateExternalCredentialRequest,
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

/** Org-wide Directory registry (all hosts in visible scope). */
export function useOrgExternalCredentials(options?: { includeDeactivated?: boolean }) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const includeDeactivated = options?.includeDeactivated === true
  return useQuery({
    queryKey: [
      'external-credentials',
      {
        scope: 'org',
        includeDeactivated,
        xOrgContext: xOrgContext ?? null,
      },
    ],
    queryFn: () =>
      client.externalCredentials.list({ includeDeactivated }, xOrgContext),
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
    mutationFn: ({
      slug,
      body,
    }: {
      slug: string
      body: RotateExternalCredentialSecretRequest
    }) => client.externalCredentials.rotateSecret(slug, body, xOrgContext),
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
