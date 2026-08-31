import { useApiClient } from '@/providers/ApiClientProvider'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  PatchAutoSyncRequest,
  PatchPendingFullResyncRequest,
  PutBearerTokenRequest,
  SyncHarvestRequest,
} from '@quiver/types'

export function useOrgEhrConnection(orgSlug: string | undefined, enabled = true) {
  const client = useApiClient()
  return useQuery({
    queryKey: ['orgEhrConnection', orgSlug],
    queryFn: () => client.orgEhrConnections.get(orgSlug!),
    enabled: enabled && orgSlug != null && orgSlug.length > 0,
    refetchInterval: (query) => (query.state.data?.ingestRunning ? 2000 : false),
  })
}

export function useOrgEhrConnectionRuns(orgSlug: string | undefined, enabled = true) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useQuery({
    queryKey: ['orgEhrConnectionRuns', orgSlug],
    queryFn: async () => {
      const result = await client.orgEhrConnections.listRuns(orgSlug!, 20)
      const previous = qc.getQueryData<{ items: Array<{ status: string }> }>([
        'orgEhrConnectionRuns',
        orgSlug,
      ])
      const wasRunning = previous?.items.some((r) => r.status === 'running') ?? false
      const nowRunning = result.items.some((r) => r.status === 'running')
      if (wasRunning && !nowRunning) {
        void qc.invalidateQueries({ queryKey: ['orgEhrConnection', orgSlug] })
      }
      return result
    },
    enabled: enabled && orgSlug != null && orgSlug.length > 0,
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? []
      const running = items.some((r) => r.status === 'running')
      return running ? 2000 : false
    },
  })
}

export function usePutOrgEhrConnectionMutation(orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: PutBearerTokenRequest) => client.orgEhrConnections.put(orgSlug, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['orgEhrConnection', orgSlug] })
    },
  })
}

export function usePatchOrgEhrPendingFullResyncMutation(orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: PatchPendingFullResyncRequest) =>
      client.orgEhrConnections.patchPendingFullResync(orgSlug, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['orgEhrConnection', orgSlug] })
    },
  })
}

export function usePatchOrgEhrAutoSyncMutation(orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: PatchAutoSyncRequest) =>
      client.orgEhrConnections.patchAutoSync(orgSlug, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['orgEhrConnection', orgSlug] })
    },
  })
}

export function useDeleteOrgEhrConnectionMutation(orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => client.orgEhrConnections.remove(orgSlug),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['orgEhrConnection', orgSlug] })
      void qc.invalidateQueries({ queryKey: ['orgEhrConnectionRuns', orgSlug] })
    },
  })
}

export function useHydrateOrgEhrMetadataMutation(orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => client.orgEhrConnections.hydrateMetadata(orgSlug),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['orgEhrConnectionRuns', orgSlug] })
      void qc.invalidateQueries({ queryKey: ['orgEhrConnection', orgSlug] })
    },
  })
}

export function useTestOrgEhrConnectionMutation(orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => client.orgEhrConnections.test(orgSlug),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['orgEhrConnection', orgSlug] })
    },
  })
}

export function useSyncOrgEhrConnectionMutation(orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: SyncHarvestRequest = { mode: 'incremental' }) =>
      client.orgEhrConnections.sync(orgSlug, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['orgEhrConnectionRuns', orgSlug] })
      void qc.invalidateQueries({ queryKey: ['orgEhrConnection', orgSlug] })
    },
  })
}

export function useSyncOrgEhrAppointmentsFromMutation(orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (fromMoment: string) =>
      client.orgEhrConnections.syncAppointments(orgSlug, { fromMoment }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['orgEhrConnectionRuns', orgSlug] })
      void qc.invalidateQueries({ queryKey: ['orgEhrConnection', orgSlug] })
    },
  })
}

export function useImportOrgBillingCsvMutation(orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { csvText: string; fileName?: string }) =>
      client.orgEhrConnections.importBillingCsv(orgSlug, input.csvText, input.fileName),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['orgEhrConnectionRuns', orgSlug] })
    },
  })
}

export function useImportOrgPaymentsCsvMutation(orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { csvText: string; fileName?: string }) =>
      client.orgEhrConnections.importPaymentsCsv(orgSlug, input.csvText, input.fileName),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['orgEhrConnectionRuns', orgSlug] })
    },
  })
}

export function useImportOrgNoahKbXmlMutation(orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { xmlText: string; fileName?: string }) =>
      client.orgEhrConnections.importNoahKbXml(orgSlug, input.xmlText, input.fileName),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['orgEhrConnectionRuns', orgSlug] })
    },
  })
}

export function useSyncOrgEhrClinicalMeasuresMutation(orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => client.orgEhrConnections.syncClinicalMeasures(orgSlug),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['orgEhrConnectionRuns', orgSlug] })
      void qc.invalidateQueries({ queryKey: ['orgEhrConnection', orgSlug] })
    },
  })
}
