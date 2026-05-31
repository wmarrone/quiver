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

/** First path operators should land on when the current URL is not allowed. */
export function platformDefaultPath(
  principal: SessionPrincipal,
  features: FeatureAccessResponse,
): string {
  if (principal.homeIsAdmin) {
    return '/admin/orgs'
  }
  const urls = navUrlsFromGroups(
    buildShellNav({
      shell: 'operator',
      principal,
      features: features.features,
    }),
  )
  return urls[0] ?? '/bullseye/simulator'
}

/** Whether a pathname is reachable for the platform shell (nav + admin subtree rules). */
export function isPlatformPathAllowed(
  pathname: string,
  principal: SessionPrincipal,
  features: FeatureAccessResponse,
): boolean {
  if (principal.homeIsAdmin && (pathname === '/admin' || pathname.startsWith('/admin/'))) {
    return true
  }
  const urls = navUrlsFromGroups(
    buildShellNav({
      shell: 'operator',
      principal,
      features: features.features,
    }),
  )
  return urls.some((url) => isPathUnderNavUrl(pathname, url))
}
