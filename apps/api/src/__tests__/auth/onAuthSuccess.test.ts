import { describe, expect, it } from 'vitest'
import type { DataSource, EntityTarget } from 'typeorm'
import { User } from '../../entities/User'
import { AuditLog } from '../../entities/AuditLog'
import { appendOnlyAuditLogGuards } from '../../repositories/auditLogRepository'
import { Org } from '../../entities/Org'
import { AuthDomain } from '../../entities/AuthDomain'
import { onAuthSuccess } from '../../services/auth/onAuthSuccess'
import type { VerifiedCognitoIdToken } from '../../services/cognito/types'

function makeDataSource(user: User, audit: unknown[]): DataSource {
  return {
    getRepository: (e: EntityTarget<object>) => {
      if (e === User) {
        return {
          findOne: async (opts: { where: { email?: string } }) => {
            if (opts?.where?.email === user.email) {
              return user
            }
            return null
          },
          save: async (row: User) => {
            Object.assign(user, row)
            return user
          },
        }
      }
      if (e === AuditLog) {
        return {
          extend: () => ({
            insert: async (r: unknown) => {
              audit.push(r)
              return {} as never
            },
            ...appendOnlyAuditLogGuards,
          }),
        }
      }
      if (e === Org) {
        return {
          findOne: async (opts: { where: { id?: number } }) => {
            if (opts?.where?.id === user.orgId) {
              return { type: 0 } as Org
            }
            return null
          },
        }
      }
      if (e === AuthDomain) {
        return { findOne: async () => null }
      }
      return { findOne: async () => null }
    },
  } as unknown as DataSource
}

function idToken(
  email: string,
  cognitoSub: string,
  claims: Record<string, unknown>,
): VerifiedCognitoIdToken {
  return {
    cognitoSub,
    email,
    claims: {
      'cognito:username': 'cu1',
      ...claims,
    },
  }
}

describe('onAuthSuccess', () => {
  it('updates Pending/User placeholder names from ID token given_name and family_name', async () => {
    const user = new User()
    user.id = 1
    user.slug = 'u1'
    user.email = 'a@b.com'
    user.firstName = 'Pending'
    user.lastName = 'User'
    user.orgId = 1
    user.isAdmin = false
    user.cognitoSub = null
    user.deactivatedAt = null
    const audit: unknown[] = []
    const ds = makeDataSource(user, audit)
    await onAuthSuccess(idToken('a@b.com', 'sub-1', { given_name: 'Jane', family_name: 'Doe' }), {
      dataSource: ds,
      ipAddress: '127.0.0.1',
    })
    expect(user.firstName).toBe('Jane')
    expect(user.lastName).toBe('Doe')
    expect(user.cognitoSub).toBe('sub-1')
  })

  it('updates existing names when Cognito claims change', async () => {
    const user = new User()
    user.id = 2
    user.slug = 'u2'
    user.email = 'x@y.com'
    user.firstName = 'Old'
    user.lastName = 'Name'
    user.orgId = 1
    user.isAdmin = false
    user.cognitoSub = 'sub-2'
    user.deactivatedAt = null
    const audit: unknown[] = []
    const ds = makeDataSource(user, audit)
    await onAuthSuccess(idToken('x@y.com', 'sub-2', { given_name: 'New', family_name: 'Person' }), {
      dataSource: ds,
      ipAddress: '127.0.0.1',
    })
    expect(user.firstName).toBe('New')
    expect(user.lastName).toBe('Person')
  })

  it('does not clear names when claims omit given_name / family_name', async () => {
    const user = new User()
    user.id = 3
    user.slug = 'u3'
    user.email = 'keep@y.com'
    user.firstName = 'Keep'
    user.lastName = 'Me'
    user.orgId = 1
    user.isAdmin = false
    user.cognitoSub = 'sub-3'
    user.deactivatedAt = null
    const audit: unknown[] = []
    const ds = makeDataSource(user, audit)
    await onAuthSuccess(idToken('keep@y.com', 'sub-3', {}), {
      dataSource: ds,
      ipAddress: '127.0.0.1',
    })
    expect(user.firstName).toBe('Keep')
    expect(user.lastName).toBe('Me')
  })
})
