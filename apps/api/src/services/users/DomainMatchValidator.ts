import { IsNull } from 'typeorm'
import type { DataSource } from 'typeorm'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { AuthDomain } from '../../entities/AuthDomain'
import { Org } from '../../entities/Org'

export class DomainNotAllowedError extends Error {
  readonly name = 'DomainNotAllowedError'
}

export function emailDomain(email: string): string {
  const i = email.lastIndexOf('@')
  if (i <= 0 || i === email.length - 1) {
    return ''
  }
  return email.slice(i + 1).toLowerCase()
}

/**
 * Ensures `email`'s domain is allowed by an active auth_domain for the org,
 * unless the org is the platform org (see docs/identity-and-auth-architecture.md §6.5).
 */
export async function assertEmailMatchesOrgAuthDomain(
  dataSource: DataSource,
  orgId: number,
  email: string,
): Promise<void> {
  const org = await dataSource.getRepository(Org).findOne({ where: { id: orgId } })
  if (org == null) {
    throw new DomainNotAllowedError('Organization not found')
  }
  if (org.type === PLATFORM_ORG_TYPE_CODE) {
    return
  }
  const domain = emailDomain(email)
  if (domain.length === 0) {
    throw new DomainNotAllowedError('Invalid email')
  }
  const hit = await dataSource.getRepository(AuthDomain).findOne({
    where: {
      orgId,
      domain,
      syncStatus: 'active',
      deactivatedAt: IsNull(),
    },
  })
  if (hit == null) {
    throw new DomainNotAllowedError('Email domain is not allowed for this organization')
  }
}
