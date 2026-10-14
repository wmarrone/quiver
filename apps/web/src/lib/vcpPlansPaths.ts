/** Plans list/detail stay under `/admin/orgs/:slug` when an operator is in org context. */
export function vcpPlansPaths(pathname: string): {
  listPath: string
  detailPath: (planSlug: string) => string
  unitPath: (planSlug: string, unitSlug: string) => string
} {
  const m = /^\/admin\/orgs\/([^/]+)/.exec(pathname)
  const listPath = m != null ? `/admin/orgs/${m[1]!}/vcp/plans` : '/vcp/plans'
  const detailPath = (planSlug: string) => `${listPath}/${encodeURIComponent(planSlug)}`
  return {
    listPath,
    detailPath,
    unitPath: (planSlug: string, unitSlug: string) =>
      `${detailPath(planSlug)}/units/${encodeURIComponent(unitSlug)}`,
  }
}
