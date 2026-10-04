import type { NoahEsOperatorStatus, NoahEsTokenState } from '@quiver/types'
import { NoahEsAuthorizationRequest } from '../../entities/NoahEsAuthorizationRequest'
import { NoahEsConnection } from '../../entities/NoahEsConnection'
import { noahEsRequestedGrantNames } from './buildNoahEsAppConnectionRequestBody'
import type { NoahEsGrantItem } from './grantSnapshot'

/** Empty operator DTO status. Does not write a column. */
export function emptyNoahEsOperatorStatus(): 'not_started' {
  return 'not_started'
}

export function createNoahEsConnectionShell(orgId: number): NoahEsConnection {
  const row = new NoahEsConnection()
  row.orgId = orgId
  row.tenantId = null
  row.claimedTenantId = null
  row.apiBaseUrl = null
  row.appConnectionId = null
  row.grantSnapshotCiphertext = null
  row.grantSnapshotFetchedAt = null
  row.deactivatedAt = null
  row.operatorStatus = 'not_started'
  row.lastFailureCode = null
  row.readProbeJson = null
  return row
}

export function createNoahEsRequestShell(input: {
  connectionId: number
  orgId: number
}): NoahEsAuthorizationRequest {
  const row = new NoahEsAuthorizationRequest()
  row.connectionId = input.connectionId
  row.orgId = input.orgId
  row.source = 'quiver_operator'
  row.idempotencyKey = null
  row.appPortalUrl = null
  row.supersededAt = null
  row.pendingHimsaAt = null
  row.completedAt = null
  row.tokenState = null
  return row
}

export type NoahEsTransition =
  | { kind: 'supersede'; now: Date }
  | { kind: 'pending_himsa'; now: Date }
  /** Wider catalog posted for a tenant that already has a grant. Does not change operator status. */
  | { kind: 'update_posted'; now: Date }
  /** A revoked or denied practice posted a new App Connection. Snapshot clears only here. */
  | { kind: 'reconnect_posted'; now: Date }
  | {
      kind: 'grant'
      items: readonly NoahEsGrantItem[]
      priorHadGranted: boolean
      now: Date
      /** Wider catalog is still waiting in the portal. Keep the request pending. */
      keepUpdatePending?: boolean
    }
  | { kind: 'himsa_not_found'; priorHadGranted: boolean; now: Date }

/**
 * Sole writer of `operatorStatus` and `tokenState` after the request row exists.
 * `createNoahEsRequestShell` leaves `tokenState` empty until HIMSA accepts the post.
 * Controllers and the UI render the stored value; they do not assign it.
 */
export function applyNoahEsTransition(
  connection: NoahEsConnection,
  request: NoahEsAuthorizationRequest | null,
  transition: NoahEsTransition,
): void {
  switch (transition.kind) {
    case 'supersede':
      if (request == null) {
        return
      }
      request.tokenState = 'superseded'
      request.supersededAt = transition.now
      return
    case 'pending_himsa':
      if (request == null) {
        return
      }
      request.tokenState = 'pending_himsa'
      request.pendingHimsaAt = transition.now
      connection.operatorStatus = 'pending_approval'
      return
    case 'update_posted':
      if (request == null) {
        return
      }
      request.tokenState = 'pending_himsa'
      request.pendingHimsaAt = transition.now
      return
    case 'reconnect_posted':
      if (request == null) {
        return
      }
      request.tokenState = 'pending_himsa'
      request.pendingHimsaAt = transition.now
      connection.operatorStatus = 'pending_approval'
      connection.grantSnapshotCiphertext = null
      return
    case 'himsa_not_found':
      if (!transition.priorHadGranted) {
        return
      }
      connection.operatorStatus = 'revoked'
      connection.grantSnapshotCiphertext = null
      if (request != null) {
        request.tokenState = 'revoked'
        request.completedAt = transition.now
      }
      return
    case 'grant':
      applyGrant(connection, request, transition)
      return
    default: {
      const _exhaustive: never = transition
      return _exhaustive
    }
  }
}

function applyGrant(
  connection: NoahEsConnection,
  request: NoahEsAuthorizationRequest | null,
  transition: Extract<NoahEsTransition, { kind: 'grant' }>,
): void {
  const { items, priorHadGranted, now } = transition
  if (items.length === 0) {
    return
  }
  const byName = new Map<string, NoahEsGrantItem['status']>()
  for (const item of items) {
    if (!byName.has(item.name)) {
      byName.set(item.name, item.status)
    }
  }
  const requested = noahEsRequestedGrantNames()
  let granted = 0
  let denied = 0
  for (const name of requested) {
    const status = byName.get(name)
    if (status === 'Granted') {
      granted += 1
    } else if (status === 'Denied') {
      denied += 1
    }
  }
  let next: NoahEsOperatorStatus
  if (granted === requested.size) {
    next = 'connected_full'
  } else if (granted > 0) {
    next = 'connected_partial'
  } else if (priorHadGranted) {
    next = 'revoked'
  } else if (denied > 0) {
    next = 'denied'
  } else {
    next = 'pending_approval'
  }
  connection.operatorStatus = next
  if (request == null) {
    return
  }
  if (transition.keepUpdatePending || next === 'pending_approval') {
    request.tokenState = 'pending_himsa'
    return
  }
  request.tokenState = next as NoahEsTokenState
  request.completedAt = now
}
