import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { canAccessFeature } from '@/lib/featureAccess'
import type { FeatureAccessResponse, FeatureKey } from '@quiver/types'

const appSrc = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../App.tsx'), 'utf8')

function featuresFromOpenTag(openTag: string): string[] | null {
  const single = openTag.match(/<RequireFeatureLayout\s+feature="([^"]+)"/)
  if (single?.[1] != null) return [single[1]]
  const any = openTag.match(/<RequireAnyFeatureLayout\s+features=\{\[([^\]]+)\]\}/)
  if (any?.[1] != null) {
    return [...any[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1])
  }
  if (openTag.includes('features={DEFINITIONS_FEATURE_KEYS}')) {
    return [
      'vcp.calculator',
      'vcp.planner',
      'financial.dashboard.practice',
      'financial.dashboard.portfolio',
    ]
  }
  return null
}

function routeOpenTagEnd(src: string, routeStart: number): { end: number; selfClosing: boolean } {
  let i = routeStart + 5
  let expr = 0
  let quote: string | null = null
  while (i < src.length) {
    const c = src[i]
    if (quote != null) {
      if (c === quote && src[i - 1] !== '\\') quote = null
      i += 1
      continue
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c
      i += 1
      continue
    }
    if (c === '{') {
      expr += 1
      i += 1
      continue
    }
    if (c === '}') {
      expr -= 1
      i += 1
      continue
    }
    if (expr === 0 && c === '/' && src[i + 1] === '>') {
      return { end: i + 2, selfClosing: true }
    }
    if (expr === 0 && c === '>') {
      return { end: i + 1, selfClosing: false }
    }
    i += 1
  }
  return { end: src.length, selfClosing: false }
}

function firstChildLayout(src: string, from: number): string[] | null {
  const after = src.slice(from, from + 800)
  const childSingle = after.match(/<RequireFeatureLayout\s+feature="([^"]+)"/)
  const childAny = after.match(/<RequireAnyFeatureLayout\s+features=\{\[([^\]]+)\]\}/)
  const singleIdx = childSingle?.index ?? Number.POSITIVE_INFINITY
  const anyIdx = childAny?.index ?? Number.POSITIVE_INFINITY
  if (childSingle?.[1] != null && singleIdx < anyIdx) {
    if (!after.slice(0, singleIdx).includes('path="')) return [childSingle[1]]
  }
  if (childAny?.[1] != null && anyIdx < singleIdx) {
    if (!after.slice(0, anyIdx).includes('path="')) {
      return [...childAny[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1])
    }
  }
  return null
}

function nearestEnclosingGuard(src: string, pathIdx: number): string[] {
  let searchFrom = pathIdx
  for (let hop = 0; hop < 12; hop++) {
    const routeStart = src.lastIndexOf('<Route', searchFrom)
    if (routeStart < 0) return []
    const open = routeOpenTagEnd(src, routeStart)
    const openTag = src.slice(routeStart, open.end)
    const fromOpen = featuresFromOpenTag(openTag)
    if (fromOpen != null) return fromOpen
    if (hop === 0 && !open.selfClosing) {
      const child = firstChildLayout(src, open.end)
      if (child != null) return child
    }
    searchFrom = routeStart - 1
  }
  return []
}

/** Each `path="..."` occurrence and the nearest enclosing feature-layout guard. */
function guardsForPath(src: string, path: string): string[][] {
  const needle = `path="${path}"`
  const out: string[][] = []
  let from = 0
  while (true) {
    const idx = src.indexOf(needle, from)
    if (idx < 0) break
    out.push(nearestEnclosingGuard(src, idx))
    from = idx + needle.length
  }
  return out
}

const ROUTE_FEATURE_GUARDS: Array<{ path: string; features: FeatureKey[] }> = [
  { path: '/clinical-review', features: ['cdr.clinical-review.read'] },
  { path: 'noah', features: ['cdr.clinical-review.read'] },
  { path: 'noah/:patientSlug', features: ['cdr.clinical-review.read'] },
  { path: '/bullseye', features: ['bullseye.viewer'] },
  { path: '/bullseye/simulator', features: ['bullseye.simulator'] },
  { path: '/locations', features: ['org-admin.locations.manage'] },
  { path: '/reporting-hours', features: ['org-admin.locations.manage'] },
  { path: '/users', features: ['org-admin.users.manage'] },
  { path: '/operational/equipment', features: ['operational.equipment.manage'] },
  { path: 'operating-units', features: ['operational.facilities.manage'] },
  { path: 'operating-units/:unitSlug', features: ['operational.facilities.manage'] },
  { path: 'location-tags', features: ['operational.facilities.manage'] },
  {
    path: '/appointment-types',
    features: ['org-admin.users.manage', 'org-admin.locations.manage'],
  },
  {
    path: 'appointment-types',
    features: ['org-admin.users.manage', 'org-admin.locations.manage'],
  },
  {
    path: '/fee-mappings',
    features: ['org-admin.users.manage', 'org-admin.locations.manage'],
  },
  {
    path: 'fee-mappings',
    features: ['org-admin.users.manage', 'org-admin.locations.manage'],
  },
  {
    path: '/adjustment-type-mappings',
    features: ['org-admin.users.manage', 'org-admin.locations.manage'],
  },
  {
    path: 'adjustment-type-mappings',
    features: ['org-admin.users.manage', 'org-admin.locations.manage'],
  },
  { path: 'reporting-hours', features: ['org-admin.locations.manage'] },
  { path: 'bullseye', features: ['bullseye.viewer'] },
  { path: '/vcp', features: ['vcp.calculator'] },
  { path: '/vcp/plans', features: ['vcp.calculator', 'vcp.planner'] },
  { path: '/vcp/plans/:slug', features: ['vcp.calculator', 'vcp.planner'] },
  {
    path: '/vcp/plans/:slug/units/:unitSlug',
    features: ['vcp.calculator', 'vcp.planner'],
  },
  {
    path: 'vcp/plans/:planSlug/units/:unitSlug',
    features: ['vcp.calculator', 'vcp.planner'],
  },
  { path: '/marketing/lists', features: ['marketing.support_lists'] },
  { path: '/marketing/lists/:slug', features: ['marketing.support_lists'] },
  {
    path: '/kpi-history',
    features: [
      'vcp.calculator',
      'vcp.planner',
      'financial.dashboard.practice',
      'financial.dashboard.portfolio',
    ],
  },
  {
    path: 'kpi-history',
    features: [
      'vcp.calculator',
      'vcp.planner',
      'financial.dashboard.practice',
      'financial.dashboard.portfolio',
    ],
  },
]

describe('App.tsx feature route guards', () => {
  it.each(ROUTE_FEATURE_GUARDS)('guards $path with $features', ({ path, features }) => {
    const found = guardsForPath(appSrc, path)
    expect(found.length).toBeGreaterThan(0)
    for (const guard of found) {
      expect(guard).toEqual(features)
    }
  })

  it('wraps marketing lists in both PHI and marketing.support_lists', () => {
    expect(appSrc).toContain('feature="marketing.support_lists"')
    expect(appSrc).toContain('path="/marketing/lists"')
    const marketingIdx = appSrc.indexOf('feature="marketing.support_lists"')
    const preceding = appSrc.slice(Math.max(0, marketingIdx - 400), marketingIdx)
    expect(preceding).toContain('RequirePhiAccess')
  })

  it('wraps admin clinical-review in both PHI and the clinical-review feature', () => {
    const adminBlock = appSrc.slice(appSrc.indexOf('<Route path="/admin"'))
    expect(adminBlock).toContain('path="clinical-review"')
    expect(guardsForPath(adminBlock, 'clinical-review')[0]).toEqual(['cdr.clinical-review.read'])
    expect(adminBlock).toContain('RequirePhiAccess')
  })
})

describe('canAccessFeature (route-guard accessor)', () => {
  it('reads granted and ignores visible', () => {
    const access: FeatureAccessResponse = {
      features: ['operational.facilities.manage'],
      decisions: {
        'operational.facilities.manage': {
          granted: true,
          visible: false,
          reason: 'no-operational-scope',
        },
      } as FeatureAccessResponse['decisions'],
    }
    expect(canAccessFeature(access, 'operational.facilities.manage')).toBe(true)
  })

  it('denies when granted is false even if the key is listed', () => {
    const access: FeatureAccessResponse = {
      features: ['bullseye.viewer'],
      decisions: {
        'bullseye.viewer': { granted: false, visible: false, reason: 'phi-restricted' },
      } as FeatureAccessResponse['decisions'],
    }
    expect(canAccessFeature(access, 'bullseye.viewer')).toBe(false)
  })
})
