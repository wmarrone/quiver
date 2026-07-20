import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { OpsLicenseListQuery } from '@quiver/api-client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function useOpsLicensesList(query: OpsLicenseListQuery = {}) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['ops-licenses', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.opsLicenses.list(query, xOrgContext),
  })
}

export function useCreateOpsLicenseMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: Parameters<typeof client.opsLicenses.create>[0]) =>
      client.opsLicenses.create(body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['ops-licenses'] })
    },
  })
}

export function useUpdateOpsLicenseMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: ({
      slug,
      body,
    }: {
      slug: string
      body: Parameters<typeof client.opsLicenses.update>[1]
    }) => client.opsLicenses.update(slug, body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['ops-licenses'] })
    },
  })
}

export function useDeactivateOpsLicenseMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (slug: string) => client.opsLicenses.remove(slug, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['ops-licenses'] })
    },
  })
}
