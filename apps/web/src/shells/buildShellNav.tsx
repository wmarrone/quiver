import type { NavGroup } from '@quiver/core-ui/layouts'
import type { SessionPrincipal } from '@quiver/types'
import type { FeatureAccessResponse } from '@quiver/types'
import { buildFeatureNavGroups } from './buildFeatureNavGroups'
import type { ShellKey } from './pickShell'

export type NavBuildContext = {
  shell: ShellKey
  principal: SessionPrincipal
  features: string[]
}

/** Collect nav item URLs from built groups (for platform path allowlist). */
export function navUrlsFromGroups(groups: NavGroup[]): string[] {
  return groups.flatMap((g) =>
    g.items.flatMap((i) => [i.url, ...(i.items?.map((s) => s.url) ?? [])]),
  )
}

function isPathUnderNavUrl(pathname: string, url: string): boolean {
  if (url === '/') {
    return pathname === '/'
  }
  return pathname === url || pathname.startsWith(`${url}/`)
}

export function buildShellNav(ctx: NavBuildContext): NavGroup[] {
  const ac: FeatureAccessResponse = { features: ctx.features }
  return buildFeatureNavGroups({
    shell: ctx.shell,
    principal: ctx.principal,
    features: ac,
    includeLocations: ctx.shell === 'practice',
  })
}

/** First path users should land on when the current URL is not allowed. */
export function shellDefaultPath(
  shell: ShellKey,
  principal: SessionPrincipal,
  features: FeatureAccessResponse,
): string {
  if (shell === 'operator' && principal.homeIsAdmin) {
    return '/admin/orgs'
  }
  const urls = navUrlsFromGroups(
    buildShellNav({
      shell,
      principal,
      features: features.features,
    }),
  )
  return urls[0] ?? '/bullseye/simulator'
}

/**
 * Paths reachable when their feature is granted, but intentionally omitted from
 * sidebar nav (and therefore from {@link shellDefaultPath}). Used by
 * {@link isShellPathAllowed} only.
 */
function shellExtraAllowedPaths(features: FeatureAccessResponse): string[] {
  const paths: string[] = []
  // Linked from Admin → Locations; not a top-level nav item.
  if (features.features.includes('org-admin.locations.manage')) {
    paths.push('/reporting-hours')
  }
  return paths
}

/** Whether a pathname is reachable for the given shell (nav + admin subtree rules). */
export function isShellPathAllowed(
  shell: ShellKey,
  pathname: string,
  principal: SessionPrincipal,
  features: FeatureAccessResponse,
): boolean {
  if (shell === 'operator' && principal.homeIsAdmin) {
    if (pathname === '/admin' || pathname.startsWith('/admin/')) {
      return true
    }
  }
  const urls = navUrlsFromGroups(
    buildShellNav({
      shell,
      principal,
      features: features.features,
    }),
  )
  if (urls.some((url) => isPathUnderNavUrl(pathname, url))) {
    return true
  }
  return shellExtraAllowedPaths(features).some((url) => isPathUnderNavUrl(pathname, url))
}

/** @deprecated Use {@link shellDefaultPath} with shell `'operator'`. */
export function platformDefaultPath(
  principal: SessionPrincipal,
  features: FeatureAccessResponse,
): string {
  return shellDefaultPath('operator', principal, features)
}

/** @deprecated Use {@link isShellPathAllowed} with shell `'operator'`. */
export function isPlatformPathAllowed(
  pathname: string,
  principal: SessionPrincipal,
  features: FeatureAccessResponse,
): boolean {
  return isShellPathAllowed('operator', pathname, principal, features)
}
