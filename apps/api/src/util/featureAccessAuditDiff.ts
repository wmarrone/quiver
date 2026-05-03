const DEFAULT_MAX = 200

function cap<T>(items: readonly T[], max: number): { items: T[]; truncated: boolean } {
  if (items.length <= max) {
    return { items: [...items], truncated: false }
  }
  return { items: items.slice(0, max), truncated: true }
}

export type AppDefaultAuditRow = {
  orgType: number
  roleKey: string
  appKey: string
  enabled: boolean
}

export type FeatureDefaultAuditRow = {
  orgType: number
  roleKey: string
  featureKey: string
  enabled: boolean
}

export type OrgAppOverrideAuditRow = {
  roleKey: string
  appKey: string
  enabled: boolean
}

export type OrgFeatureOverrideAuditRow = {
  roleKey: string
  featureKey: string
  enabled: boolean
}

function diffEnabledRows<K extends string, R extends { enabled: boolean }>(
  before: readonly R[],
  after: readonly R[],
  keyOf: (r: R) => K,
  toAuditShape: (r: R) => Record<string, unknown>,
  maxPerList: number = DEFAULT_MAX,
): { added: unknown[]; changed: unknown[]; removed: unknown[]; truncated?: boolean } {
  const beforeMap = new Map<K, R>(before.map((r) => [keyOf(r), r]))
  const afterMap = new Map<K, R>(after.map((r) => [keyOf(r), r]))

  const addedRaw: unknown[] = []
  const changedRaw: unknown[] = []
  const removedRaw: unknown[] = []

  for (const [k, a] of afterMap) {
    const b = beforeMap.get(k)
    if (b == null) {
      addedRaw.push({ ...toAuditShape(a) })
    } else if (b.enabled !== a.enabled) {
      changedRaw.push({ ...toAuditShape(a), previousEnabled: b.enabled, newEnabled: a.enabled })
    }
  }
  for (const [k, b] of beforeMap) {
    if (!afterMap.has(k)) {
      removedRaw.push({ ...toAuditShape(b) })
    }
  }

  const aCap = cap(addedRaw, maxPerList)
  const cCap = cap(changedRaw, maxPerList)
  const rCap = cap(removedRaw, maxPerList)
  const truncated = aCap.truncated || cCap.truncated || rCap.truncated

  return {
    added: aCap.items,
    changed: cCap.items,
    removed: rCap.items,
    ...(truncated ? { truncated: true as const } : {}),
  }
}

/** Diff `app_default` rows (full replace). */
export function diffAppDefaults(
  before: readonly AppDefaultAuditRow[],
  after: readonly AppDefaultAuditRow[],
  maxPerList = DEFAULT_MAX,
) {
  return diffEnabledRows(
    before,
    after,
    (r) => `${r.orgType}|${r.roleKey}|${r.appKey}`,
    (r) => ({ orgType: r.orgType, roleKey: r.roleKey, appKey: r.appKey, enabled: r.enabled }),
    maxPerList,
  )
}

export function diffFeatureDefaults(
  before: readonly FeatureDefaultAuditRow[],
  after: readonly FeatureDefaultAuditRow[],
  maxPerList = DEFAULT_MAX,
) {
  return diffEnabledRows(
    before,
    after,
    (r) => `${r.orgType}|${r.roleKey}|${r.featureKey}`,
    (r) => ({
      orgType: r.orgType,
      roleKey: r.roleKey,
      featureKey: r.featureKey,
      enabled: r.enabled,
    }),
    maxPerList,
  )
}

export function diffOrgAppOverrides(
  before: readonly OrgAppOverrideAuditRow[],
  after: readonly OrgAppOverrideAuditRow[],
  maxPerList = DEFAULT_MAX,
) {
  return diffEnabledRows(
    before,
    after,
    (r) => `${r.roleKey}|${r.appKey}`,
    (r) => ({ roleKey: r.roleKey, appKey: r.appKey, enabled: r.enabled }),
    maxPerList,
  )
}

export function diffOrgFeatureOverrides(
  before: readonly OrgFeatureOverrideAuditRow[],
  after: readonly OrgFeatureOverrideAuditRow[],
  maxPerList = DEFAULT_MAX,
) {
  return diffEnabledRows(
    before,
    after,
    (r) => `${r.roleKey}|${r.featureKey}`,
    (r) => ({ roleKey: r.roleKey, featureKey: r.featureKey, enabled: r.enabled }),
    maxPerList,
  )
}
