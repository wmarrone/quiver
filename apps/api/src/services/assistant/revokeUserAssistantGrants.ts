import type { Request } from 'express'
import type { EntityManager } from 'typeorm'
import { AssistantOauthGrant } from '../../entities/AssistantOauthGrant'
import type { Principal } from '../../types/principal'
import { buildAuditLogRowFromHttpRequest, insertAuditLogRowTx } from '../audit/AuditLogWriter'

export type AssistantGrantRevokeReason =
  | 'home_org_to_platform'
  | 'home_org_from_platform'
  | 'platform_admin_granted'
  | 'platform_admin_revoked'
  | 'user_deactivated'

export type RevokedGrantSummary = {
  grantId: number
  grantSlug: string
  oauthClientId: string
  generation: number
  cognitoRefreshCiphertext: string | null
}

/**
 * Transactionally revokes all active `AssistantOauthGrant` rows for `userId` when
 * their operator status changes (R1: home org moved to/from Platform, or Platform
 * `isAdmin` granted/revoked).
 *
 * - Locks active grants (`FOR UPDATE`) inside the caller's transaction so revocation
 *   commits atomically with the status change.
 * - Clears opaque connector refresh hashes/expiries while retaining
 *   `cognitoRefreshCiphertext` for optional post-commit Cognito token revocation.
 * - Appends an `assistant.disconnect` audit row per revoked grant naming the reason.
 */
export async function revokeUserAssistantGrantsInTx(
  em: EntityManager,
  params: {
    req: Request
    principal: Principal
    targetUserId: number
    targetUserSlug: string
    reason: AssistantGrantRevokeReason
    now?: Date
  },
): Promise<RevokedGrantSummary[]> {
  const repo = em.getRepository(AssistantOauthGrant)
  const activeGrants = await repo
    .createQueryBuilder('g')
    .setLock('pessimistic_write')
    .where('g.user_id = :userId', { userId: params.targetUserId })
    .andWhere('g.status = :status', { status: 'active' })
    .getMany()

  if (activeGrants.length === 0) {
    return []
  }

  const now = params.now ?? new Date()
  const revoked: RevokedGrantSummary[] = []

  for (const grant of activeGrants) {
    grant.status = 'revoked'
    grant.revokedAt = now
    grant.connectorRefreshHash = null
    grant.previousConnectorRefreshHash = null
    grant.connectorRefreshExpiresAt = null
    grant.connectorRefreshIdleExpiresAt = null
    await repo.save(grant)

    const auditRow = buildAuditLogRowFromHttpRequest(
      params.req,
      {
        action: 'assistant.disconnect',
        resourceType: 'assistant_oauth_grant',
        resourceId: grant.id,
        details: {
          grantSlug: grant.slug,
          targetUserSlug: params.targetUserSlug,
          reason: params.reason,
        },
      },
      params.principal,
    )
    await insertAuditLogRowTx(em, auditRow)

    revoked.push({
      grantId: grant.id,
      grantSlug: grant.slug,
      oauthClientId: grant.oauthClientId,
      generation: grant.generation,
      cognitoRefreshCiphertext: grant.cognitoRefreshCiphertext,
    })
  }

  return revoked
}
