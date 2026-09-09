import type { FindOptionsWhere, Repository } from 'typeorm'
import type { Org } from '../../entities/Org'
import { isMysqlDuplicateKeyError } from '../../util/mysqlErrors'

export const EHR_PRACTICE_CLAIM_TITLE = 'EHR practice already claimed'
export const EHR_PRACTICE_CLAIM_DETAIL =
  'Another organization is already bound to this EHR system and practice id.'

export function isEhrPracticeClaimDuplicateKey(err: unknown): boolean {
  if (!isMysqlDuplicateKeyError(err)) return false
  const message = err instanceof Error ? err.message : String(err)
  const driver = (err as { driverError?: { sqlMessage?: string; message?: string } }).driverError
  const haystack = `${message} ${driver?.sqlMessage ?? ''} ${driver?.message ?? ''}`
  return haystack.includes('UQ_org_ehr_system_practice')
}

/** Non-null (ehrSystem, ehrPracticeId) claimed by a different org. */
export async function findConflictingEhrPracticeClaim(
  repo: Pick<Repository<Org>, 'findOne'>,
  ehrSystem: number | null,
  ehrPracticeId: string | null,
  exceptOrgId?: number,
): Promise<Org | null> {
  if (ehrSystem == null || ehrPracticeId == null || ehrPracticeId.trim() === '') {
    return null
  }
  const where: FindOptionsWhere<Org> = { ehrSystem, ehrPracticeId }
  const taken = await repo.findOne({ where })
  if (taken == null) return null
  if (exceptOrgId != null && taken.id === exceptOrgId) return null
  return taken
}
