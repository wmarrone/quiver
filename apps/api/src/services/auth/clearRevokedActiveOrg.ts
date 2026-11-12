import type { Request } from 'express'
import type { DataSource } from 'typeorm'
import { Org } from '../../entities/Org'
import { setSessionActiveOrgId } from '../users/UserOrgMembershipService'

/**
 * Drops a web hat whose membership is gone, then records the clear.
 * A failed save or a failed audit still leaves the hat cleared in this request
 * and must not turn the refusal into a 500.
 */
export async function clearRevokedActiveOrg(
  req: Request,
  dataSource: DataSource,
  user: { id: number; orgId: number },
  activeOrgId: number,
): Promise<void> {
  setSessionActiveOrgId(req, null)
  if (typeof req.session?.save === 'function') {
    try {
      await new Promise<void>((resolve, reject) => {
        req.session.save((err) => {
          if (err) reject(err)
          else resolve()
        })
      })
    } catch (err) {
      console.error(
        JSON.stringify({
          event: 'active_org_clear_save_failed',
          error: err instanceof Error ? err.message : String(err),
        }),
      )
    }
  }
  try {
    const cleared = await dataSource.getRepository(Org).findOne({ where: { id: activeOrgId } })
    await req.audit?.log({
      action: 'ACTIVE_ORG_CHANGED',
      resourceType: 'organization',
      resourceId: activeOrgId,
      actorUserId: user.id,
      actorOrgId: user.orgId,
      details: {
        fromOrgId: activeOrgId,
        ...(cleared?.slug != null && cleared.slug.length > 0 ? { fromOrgSlug: cleared.slug } : {}),
        reason: 'membership_revoked',
      },
    })
  } catch (err) {
    console.error(
      JSON.stringify({
        event: 'active_org_clear_audit_failed',
        error: err instanceof Error ? err.message : String(err),
      }),
    )
  }
}
