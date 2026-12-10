import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import type { ExternalCredentialHostTypeKey } from '@quiver/types'
import {
  EXTERNAL_CREDENTIAL_AUDIT_ACTIONS,
  type ExternalCredentialRevealDenyReason,
  type ExternalCredentialRevealDirection,
} from '../../audit/externalCredentialAuditActions'
import type { ExternalCredential } from '../../entities/ExternalCredential'
import { sendInternalProblem, sendProblemResult } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { assertAuditHook, requireAuditLog } from '../audit/requireAuditLog'
import {
  evaluateVendorRevealGate,
  resolveVendorRevealScopeOrgIds,
} from './externalCredentialAccess'

const DENY_REASON_OWNING_ORG: ExternalCredentialRevealDenyReason = 'owning_org'

/**
 * Runs the vendor reveal gate before host lookup and decrypt, writing a fail-closed
 * `EXTERNAL_CREDENTIAL_REVEAL_DENIED` row on refusal. Returns the reveal direction
 * (`'self' | 'down'`) when allowed, or `null` when a response has already been sent.
 */
export async function authorizeVendorOrHostReveal(
  dataSource: DataSource,
  req: Request,
  res: Response,
  principal: Principal,
  row: ExternalCredential,
  hostType: ExternalCredentialHostTypeKey,
): Promise<ExternalCredentialRevealDirection | null> {
  if (hostType !== 'vendor') {
    return row.orgId === principal.effectiveOrgId ? 'self' : 'down'
  }
  const revealScope = await resolveVendorRevealScopeOrgIds(dataSource, principal)
  const decision = evaluateVendorRevealGate(principal, row.orgId, revealScope)
  if (decision.allowed) {
    return decision.direction
  }
  try {
    await requireAuditLog(
      req,
      {
        action: EXTERNAL_CREDENTIAL_AUDIT_ACTIONS.REVEAL_DENIED,
        resourceType: 'external_credential',
        resourceId: row.id,
        details: {
          slug: row.slug,
          hostType,
          hostId: row.hostId,
          owningOrgId: row.orgId,
          reason: DENY_REASON_OWNING_ORG,
        },
      },
      principal,
    )
  } catch {
    sendInternalProblem(res, 'Audit logging unavailable; credential reveal refused.')
    return null
  }
  sendProblemResult(res, decision.problem)
  return null
}

/**
 * Fail-closed check before KMS decrypt so a missing audit hook never decrypts a secret.
 */
export function assertRevealAuditAvailable(req: Request, res: Response): boolean {
  try {
    assertAuditHook(req)
    return true
  } catch {
    sendInternalProblem(res, 'Audit logging unavailable; credential cannot be revealed.')
    return false
  }
}

/**
 * Writes `EXTERNAL_CREDENTIAL_REVEALED` fail-closed before returning the password.
 * Indexed `audit_log` columns (`effective_org_id`, `actor_org_id`, `actor_user_id`,
 * `acting_as_user_id`) record the caller identity; `details` holds IDs/slugs/keys/enums only.
 */
export async function recordRevealAllowedFailClosed(
  req: Request,
  res: Response,
  principal: Principal,
  row: ExternalCredential,
  hostType: ExternalCredentialHostTypeKey,
  hostSlug: string,
  direction: ExternalCredentialRevealDirection,
): Promise<boolean> {
  try {
    await requireAuditLog(
      req,
      {
        action: EXTERNAL_CREDENTIAL_AUDIT_ACTIONS.REVEALED,
        resourceType: 'external_credential',
        resourceId: row.id,
        details: {
          slug: row.slug,
          hostType,
          hostId: row.hostId,
          hostSlug,
          owningOrgId: row.orgId,
          direction,
        },
      },
      principal,
    )
    return true
  } catch {
    sendInternalProblem(res, 'Audit logging unavailable; credential cannot be revealed.')
    return false
  }
}
