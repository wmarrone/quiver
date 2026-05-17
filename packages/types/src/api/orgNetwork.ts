import type { OrgRelationshipResponse } from './orgRelationships.js'
import type { OrgResponse } from './orgs.js'

export type OrgNetworkAccessLevel = 'full' | 'read' | 'restricted'

export type OrgNetworkAccessEntry = {
  accessLevel: OrgNetworkAccessLevel
  canAccessPhi: boolean
}

export type OrgNetworkResponse = {
  orgs: OrgResponse[]
  relationships: OrgRelationshipResponse[]
  /** Present when `perspective` query param is set. Keyed by target org slug. */
  accessByOrgSlug?: Record<string, OrgNetworkAccessEntry>
}
