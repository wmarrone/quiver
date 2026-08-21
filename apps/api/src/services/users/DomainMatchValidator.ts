import type { DataSource } from 'typeorm'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { Org } from '../../entities/Org'
import {
  findActiveAuthDomainByEmailDomain,
  orgHasAuthDomainMembership,
} from '../authDomains/AuthDomainMembershipService'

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
 * Ensures `email`'s domain is allowed for the target org.
 *
 * When an active auth domain exists for the email domain, the target org MUST
 * have an `auth_domain_org_membership` row — including Platform. The Platform
 * exemption applies only when no active auth domain is bound to that email.
 * See docs/identity-and-auth-architecture.md §6.6.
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
  const domain = emailDomain(email)
  if (domain.length === 0) {
    throw new DomainNotAllowedError('Invalid email')
  }
  const ad = await findActiveAuthDomainByEmailDomain(dataSource, domain)
  if (ad != null) {
    const hit = await orgHasAuthDomainMembership(dataSource, orgId, domain)
    if (!hit) {
      throw new DomainNotAllowedError('Email domain is not allowed for this organization')
    }
    return
  }
  if (org.type === PLATFORM_ORG_TYPE_CODE) {
    return
  }
  throw new DomainNotAllowedError('Email domain is not allowed for this organization')
}
