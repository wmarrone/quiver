export const ORG_SCOPE_ROOT_ID = 'root'
export const GRANTED_LOCATIONS_NODE_ID = 'granted'
export const KPI_HISTORY_MAX_NODES = 40

export type OrgScopeTreeKind =
  | 'root'
  | 'network'
  | 'practice'
  | 'operating_unit'
  | 'location'
  | 'unattributed'
  | 'granted_locations'

export type OrgScopeTreeNode = {
  id: string
  kind: OrgScopeTreeKind
  name: string
  slug: string | null
  parentId: string | null
  inactive: boolean
  orgId: number | null
  locationId: number | null
  operatingUnitId: number | null
}

export type OrgScopeNetwork = {
  orgId: number
  slug: string
  name: string
  parentOrgId: number | null
}

export type OrgScopePractice = {
  orgId: number
  slug: string
  name: string
  parentOrgId: number | null
  inactive?: boolean
}

export type OrgScopeUnit = {
  id: number
  slug: string
  name: string
  orgId: number
}

export type OrgScopeLocation = {
  id: number
  slug: string
  name: string
  orgId: number
  operatingUnitId: number | null
  inactive?: boolean
}

const NODE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export function networkNodeId(slug: string): string {
  return `network:${slug}`
}

export function practiceNodeId(slug: string): string {
  return `practice:${slug}`
}

export function operatingUnitNodeId(slug: string): string {
  return `ou:${slug}`
}

export function locationNodeId(slug: string): string {
  return `loc:${slug}`
}

export function unattributedNodeId(practiceSlug: string): string {
  return `unattributed:${practiceSlug}`
}

/** Accepts `root`, `granted`, and `kind:slug` ids. Anything else is rejected. */
export function parseOrgScopeNodeId(id: string): string | null {
  if (id === ORG_SCOPE_ROOT_ID || id === GRANTED_LOCATIONS_NODE_ID) return id
  const split = id.indexOf(':')
  if (split <= 0) return null
  const kind = id.slice(0, split)
  const slug = id.slice(split + 1)
  if (
    kind !== 'network' &&
    kind !== 'practice' &&
    kind !== 'ou' &&
    kind !== 'loc' &&
    kind !== 'unattributed'
  ) {
    return null
  }
  if (!NODE_SLUG.test(slug)) return null
  return id
}

export function parseOrgScopeNodeList(raw: string): string[] | null {
  const ids = raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
  if (ids.length === 0 || ids.length > KPI_HISTORY_MAX_NODES) return null
  const parsed: string[] = []
  for (const id of ids) {
    const nodeId = parseOrgScopeNodeId(id)
    if (nodeId == null) return null
    parsed.push(nodeId)
  }
  return parsed
}

export function buildOrgScopeTree(input: {
  root: {
    id: string
    kind: 'root' | 'practice' | 'network' | 'granted_locations'
    name: string
    slug: string | null
    orgId: number | null
  }
  networks?: readonly OrgScopeNetwork[]
  practices?: readonly OrgScopePractice[]
  operatingUnits?: readonly OrgScopeUnit[]
  locations?: readonly OrgScopeLocation[]
  unattributedPracticeSlugs?: readonly string[]
  /** Replaces the org tree with "Your locations" and these location rows. */
  grantedLocations?: readonly OrgScopeLocation[]
}): OrgScopeTreeNode[] {
  if (input.grantedLocations != null) {
    return grantedTree(input.grantedLocations)
  }

  const rootId = input.root.id
  const rootOrgId = input.root.orgId
  const networks = input.networks ?? []
  const practices = input.practices ?? []
  const networkByOrg = new Map(networks.map((network) => [network.orgId, network]))
  const practiceByOrg = new Map(practices.map((practice) => [practice.orgId, practice]))
  const units = input.operatingUnits ?? []
  const unitById = new Map(units.map((unit) => [unit.id, unit]))

  const parentIdFor = (parentOrgId: number | null): string => {
    if (parentOrgId == null || parentOrgId === rootOrgId) return rootId
    const network = networkByOrg.get(parentOrgId)
    if (network == null) return rootId
    const id = networkNodeId(network.slug)
    return id === rootId ? rootId : id
  }

  const nodes: OrgScopeTreeNode[] = [
    {
      id: rootId,
      kind: input.root.kind,
      name: input.root.name,
      slug: input.root.slug,
      parentId: null,
      inactive: false,
      orgId: rootOrgId,
      locationId: null,
      operatingUnitId: null,
    },
  ]

  for (const network of networks) {
    const id = networkNodeId(network.slug)
    if (id === rootId) continue
    nodes.push({
      id,
      kind: 'network',
      name: network.name,
      slug: network.slug,
      parentId: parentIdFor(network.parentOrgId),
      inactive: false,
      orgId: network.orgId,
      locationId: null,
      operatingUnitId: null,
    })
  }

  for (const practice of practices) {
    const id = practiceNodeId(practice.slug)
    if (id === rootId) continue
    nodes.push({
      id,
      kind: 'practice',
      name: practice.name,
      slug: practice.slug,
      parentId: parentIdFor(practice.parentOrgId),
      inactive: practice.inactive === true,
      orgId: practice.orgId,
      locationId: null,
      operatingUnitId: null,
    })
  }

  const practiceNode = (orgId: number): string | null => {
    const practice = practiceByOrg.get(orgId)
    if (practice == null) return null
    const id = practiceNodeId(practice.slug)
    return id === rootId || nodes.some((node) => node.id === id) ? id : null
  }

  const locationsByUnit = new Map<number, OrgScopeLocation[]>()
  const loose: OrgScopeLocation[] = []
  for (const location of input.locations ?? []) {
    const unit =
      location.operatingUnitId == null ? undefined : unitById.get(location.operatingUnitId)
    if (unit != null && unit.orgId === location.orgId) {
      const list = locationsByUnit.get(unit.id) ?? []
      list.push(location)
      locationsByUnit.set(unit.id, list)
    } else {
      loose.push(location)
    }
  }

  for (const unit of units) {
    const members = locationsByUnit.get(unit.id) ?? []
    if (members.length === 0) continue
    const parent = practiceNode(unit.orgId)
    if (parent == null) continue
    const id = operatingUnitNodeId(unit.slug)
    nodes.push({
      id,
      kind: 'operating_unit',
      name: unit.name,
      slug: unit.slug,
      parentId: parent,
      inactive: false,
      orgId: unit.orgId,
      locationId: null,
      operatingUnitId: unit.id,
    })
    for (const location of members) {
      nodes.push(locationNode(location, id))
    }
  }

  for (const location of loose) {
    const parent = practiceNode(location.orgId)
    if (parent == null) continue
    nodes.push(locationNode(location, parent))
  }

  for (const slug of input.unattributedPracticeSlugs ?? []) {
    const parent = practiceNodeId(slug)
    if (!nodes.some((node) => node.id === parent)) continue
    const practice = practices.find((row) => row.slug === slug)
    nodes.push({
      id: unattributedNodeId(slug),
      kind: 'unattributed',
      name: 'Unattributed',
      slug: null,
      parentId: parent,
      inactive: false,
      orgId: practice?.orgId ?? rootOrgId,
      locationId: 0,
      operatingUnitId: null,
    })
  }

  return nodes
}

function locationNode(location: OrgScopeLocation, parentId: string): OrgScopeTreeNode {
  return {
    id: locationNodeId(location.slug),
    kind: 'location',
    name: location.name,
    slug: location.slug,
    parentId,
    inactive: location.inactive === true,
    orgId: location.orgId,
    locationId: location.id,
    operatingUnitId: null,
  }
}

function grantedTree(locations: readonly OrgScopeLocation[]): OrgScopeTreeNode[] {
  const nodes: OrgScopeTreeNode[] = [
    {
      id: GRANTED_LOCATIONS_NODE_ID,
      kind: 'granted_locations',
      name: 'Your locations',
      slug: null,
      parentId: null,
      inactive: false,
      orgId: null,
      locationId: null,
      operatingUnitId: null,
    },
  ]
  for (const location of locations) {
    nodes.push(locationNode(location, GRANTED_LOCATIONS_NODE_ID))
  }
  return nodes
}
