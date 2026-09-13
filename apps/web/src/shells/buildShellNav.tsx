import type { NavGroup } from '@quiver/core-ui/layouts'
import type { SessionPrincipal } from '@quiver/types'
import type { FeatureAccessResponse } from '@quiver/types'
import { buildFeatureNavGroups } from './buildFeatureNavGroups'
import type { ShellKey } from './pickShell'

export type NavBuildContext = {
  shell: ShellKey
  principal: SessionPrincipal
  features: FeatureAccessResponse
  /** When org-detail already has VCP Plans, omit the standalone `/vcp/plans` link. */
  omitStandaloneVcpPlans?: boolean
}

/** Collect nav item URLs from built groups (landing page only). */
export function navUrlsFromGroups(groups: NavGroup[]): string[] {
  return groups.flatMap((g) =>
    g.items.flatMap((i) => [i.url, ...(i.items?.map((s) => s.url) ?? [])]),
  )
}

export function buildShellNav(ctx: NavBuildContext): NavGroup[] {
  return buildFeatureNavGroups({
    shell: ctx.shell,
    principal: ctx.principal,
    features: ctx.features,
    omitStandaloneVcpPlans: ctx.omitStandaloneVcpPlans,
  })
}

/** First path users should land on. Neutral fallback — never a PHI tool. */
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
      features,
    }),
  )
  return urls[0] ?? '/no-access'
}

/** @deprecated Use {@link shellDefaultPath} with shell `'operator'`. */
export function platformDefaultPath(
  principal: SessionPrincipal,
  features: FeatureAccessResponse,
): string {
  return shellDefaultPath('operator', principal, features)
}
