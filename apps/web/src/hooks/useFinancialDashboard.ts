import { useQuery } from '@tanstack/react-query'
import type {
  FinancialDashboardScopeQuery,
  FinancialDashboardView,
  FinancialLedgerKind,
  FinancialWorklistKind,
} from '@quiver/types'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useOrgContext } from '@/hooks/useOrgContext'
import { useSessionQuery } from '@/hooks/useSession'
import {
  financialForecastQueryKey,
  financialLedgerQueryKey,
  financialMonthToDateQueryKey,
  financialOpportunityVisitsQueryKey,
  financialWorklistQueryKey,
} from '@/lib/financial/queryKeys'

export function useFinancialMonthToDate(
  view: FinancialDashboardView,
  scope?: FinancialDashboardScopeQuery,
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const session = useSessionQuery()
  const orgSlug = session.data?.principal?.orgSlug ?? null
  return useQuery({
    queryKey: financialMonthToDateQueryKey({
      view,
      orgSlug,
      xOrgContext: xOrgContext ?? null,
      scope,
    }),
    queryFn: () => client.financialDashboard.getMonthToDate(view, scope, xOrgContext),
    enabled: session.data?.principal != null,
  })
}

export function useFinancialForecast(
  view: FinancialDashboardView,
  scope?: FinancialDashboardScopeQuery,
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const session = useSessionQuery()
  const orgSlug = session.data?.principal?.orgSlug ?? null
  return useQuery({
    queryKey: financialForecastQueryKey({
      view,
      orgSlug,
      xOrgContext: xOrgContext ?? null,
      scope,
    }),
    queryFn: () => client.financialDashboard.getForecast(view, scope, xOrgContext),
    enabled: session.data?.principal != null,
  })
}

export function useFinancialWorklist(
  view: FinancialDashboardView,
  kind: FinancialWorklistKind,
  page: number,
  pageSize: number,
  enabled: boolean,
  scope?: FinancialDashboardScopeQuery,
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const session = useSessionQuery()
  const orgSlug = session.data?.principal?.orgSlug ?? null
  return useQuery({
    queryKey: financialWorklistQueryKey({
      view,
      orgSlug,
      xOrgContext: xOrgContext ?? null,
      kind,
      page,
      pageSize,
      scope,
    }),
    queryFn: () =>
      client.financialDashboard.getWorklist(
        view,
        { ...scope, kind, page, limit: pageSize },
        xOrgContext,
      ),
    enabled: enabled && session.data?.principal != null,
  })
}

export function useFinancialLedger(
  view: FinancialDashboardView,
  kind: FinancialLedgerKind,
  page: number,
  pageSize: number,
  enabled: boolean,
  scope?: FinancialDashboardScopeQuery,
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const session = useSessionQuery()
  const orgSlug = session.data?.principal?.orgSlug ?? null
  return useQuery({
    queryKey: financialLedgerQueryKey({
      view,
      orgSlug,
      xOrgContext: xOrgContext ?? null,
      kind,
      page,
      pageSize,
      scope,
    }),
    queryFn: () =>
      client.financialDashboard.getLedger(
        view,
        {
          ...scope,
          kind,
          page: pageSize < 1 ? 1 : page,
          limit: pageSize < 1 ? 'all' : pageSize,
        },
        xOrgContext,
      ),
    enabled: enabled && session.data?.principal != null,
  })
}

export function useFinancialOpportunityVisits(
  view: FinancialDashboardView,
  page: number,
  pageSize: number,
  enabled: boolean,
  scope?: FinancialDashboardScopeQuery,
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const session = useSessionQuery()
  const orgSlug = session.data?.principal?.orgSlug ?? null
  return useQuery({
    queryKey: financialOpportunityVisitsQueryKey({
      view,
      orgSlug,
      xOrgContext: xOrgContext ?? null,
      page,
      pageSize,
      scope,
    }),
    queryFn: () =>
      client.financialDashboard.getOpportunityVisits(
        view,
        { ...scope, page, limit: pageSize },
        xOrgContext,
      ),
    enabled: enabled && session.data?.principal != null,
  })
}
