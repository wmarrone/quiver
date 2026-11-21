import { IWMS_LIST_RESOURCES, IWMS_RESOURCE_QUERY_KEYS, type IwmsListResource } from '@quiver/types'

export type IwmsRecordRoute = {
  resource: IwmsListResource
  listPath: string
  /** Segment in `GET /api/<segment>/:slug`. Null when the resource has no slug route. */
  slugSegment: string | null
  /** True when the list route is already on the direct Bearer allowlist. */
  directList: boolean
  queryKeys: readonly string[]
}

/**
 * One map for IWMS assistant reads. The allowlist and both tools read it.
 * Paths for `location`, `operating_unit`, and `org_profile` lists match the
 * named direct routes in `assistantBearerRoutes.ts`.
 */
export const IWMS_RECORDS: Record<IwmsListResource, IwmsRecordRoute> = {
  location: {
    resource: 'location',
    listPath: '/api/locations',
    slugSegment: 'locations',
    directList: true,
    queryKeys: IWMS_RESOURCE_QUERY_KEYS.location,
  },
  operating_unit: {
    resource: 'operating_unit',
    listPath: '/api/operating-units',
    slugSegment: 'operating-units',
    directList: true,
    queryKeys: IWMS_RESOURCE_QUERY_KEYS.operating_unit,
  },
  location_tag: {
    resource: 'location_tag',
    listPath: '/api/location-tags',
    slugSegment: 'location-tags',
    directList: false,
    queryKeys: IWMS_RESOURCE_QUERY_KEYS.location_tag,
  },
  org_profile: {
    resource: 'org_profile',
    listPath: '/api/org-profile',
    slugSegment: null,
    directList: true,
    queryKeys: IWMS_RESOURCE_QUERY_KEYS.org_profile,
  },
  contact: {
    resource: 'contact',
    listPath: '/api/contacts',
    slugSegment: 'contacts',
    directList: false,
    queryKeys: IWMS_RESOURCE_QUERY_KEYS.contact,
  },
  vendor: {
    resource: 'vendor',
    listPath: '/api/vendors',
    slugSegment: 'vendors',
    directList: false,
    queryKeys: IWMS_RESOURCE_QUERY_KEYS.vendor,
  },
  equipment: {
    resource: 'equipment',
    listPath: '/api/equipment',
    slugSegment: 'equipment',
    directList: false,
    queryKeys: IWMS_RESOURCE_QUERY_KEYS.equipment,
  },
  vendor_contract: {
    resource: 'vendor_contract',
    listPath: '/api/vendor-contracts',
    slugSegment: 'vendor-contracts',
    directList: false,
    queryKeys: IWMS_RESOURCE_QUERY_KEYS.vendor_contract,
  },
  ops_license: {
    resource: 'ops_license',
    listPath: '/api/ops-licenses',
    slugSegment: 'ops-licenses',
    directList: false,
    queryKeys: IWMS_RESOURCE_QUERY_KEYS.ops_license,
  },
  document: {
    resource: 'document',
    listPath: '/api/documents',
    slugSegment: 'documents',
    directList: false,
    queryKeys: IWMS_RESOURCE_QUERY_KEYS.document,
  },
}

export function iwmsComposedListKeys(): string[] {
  return IWMS_LIST_RESOURCES.filter((resource) => !IWMS_RECORDS[resource].directList).map(
    (resource) => `GET ${IWMS_RECORDS[resource].listPath}`,
  )
}

export function iwmsSlugSegments(): ReadonlySet<string> {
  const segments = IWMS_LIST_RESOURCES.flatMap((resource) => {
    const segment = IWMS_RECORDS[resource].slugSegment
    return segment == null ? [] : [segment]
  })
  return new Set(segments)
}
