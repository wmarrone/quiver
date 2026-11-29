import type {
  CreateVcpPlanFromBreakoutRequest,
  CreateVcpPlanGroupRequest,
  CreateVcpPlanRequest,
  CreateVcpPlanUnitRequest,
  PatchVcpPlanGroupRequest,
  PatchVcpPlanRequest,
  PatchVcpPlanUnitRequest,
  RefreshVcpPlanFromActualsRequest,
  SetVcpPlanStatusRequest,
  VcpPlanDetailResponse,
  VcpPlanListResponse,
  VcpPlanProjectResponse,
  VcpPlanRevisionListResponse,
  VcpPlanStatus,
  KpiHistoryResponse,
  KpiHistoryTreeResponse,
  VcpPlannerActualsQuery,
  VcpPlannerActualsResponse,
  VcpBindTargetsResponse,
} from '@quiver/types'
import { kpiHistoryResponse, vcpBindTargetsResponseSchema } from '@quiver/types'
import type { ApiRequester } from './client.js'
import { parseWithSchema } from './parseResponse.js'

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type VcpApi = {
  getPlannerBindTargets(xOrgContext?: string): Promise<VcpBindTargetsResponse>
  getPlannerActuals(
    query: VcpPlannerActualsQuery,
    xOrgContext?: string,
  ): Promise<VcpPlannerActualsResponse>
  getKpiHistory(
    query: {
      nodes?: string
      months?: number
      endMonth?: string
      includeCurrentMonth?: boolean
      includeBreakdown?: boolean
      kpiId?: string
      domain?: string
      kpiClass?: string
      pageSize?: number
      cursor?: string
    },
    xOrgContext?: string,
  ): Promise<KpiHistoryResponse>
  getKpiHistoryTree(xOrgContext?: string): Promise<KpiHistoryTreeResponse>
  listPlans(query?: { status?: VcpPlanStatus }, xOrgContext?: string): Promise<VcpPlanListResponse>
  createPlan(body: CreateVcpPlanRequest, xOrgContext?: string): Promise<VcpPlanDetailResponse>
  createPlanFromBreakout(
    body: CreateVcpPlanFromBreakoutRequest,
    xOrgContext?: string,
  ): Promise<VcpPlanDetailResponse>
  getPlan(slug: string, xOrgContext?: string): Promise<VcpPlanDetailResponse>
  patchPlan(
    slug: string,
    body: PatchVcpPlanRequest,
    xOrgContext?: string,
  ): Promise<VcpPlanDetailResponse>
  setPlanStatus(
    slug: string,
    body: SetVcpPlanStatusRequest,
    xOrgContext?: string,
  ): Promise<VcpPlanDetailResponse>
  deletePlan(slug: string, xOrgContext?: string): Promise<void>
  createPlanGroup(
    slug: string,
    body: CreateVcpPlanGroupRequest,
    xOrgContext?: string,
  ): Promise<VcpPlanDetailResponse>
  patchPlanGroup(
    slug: string,
    groupSlug: string,
    body: PatchVcpPlanGroupRequest,
    xOrgContext?: string,
  ): Promise<VcpPlanDetailResponse>
  deletePlanGroup(
    slug: string,
    groupSlug: string,
    xOrgContext?: string,
  ): Promise<VcpPlanDetailResponse>
  createPlanUnit(
    slug: string,
    body: CreateVcpPlanUnitRequest,
    xOrgContext?: string,
  ): Promise<VcpPlanDetailResponse>
  patchPlanUnit(
    slug: string,
    unitSlug: string,
    body: PatchVcpPlanUnitRequest,
    xOrgContext?: string,
  ): Promise<VcpPlanDetailResponse>
  deletePlanUnit(
    slug: string,
    unitSlug: string,
    xOrgContext?: string,
  ): Promise<VcpPlanDetailResponse>
  projectPlan(
    slug: string,
    query?: { months?: 12 | 24 | 36 | 60 },
    xOrgContext?: string,
  ): Promise<VcpPlanProjectResponse>
  refreshPlanFromActuals(
    slug: string,
    body: RefreshVcpPlanFromActualsRequest,
    xOrgContext?: string,
  ): Promise<VcpPlanDetailResponse>
  startPlanRevision(slug: string, xOrgContext?: string): Promise<VcpPlanDetailResponse>
  discardPlanDraftRevision(slug: string, xOrgContext?: string): Promise<VcpPlanDetailResponse>
  publishPlanRevision(slug: string, xOrgContext?: string): Promise<VcpPlanDetailResponse>
  listPlanRevisions(slug: string, xOrgContext?: string): Promise<VcpPlanRevisionListResponse>
  getPlanRevision(
    slug: string,
    revisionNumber: number,
    xOrgContext?: string,
  ): Promise<VcpPlanProjectResponse>
}

export function createVcpApi(client: ApiRequester): VcpApi {
  return {
    async getKpiHistory(query, xOrgContext) {
      const body = await client.request<unknown>('GET', '/api/vcp/kpi-history', {
        ...ctx(xOrgContext),
        query: {
          nodes: query.nodes,
          months: query.months,
          endMonth: query.endMonth,
          includeCurrentMonth: query.includeCurrentMonth === true ? 'true' : undefined,
          includeBreakdown: query.includeBreakdown === true ? 'true' : undefined,
          kpiId: query.kpiId,
          domain: query.domain,
          kpiClass: query.kpiClass,
          pageSize: query.pageSize,
          cursor: query.cursor,
        },
      })
      return kpiHistoryResponse.parse(body)
    },
    getKpiHistoryTree(xOrgContext) {
      return client.request<KpiHistoryTreeResponse>(
        'GET',
        '/api/vcp/kpi-history/tree',
        ctx(xOrgContext),
      )
    },
    async getPlannerBindTargets(xOrgContext) {
      const raw = await client.request<unknown>(
        'GET',
        '/api/vcp/planner/bind-targets',
        ctx(xOrgContext),
      )
      return parseWithSchema(vcpBindTargetsResponseSchema, raw, 'vcp.getPlannerBindTargets')
    },
    getPlannerActuals(query, xOrgContext) {
      return client.request<VcpPlannerActualsResponse>('GET', '/api/vcp/planner/actuals', {
        ...ctx(xOrgContext),
        query: {
          horizon: query.horizon,
          locationId: query.locationId,
          operatingUnitSlug: query.operatingUnitSlug,
          tagSlug: query.tagSlug,
        },
      })
    },
    listPlans(query, xOrgContext) {
      return client.request<VcpPlanListResponse>('GET', '/api/vcp/plans', {
        ...ctx(xOrgContext),
        query: query?.status != null ? { status: query.status } : undefined,
      })
    },
    createPlan(body, xOrgContext) {
      return client.request<VcpPlanDetailResponse>('POST', '/api/vcp/plans', {
        ...ctx(xOrgContext),
        body,
      })
    },
    createPlanFromBreakout(body, xOrgContext) {
      return client.request<VcpPlanDetailResponse>('POST', '/api/vcp/plans/from-breakout', {
        ...ctx(xOrgContext),
        body,
      })
    },
    getPlan(slug, xOrgContext) {
      return client.request<VcpPlanDetailResponse>(
        'GET',
        `/api/vcp/plans/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
    },
    patchPlan(slug, body, xOrgContext) {
      return client.request<VcpPlanDetailResponse>(
        'PATCH',
        `/api/vcp/plans/${encodeURIComponent(slug)}`,
        { ...ctx(xOrgContext), body },
      )
    },
    setPlanStatus(slug, body, xOrgContext) {
      return client.request<VcpPlanDetailResponse>(
        'POST',
        `/api/vcp/plans/${encodeURIComponent(slug)}/status`,
        { ...ctx(xOrgContext), body },
      )
    },
    deletePlan(slug, xOrgContext) {
      return client.request<void>('DELETE', `/api/vcp/plans/${encodeURIComponent(slug)}`, {
        ...ctx(xOrgContext),
      })
    },
    createPlanGroup(slug, body, xOrgContext) {
      return client.request<VcpPlanDetailResponse>(
        'POST',
        `/api/vcp/plans/${encodeURIComponent(slug)}/groups`,
        { ...ctx(xOrgContext), body },
      )
    },
    patchPlanGroup(slug, groupSlug, body, xOrgContext) {
      return client.request<VcpPlanDetailResponse>(
        'PATCH',
        `/api/vcp/plans/${encodeURIComponent(slug)}/groups/${encodeURIComponent(groupSlug)}`,
        { ...ctx(xOrgContext), body },
      )
    },
    deletePlanGroup(slug, groupSlug, xOrgContext) {
      return client.request<VcpPlanDetailResponse>(
        'DELETE',
        `/api/vcp/plans/${encodeURIComponent(slug)}/groups/${encodeURIComponent(groupSlug)}`,
        ctx(xOrgContext),
      )
    },
    createPlanUnit(slug, body, xOrgContext) {
      return client.request<VcpPlanDetailResponse>(
        'POST',
        `/api/vcp/plans/${encodeURIComponent(slug)}/units`,
        { ...ctx(xOrgContext), body },
      )
    },
    patchPlanUnit(slug, unitSlug, body, xOrgContext) {
      return client.request<VcpPlanDetailResponse>(
        'PATCH',
        `/api/vcp/plans/${encodeURIComponent(slug)}/units/${encodeURIComponent(unitSlug)}`,
        { ...ctx(xOrgContext), body },
      )
    },
    deletePlanUnit(slug, unitSlug, xOrgContext) {
      return client.request<VcpPlanDetailResponse>(
        'DELETE',
        `/api/vcp/plans/${encodeURIComponent(slug)}/units/${encodeURIComponent(unitSlug)}`,
        ctx(xOrgContext),
      )
    },
    projectPlan(slug, query, xOrgContext) {
      return client.request<VcpPlanProjectResponse>(
        'POST',
        `/api/vcp/plans/${encodeURIComponent(slug)}/project`,
        {
          ...ctx(xOrgContext),
          query: query?.months != null ? { months: query.months } : undefined,
        },
      )
    },
    refreshPlanFromActuals(slug, body, xOrgContext) {
      return client.request<VcpPlanDetailResponse>(
        'POST',
        `/api/vcp/plans/${encodeURIComponent(slug)}/refresh-from-actuals`,
        { ...ctx(xOrgContext), body },
      )
    },
    startPlanRevision(slug, xOrgContext) {
      return client.request<VcpPlanDetailResponse>(
        'POST',
        `/api/vcp/plans/${encodeURIComponent(slug)}/revisions`,
        ctx(xOrgContext),
      )
    },
    discardPlanDraftRevision(slug, xOrgContext) {
      return client.request<VcpPlanDetailResponse>(
        'DELETE',
        `/api/vcp/plans/${encodeURIComponent(slug)}/revisions/draft`,
        ctx(xOrgContext),
      )
    },
    publishPlanRevision(slug, xOrgContext) {
      return client.request<VcpPlanDetailResponse>(
        'POST',
        `/api/vcp/plans/${encodeURIComponent(slug)}/revisions/publish`,
        ctx(xOrgContext),
      )
    },
    listPlanRevisions(slug, xOrgContext) {
      return client.request<VcpPlanRevisionListResponse>(
        'GET',
        `/api/vcp/plans/${encodeURIComponent(slug)}/revisions`,
        ctx(xOrgContext),
      )
    },
    getPlanRevision(slug, revisionNumber, xOrgContext) {
      return client.request<VcpPlanProjectResponse>(
        'GET',
        `/api/vcp/plans/${encodeURIComponent(slug)}/revisions/${revisionNumber}`,
        ctx(xOrgContext),
      )
    },
  }
}
