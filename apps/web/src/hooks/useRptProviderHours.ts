import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type {
  ApplyRptSetupSuggestionsRequest,
  CreateRptProviderAssignmentRequest,
  PatchRptProviderAssignmentRequest,
  PutRptLocationMonthlyHoursRequest,
  RecomputeRptLocationMonthlyHoursRequest,
  RptSetupSuggestionsQuery,
} from '@quiver/types'
import type { RptLocationMonthlyHoursQuery } from '@quiver/api-client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function useRptProvidersQuery() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['rpt', 'providers', xOrgContext ?? null],
    queryFn: () => client.rpt.listProviders(xOrgContext),
  })
}

export function useRptProviderAssignmentsQuery() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['rpt', 'provider-assignments', xOrgContext ?? null],
    queryFn: () => client.rpt.listProviderAssignments(xOrgContext),
  })
}

export function useRptLocationMonthlyHoursQuery(query: RptLocationMonthlyHoursQuery) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['rpt', 'location-monthly-hours', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.rpt.listLocationMonthlyHours(query, xOrgContext),
    placeholderData: (previousData) => previousData,
  })
}

export function useCreateRptProviderAssignmentMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: CreateRptProviderAssignmentRequest) =>
      client.rpt.createProviderAssignment(body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['rpt'] })
    },
  })
}

export function useRemoveRptProviderAssignmentMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (slug: string) => client.rpt.removeProviderAssignment(slug, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['rpt'] })
    },
  })
}

export function usePatchRptProviderAssignmentMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: ({ slug, body }: { slug: string; body: PatchRptProviderAssignmentRequest }) =>
      client.rpt.patchProviderAssignment(slug, body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['rpt'] })
    },
  })
}

export function usePutRptLocationMonthlyHoursMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: ({
      locationSlug,
      year,
      month,
      body,
    }: {
      locationSlug: string
      year: number
      month: number
      body: PutRptLocationMonthlyHoursRequest
    }) => client.rpt.putLocationMonthlyHours(locationSlug, year, month, body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['rpt'] })
    },
  })
}

export function useRecomputeRptLocationMonthlyHoursMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: RecomputeRptLocationMonthlyHoursRequest) =>
      client.rpt.recomputeLocationMonthlyHours(body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['rpt'] })
    },
  })
}

export function rptSetupSuggestionsQueryKey(
  query: RptSetupSuggestionsQuery,
  xOrgContext: string | null | undefined,
) {
  return ['rpt', 'setup-suggestions', { ...query, xOrgContext: xOrgContext ?? null }] as const
}

export function useRptSetupSuggestionsQuery(query: RptSetupSuggestionsQuery = {}, enabled = true) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: rptSetupSuggestionsQueryKey(query, xOrgContext),
    queryFn: () => client.rpt.getProviderAssignmentSuggestions(query, xOrgContext),
    enabled,
  })
}

export function useApplyRptSetupSuggestionsMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: ApplyRptSetupSuggestionsRequest) =>
      client.rpt.applyProviderAssignmentSuggestions(body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['rpt'] })
      void qc.invalidateQueries({ queryKey: ['locations'] })
      void qc.invalidateQueries({ queryKey: ['cdr', 'appointment-types'] })
    },
  })
}

export function trailingTwelveMonthRange(asOf = new Date()): { from: string; to: string } {
  const endYear = asOf.getUTCFullYear()
  const endMonth = asOf.getUTCMonth() + 1
  let year = endYear
  let month = endMonth - 11
  while (month <= 0) {
    month += 12
    year -= 1
  }
  const pad = (n: number) => String(n).padStart(2, '0')
  return {
    from: `${year}-${pad(month)}`,
    to: `${endYear}-${pad(endMonth)}`,
  }
}
