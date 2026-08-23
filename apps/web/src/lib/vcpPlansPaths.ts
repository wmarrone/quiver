/** Plans list/detail stay under `/admin/orgs/:slug` when an operator is in org context. */
export function vcpPlansPaths(pathname: string): {
  listPath: string
  detailPath: (planSlug: string) => string
} {
  const m = /^\/admin\/orgs\/([^/]+)/.exec(pathname)
  const listPath =
    m != null ? `/admin/orgs/${m[1]!}/vcp/plans` : '/vcp/plans'
  return {
    listPath,
    detailPath: (planSlug: string) => `${listPath}/${encodeURIComponent(planSlug)}`,
  }
}
