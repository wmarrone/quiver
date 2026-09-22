import type {
  FinancialDashboardScopeQuery,
  FinancialDashboardView,
  FinancialForecastResponse,
  FinancialLedgerQuery,
  FinancialLedgerResponse,
  FinancialMonthToDateResponse,
  FinancialOpportunityVisitQuery,
  FinancialOpportunityVisitResponse,
  FinancialWorklistQuery,
  FinancialWorklistResponse,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

function scopeQuery(query?: FinancialDashboardScopeQuery) {
  if (query == null) return undefined
  return {
    locationId: query.locationId,
    operatingUnitSlug: query.operatingUnitSlug,
    tagSlug: query.tagSlug,
    practiceSlug: query.practiceSlug,
  }
}

export type FinancialDashboardApi = {
  getMonthToDate(
    view: FinancialDashboardView,
    query?: FinancialDashboardScopeQuery,
    xOrgContext?: string,
  ): Promise<FinancialMonthToDateResponse>
  getForecast(
    view: FinancialDashboardView,
    query?: FinancialDashboardScopeQuery,
    xOrgContext?: string,
  ): Promise<FinancialForecastResponse>
  getWorklist(
    view: FinancialDashboardView,
    query: FinancialWorklistQuery,
    xOrgContext?: string,
  ): Promise<FinancialWorklistResponse>
  getLedger(
    view: FinancialDashboardView,
    query: FinancialLedgerQuery,
    xOrgContext?: string,
  ): Promise<FinancialLedgerResponse>
  getOpportunityVisits(
    view: FinancialDashboardView,
    query?: FinancialOpportunityVisitQuery,
    xOrgContext?: string,
  ): Promise<FinancialOpportunityVisitResponse>
}

export function createFinancialDashboardApi(client: ApiRequester): FinancialDashboardApi {
  return {
    getMonthToDate(view, query, xOrgContext) {
      return client.request<FinancialMonthToDateResponse>(
        'GET',
        `/api/financial/${view}/month-to-date`,
        { ...ctx(xOrgContext), query: scopeQuery(query) },
      )
    },
    getForecast(view, query, xOrgContext) {
      return client.request<FinancialForecastResponse>('GET', `/api/financial/${view}/forecast`, {
        ...ctx(xOrgContext),
        query: scopeQuery(query),
      })
    },
    getWorklist(view, query, xOrgContext) {
      return client.request<FinancialWorklistResponse>('GET', `/api/financial/${view}/worklist`, {
        ...ctx(xOrgContext),
        query: {
          ...scopeQuery(query),
          kind: query.kind,
          page: query.page,
          limit: query.limit,
        },
      })
    },
    getLedger(view, query, xOrgContext) {
      return client.request<FinancialLedgerResponse>('GET', `/api/financial/${view}/ledger`, {
        ...ctx(xOrgContext),
        query: {
          ...scopeQuery(query),
          kind: query.kind,
          page: query.page,
          limit: query.limit,
        },
      })
    },
    getOpportunityVisits(view, query, xOrgContext) {
      return client.request<FinancialOpportunityVisitResponse>(
        'GET',
        `/api/financial/${view}/opportunity-visits`,
        {
          ...ctx(xOrgContext),
          query: {
            ...scopeQuery(query),
            page: query?.page,
            limit: query?.limit,
          },
        },
      )
    },
  }
}
