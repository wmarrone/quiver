import type { DataSource } from 'typeorm'
import { isPracticeOrgTypeCode } from '@quiver/types'
import { Org } from '../entities/Org'

/**
 * Thrown when a CDR write targets an org that is missing, deactivated, or not an
 * Audiology / ENT practice. Controllers should map to `problems.cdrOrgNotEligible(res)`.
 */
export class CdrOrgNotEligibleError extends Error {
  readonly status = 422 as const
  readonly problemType = '/problems/cdr-org-not-eligible' as const

  constructor(message?: string) {
    super(
      message ??
        'Clinical data may only be stored for Audiology Practice and ENT Practice organizations.',
    )
    this.name = 'CdrOrgNotEligibleError'
  }
}

/**
 * Single enforcement seam for CDR mutations: org must exist, be active, and be a
 * HIPAA CE practice org type (Audiology or ENT).
 */
export async function assertOrgEligibleForCdrWrite(
  dataSource: DataSource,
  orgId: number,
): Promise<void> {
  const org = await dataSource.getRepository(Org).findOne({ where: { id: orgId } })
  if (org == null || org.deactivatedAt != null || !isPracticeOrgTypeCode(org.type)) {
    throw new CdrOrgNotEligibleError()
  }
}
