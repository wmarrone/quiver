/**
 * Customer Clinical Review / Bullseye Viewer paths that may send X-Org-Context
 * from the portfolio practice gate. Operator `/admin/orgs/:slug/...` is separate.
 * Bullseye simulator is platform-only and is excluded.
 */
export function isCustomerClinicalPath(pathname: string): boolean {
  if (pathname.startsWith('/admin/')) return false
  if (pathname === '/clinical-review' || pathname.startsWith('/clinical-review/')) return true
  if (pathname === '/bullseye') return true
  if (pathname.startsWith('/bullseye/') && !pathname.startsWith('/bullseye/simulator')) return true
  return false
}
