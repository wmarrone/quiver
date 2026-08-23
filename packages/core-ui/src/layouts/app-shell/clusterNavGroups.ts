import type { NavGroup, NavGroupSurface } from './types'

export type NavCluster = {
  surface: NavGroupSurface | undefined
  groups: NavGroup[]
}

/** Consecutive groups that share a surface paint as one band. */
export function clusterNavGroups(groups: NavGroup[]): NavCluster[] {
  const clusters: NavCluster[] = []
  for (const group of groups) {
    const last = clusters[clusters.length - 1]
    if (last != null && last.surface === group.surface) {
      last.groups.push(group)
    } else {
      clusters.push({ surface: group.surface, groups: [group] })
    }
  }
  return clusters
}
