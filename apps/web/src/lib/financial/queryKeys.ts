import type {
  FinancialDashboardScopeQuery,
  FinancialDashboardView,
  FinancialLedgerKind,
  FinancialWorklistKind,
} from '@quiver/types'

export function financialMonthToDateQueryKey(args: {
  view: FinancialDashboardView
  orgSlug: string | null
  xOrgContext: string | null
  scope?: FinancialDashboardScopeQuery
}) {
  return [
    'financial',
    'month-to-date',
    args.view,
    args.orgSlug,
    args.xOrgContext,
    args.scope?.locationId ?? null,
    args.scope?.operatingUnitSlug ?? null,
    args.scope?.tagSlug ?? null,
    args.scope?.practiceSlug ?? null,
  ] as const
}

export function financialForecastQueryKey(args: {
  view: FinancialDashboardView
  orgSlug: string | null
  xOrgContext: string | null
  scope?: FinancialDashboardScopeQuery
}) {
  return [
    'financial',
    'forecast',
    args.view,
    args.orgSlug,
    args.xOrgContext,
    args.scope?.locationId ?? null,
    args.scope?.operatingUnitSlug ?? null,
    args.scope?.tagSlug ?? null,
    args.scope?.practiceSlug ?? null,
  ] as const
}

export function financialWorklistQueryKey(args: {
  view: FinancialDashboardView
  orgSlug: string | null
  xOrgContext: string | null
  kind: FinancialWorklistKind
  page: number
  pageSize: number
  scope?: FinancialDashboardScopeQuery
}) {
  return [
    'financial',
    'worklist',
    args.view,
    args.orgSlug,
    args.xOrgContext,
    args.kind,
    args.page,
    args.pageSize,
    args.scope?.locationId ?? null,
    args.scope?.operatingUnitSlug ?? null,
    args.scope?.tagSlug ?? null,
    args.scope?.practiceSlug ?? null,
  ] as const
}

export function financialLedgerQueryKey(args: {
  view: FinancialDashboardView
  orgSlug: string | null
  xOrgContext: string | null
  kind: FinancialLedgerKind
  page: number
  pageSize: number
  scope?: FinancialDashboardScopeQuery
}) {
  return [
    'financial',
    'ledger',
    args.view,
    args.orgSlug,
    args.xOrgContext,
    args.kind,
    args.page,
    args.pageSize,
    args.scope?.locationId ?? null,
    args.scope?.operatingUnitSlug ?? null,
    args.scope?.tagSlug ?? null,
    args.scope?.practiceSlug ?? null,
  ] as const
}

export function financialOpportunityVisitsQueryKey(args: {
  view: FinancialDashboardView
  orgSlug: string | null
  xOrgContext: string | null
  page: number
  pageSize: number
  scope?: FinancialDashboardScopeQuery
}) {
  return [
    'financial',
    'opportunity-visits',
    args.view,
    args.orgSlug,
    args.xOrgContext,
    args.page,
    args.pageSize,
    args.scope?.locationId ?? null,
    args.scope?.operatingUnitSlug ?? null,
    args.scope?.tagSlug ?? null,
    args.scope?.practiceSlug ?? null,
  ] as const
}
