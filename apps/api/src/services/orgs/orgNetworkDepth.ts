/**
 * Depth cap for the operator graph query and for `collectDownwardPractices`
 * when the caller omits `maxDepth`. The containment walk, the grant walk,
 * and the financial tree do not use it. Financial membership stops at a
 * support-service organization.
 */
export const ORG_NETWORK_MAX_DEPTH = 5
