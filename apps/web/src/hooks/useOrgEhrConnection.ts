import { useApiClient } from '@/providers/ApiClientProvider'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  OrgEhrConnectionResponse,
  PatchAutoSyncRequest,
  PatchPendingFileImportRequest,
  PutBearerTokenRequest,
  SyncHarvestRequest,
} from '@quiver/types'

export function orgEhrConnectionRefetchInterval(
  data: OrgEhrConnectionResponse | undefined,
): number | false {
  if (data?.ingestRunning) return 2000
  if (data?.autoSync?.pendingFileImportAt != null) return 15_000
  return false
}

export function orgEhrConnectionRunsRefetchInterval(
  items: Array<{ status: string }> | undefined,
  connection: OrgEhrConnectionResponse | undefined,
): number | false {
  if (items?.some((r) => r.status === 'running')) return 2000
  if (connection?.autoSync?.pendingFileImportAt != null) return 15_000
  return false
}

/**
 * When the connection goes idle (or the due-now flag clears), inbound-files
 * polling stops. Invalidate so File pipeline gets a final refetch instead of
 * leaving `importing` / not-started rows on screen.
 */
export function shouldInvalidateOrgEhrInboundFiles(
  previous: OrgEhrConnectionResponse | undefined,
  next: OrgEhrConnectionResponse,
): boolean {
  if (previous == null) return false
  if (next.ingestRunning && !previous.ingestRunning) return true
  if (previous.ingestRunning && !next.ingestRunning) return true
  return (
    previous.autoSync?.pendingFileImportAt != null && next.autoSync?.pendingFileImportAt == null
  )
}

export function useOrgEhrConnection(orgSlug: string | undefined, enabled = true) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useQuery({
    queryKey: ['orgEhrConnection', orgSlug],
    queryFn: async () => {
      const result = await client.orgEhrConnections.get(orgSlug!)
      const previous = qc.getQueryData<OrgEhrConnectionResponse>(['orgEhrConnection', orgSlug])
      if (result.ingestRunning && !previous?.ingestRunning) {
        void qc.invalidateQueries({ queryKey: ['orgEhrConnectionRuns', orgSlug] })
      }
      if (shouldInvalidateOrgEhrInboundFiles(previous, result)) {
        void qc.invalidateQueries({ queryKey: ['orgEhrInboundFiles', orgSlug] })
      }
      return result
    },
    enabled: enabled && orgSlug != null && orgSlug.length > 0,
    refetchInterval: (query) => orgEhrConnectionRefetchInterval(query.state.data),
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
        void qc.invalidateQueries({ queryKey: ['orgEhrInboundFiles', orgSlug] })
      }
      return result
    },
    enabled: enabled && orgSlug != null && orgSlug.length > 0,
    refetchInterval: (query) =>
      orgEhrConnectionRunsRefetchInterval(
        query.state.data?.items,
        qc.getQueryData<OrgEhrConnectionResponse>(['orgEhrConnection', orgSlug]),
      ),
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

export function usePatchOrgEhrPendingFileImportMutation(orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: PatchPendingFileImportRequest) =>
      client.orgEhrConnections.patchPendingFileImport(orgSlug, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['orgEhrConnection', orgSlug] })
      void qc.invalidateQueries({ queryKey: ['orgEhrConnectionRuns', orgSlug] })
      void qc.invalidateQueries({ queryKey: ['orgEhrInboundFiles', orgSlug] })
    },
  })
}

export function useOrgEhrInboundFiles(orgSlug: string | undefined, enabled = true) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useQuery({
    queryKey: ['orgEhrInboundFiles', orgSlug],
    queryFn: () => client.orgEhrConnections.listInboundFiles(orgSlug!),
    enabled: enabled && orgSlug != null && orgSlug.length > 0,
    refetchInterval: () =>
      orgEhrConnectionRefetchInterval(
        qc.getQueryData<OrgEhrConnectionResponse>(['orgEhrConnection', orgSlug]),
      ),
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
