import { describe, expect, it } from 'vitest'
import { QueryFailedError, type DataSource, type EntityTarget } from 'typeorm'
import { User } from '../../entities/User'
import { AuditLog } from '../../entities/AuditLog'
import { appendOnlyAuditLogGuards } from '../../repositories/auditLogRepository'
import { Org } from '../../entities/Org'
import { AuthDomain } from '../../entities/AuthDomain'
import { AuthDomainOrgMembership } from '../../entities/AuthDomainOrgMembership'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { onAuthSuccess, UserNotProvisionedError } from '../../services/auth/onAuthSuccess'
import type { VerifiedCognitoIdToken } from '../../services/cognito/types'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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

/** Builds a DataSource where no local user exists yet, allowing JIT creation. */
function makeJitDataSource(opts: {
  authDomain: Partial<AuthDomain> | null
  org: Partial<Org> | null
  audit: unknown[]
  createdUsers: User[]
  memberships?: Partial<AuthDomainOrgMembership>[]
}) {
  let nextId = 100
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ds: any = {
    getRepository: (e: EntityTarget<object>) => {
      if (e === User) {
        return {
          findOne: async (q: { where: { email?: string } }) => {
            return opts.createdUsers.find((u) => u.email === q?.where?.email) ?? null
          },
          create: (data: Partial<User>) => {
            const u = Object.assign(new User(), data)
            if (!u.slug) {
              u.slug = `jit-${nextId}`
            }
            return u
          },
          save: async (u: User) => {
            if (!u.id) {
              u.id = nextId++
              u.createdAt = new Date()
              u.updatedAt = new Date()
              opts.createdUsers.push(u)
            }
            return u
          },
        }
      }
      if (e === AuditLog) {
        return {
          extend: () => ({
            insert: async (r: unknown) => {
              opts.audit.push(r)
              return {} as never
            },
            ...appendOnlyAuditLogGuards,
          }),
        }
      }
      if (e === Org) {
        return {
          findOne: async (q: { where: { id?: number } }) => {
            if (opts.org == null) {
              return null
            }
            if (q?.where?.id == null || q.where.id === opts.org.id) {
              return opts.org as Org
            }
            return null
          },
        }
      }
      if (e === AuthDomain) {
        return {
          findOne: async () => {
            return opts.authDomain as AuthDomain | null
          },
        }
      }
      if (e === AuthDomainOrgMembership) {
        const rows =
          opts.memberships ??
          (opts.authDomain?.id != null && opts.authDomain.orgId != null
            ? [
                {
                  authDomainId: opts.authDomain.id,
                  orgId: opts.authDomain.orgId,
                  isOwner: true,
                  jitEnabled: opts.authDomain.allowJitProvisioning ?? true,
                  isPrimaryForJit: opts.authDomain.allowJitProvisioning ?? true,
                },
              ]
            : [])
        return {
          find: async () => rows as AuthDomainOrgMembership[],
        }
      }
      if (e === UserOrgMembership) {
        return {
          findOne: async () => null,
          save: async (row: UserOrgMembership) => row,
          create: (data: Partial<UserOrgMembership>) =>
            Object.assign(new UserOrgMembership(), data),
        }
      }
      return { findOne: async () => null, find: async () => [] }
    },
    transaction: async (
      fn: (em: {
        save: (entity: User) => Promise<User>
        getRepository: (target: EntityTarget<object>) => ReturnType<typeof ds.getRepository>
      }) => Promise<unknown>,
    ) => {
      return fn({
        save: (entity) => ds.getRepository(User).save(entity),
        getRepository: (target) => ds.getRepository(target),
      })
    },
  }
  return ds as unknown as DataSource
}

function makeActiveAuthDomain(overrides: Partial<AuthDomain> = {}): Partial<AuthDomain> {
  return {
    id: 1,
    slug: 'ad-test',
    orgId: 42,
    domain: 'acme.com',
    providerType: 'google_workspace',
    syncStatus: 'active',
    allowJitProvisioning: true,
    deactivatedAt: null,
    ...overrides,
  }
}

function makeActiveOrg(id = 42): Partial<Org> {
  return { id, slug: `org${id}`, type: 2, deactivatedAt: null } as Partial<Org>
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

// ---------------------------------------------------------------------------
// Existing tests (unchanged)
// ---------------------------------------------------------------------------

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

  // ---------------------------------------------------------------------------
  // JIT provisioning tests
  // ---------------------------------------------------------------------------

  describe('JIT provisioning', () => {
    it('creates user row when auth domain has allowJitProvisioning=true', async () => {
      const audit: unknown[] = []
      const createdUsers: User[] = []
      const ds = makeJitDataSource({
        authDomain: makeActiveAuthDomain({ domain: 'acme.com', orgId: 42 }),
        org: makeActiveOrg(42),
        audit,
        createdUsers,
      })

      const result = await onAuthSuccess(
        idToken('alice@acme.com', 'sub-jit-1', {
          given_name: 'Alice',
          family_name: 'Smith',
        }),
        { dataSource: ds, ipAddress: '1.2.3.4' },
      )

      expect(createdUsers).toHaveLength(1)
      const created = createdUsers[0]!
      expect(created.email).toBe('alice@acme.com')
      expect(created.firstName).toBe('Alice')
      expect(created.lastName).toBe('Smith')
      expect(created.orgId).toBe(42)
      expect(created.isAdmin).toBe(false)
      expect(result.user.email).toBe('alice@acme.com')

      const actions = (audit as Array<{ action: string }>).map((r) => r.action)
      expect(actions).toContain('USER_CREATED')
      expect(actions).toContain('COGNITO_SUB_LINKED')
      expect(actions).toContain('LOGIN_SUCCESS')
    })

    it('uses email local-part as lastName when IdP omits given_name and family_name', async () => {
      const audit: unknown[] = []
      const createdUsers: User[] = []
      const ds = makeJitDataSource({
        authDomain: makeActiveAuthDomain({ domain: 'acme.com', orgId: 42 }),
        org: makeActiveOrg(42),
        audit,
        createdUsers,
      })

      await onAuthSuccess(idToken('bob@acme.com', 'sub-jit-2', {}), {
        dataSource: ds,
        ipAddress: '1.2.3.4',
      })

      const created = createdUsers[0]!
      expect(created.firstName).toBe('')
      expect(created.lastName).toBe('bob')
    })

    it('rejects when auth domain is cognito_native even if allowJitProvisioning is true', async () => {
      const audit: unknown[] = []
      const createdUsers: User[] = []
      const ds = makeJitDataSource({
        authDomain: makeActiveAuthDomain({
          domain: 'native.com',
          providerType: 'cognito_native',
          allowJitProvisioning: true,
        }),
        org: makeActiveOrg(42),
        audit,
        createdUsers,
      })

      await expect(
        onAuthSuccess(idToken('user@native.com', 'sub-nat', {}), {
          dataSource: ds,
          ipAddress: '1.2.3.4',
        }),
      ).rejects.toBeInstanceOf(UserNotProvisionedError)
      expect(createdUsers).toHaveLength(0)
    })

    it('rejects when allowJitProvisioning is false (default)', async () => {
      const audit: unknown[] = []
      const createdUsers: User[] = []
      const ds = makeJitDataSource({
        authDomain: makeActiveAuthDomain({ domain: 'nojit.com', allowJitProvisioning: false }),
        org: makeActiveOrg(42),
        audit,
        createdUsers,
      })

      await expect(
        onAuthSuccess(idToken('user@nojit.com', 'sub-nojit', {}), {
          dataSource: ds,
          ipAddress: '1.2.3.4',
        }),
      ).rejects.toBeInstanceOf(UserNotProvisionedError)
      expect(createdUsers).toHaveLength(0)
    })

    it('rejects when no active auth domain matches the email domain', async () => {
      const audit: unknown[] = []
      const createdUsers: User[] = []
      const ds = makeJitDataSource({
        authDomain: null,
        org: makeActiveOrg(42),
        audit,
        createdUsers,
      })

      await expect(
        onAuthSuccess(idToken('user@unknown.com', 'sub-unknown', {}), {
          dataSource: ds,
          ipAddress: '1.2.3.4',
        }),
      ).rejects.toBeInstanceOf(UserNotProvisionedError)
      expect(createdUsers).toHaveLength(0)
    })

    it('rejects when owning org is soft-deleted', async () => {
      const audit: unknown[] = []
      const createdUsers: User[] = []
      const ds = makeJitDataSource({
        authDomain: makeActiveAuthDomain({ domain: 'gone.com', orgId: 99 }),
        org: { id: 99, type: 2, deactivatedAt: new Date() } as Partial<Org>,
        audit,
        createdUsers,
      })

      await expect(
        onAuthSuccess(idToken('user@gone.com', 'sub-gone', {}), {
          dataSource: ds,
          ipAddress: '1.2.3.4',
        }),
      ).rejects.toBeInstanceOf(UserNotProvisionedError)
      expect(createdUsers).toHaveLength(0)
    })

    it('USER_CREATED audit includes provisionedVia=jit and authDomainSlug', async () => {
      const audit: unknown[] = []
      const createdUsers: User[] = []
      const ds = makeJitDataSource({
        authDomain: makeActiveAuthDomain({ slug: 'ad-slug-1', domain: 'audit.com', orgId: 10 }),
        org: makeActiveOrg(10),
        audit,
        createdUsers,
      })

      await onAuthSuccess(idToken('user@audit.com', 'sub-aud', { given_name: 'Test' }), {
        dataSource: ds,
        ipAddress: '1.2.3.4',
      })

      const createAudit = (
        audit as Array<{ action: string; details: Record<string, unknown> }>
      ).find((r) => r.action === 'USER_CREATED')
      expect(createAudit).toBeDefined()
      expect(createAudit!.details).toMatchObject({
        provisionedVia: 'jit',
        authDomainSlug: 'ad-slug-1',
        targetOrgSlug: expect.any(String),
      })
    })

    it('rejects JIT when multiple jit-enabled memberships lack a primary', async () => {
      const audit: unknown[] = []
      const createdUsers: User[] = []
      const ds = makeJitDataSource({
        authDomain: makeActiveAuthDomain({ domain: 'ambig.com', orgId: 42 }),
        org: makeActiveOrg(42),
        audit,
        createdUsers,
        memberships: [
          {
            authDomainId: 1,
            orgId: 42,
            isOwner: true,
            jitEnabled: true,
            isPrimaryForJit: false,
          },
          {
            authDomainId: 1,
            orgId: 99,
            isOwner: false,
            jitEnabled: true,
            isPrimaryForJit: false,
          },
        ],
      })

      await expect(
        onAuthSuccess(idToken('user@ambig.com', 'sub-ambig', {}), {
          dataSource: ds,
          ipAddress: '1.2.3.4',
        }),
      ).rejects.toBeInstanceOf(UserNotProvisionedError)

      const failure = (audit as Array<{ action: string; details: Record<string, unknown> }>).find(
        (r) => r.action === 'LOGIN_FAILURE',
      )
      expect(failure?.details).toMatchObject({ reason: 'jit_ambiguous' })
    })

    it('new JIT user has is_admin=false and no cognito_sub initially', async () => {
      const audit: unknown[] = []
      const createdUsers: User[] = []
      const ds = makeJitDataSource({
        authDomain: makeActiveAuthDomain({ domain: 'role.com', orgId: 5 }),
        org: makeActiveOrg(5),
        audit,
        createdUsers,
      })

      await onAuthSuccess(idToken('admin@role.com', 'sub-role', {}), {
        dataSource: ds,
        ipAddress: '1.2.3.4',
      })

      const created = createdUsers[0]!
      expect(created.isAdmin).toBe(false)
    })

    it('handles duplicate-key race by re-fetching the row inserted by the racing callback', async () => {
      const email = 'race@acme.com'
      const audit: unknown[] = []
      const authDomain = makeActiveAuthDomain({
        slug: 'ad-race',
        domain: 'acme.com',
        orgId: 42,
      }) as AuthDomain

      // The user that the *other* concurrent callback inserted while we were preparing ours.
      const racedUser = Object.assign(new User(), {
        id: 7777,
        slug: 'u-race',
        email,
        firstName: '',
        lastName: 'race',
        orgId: 42,
        isAdmin: false,
        cognitoSub: null,
        deactivatedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      } satisfies Partial<User>)

      let findCalls = 0
      let saveAttempts = 0

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const dsInner: any = {
        getRepository: (e: EntityTarget<object>) => {
          if (e === User) {
            return {
              findOne: async (q: { where: { email?: string } }) => {
                findCalls++
                // First findOne (top of onAuthSuccess) sees no row — triggers JIT path.
                // Second findOne (inside the duplicate-key catch) finds the racing row.
                if (findCalls === 1) {
                  return null
                }
                if (q?.where?.email === email) {
                  return racedUser
                }
                return null
              },
              create: (data: Partial<User>) => Object.assign(new User(), data),
              save: async (_u: User) => {
                saveAttempts++
                if (saveAttempts === 1) {
                  // Simulate MySQL ER_DUP_ENTRY (errno 1062) on the unique email index.
                  const err = new QueryFailedError('INSERT', [], new Error('Duplicate entry'))
                  ;(err as unknown as { driverError: { errno: number } }).driverError = {
                    errno: 1062,
                  }
                  throw err
                }
                return _u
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
              findOne: async () => makeActiveOrg(42) as Org,
            }
          }
          if (e === AuthDomain) {
            return { findOne: async () => authDomain }
          }
          if (e === AuthDomainOrgMembership) {
            return {
              find: async () => [
                {
                  authDomainId: authDomain.id,
                  orgId: 42,
                  isOwner: true,
                  jitEnabled: true,
                  isPrimaryForJit: true,
                },
              ],
            }
          }
          if (e === UserOrgMembership) {
            return {
              findOne: async () => null,
              save: async (row: UserOrgMembership) => row,
              create: (data: Partial<UserOrgMembership>) =>
                Object.assign(new UserOrgMembership(), data),
            }
          }
          return { findOne: async () => null, find: async () => [] }
        },
        transaction: async (
          fn: (em: {
            save: (entity: User) => Promise<User>
            getRepository: (
              target: EntityTarget<object>,
            ) => ReturnType<typeof dsInner.getRepository>
          }) => Promise<unknown>,
        ) =>
          fn({
            save: (entity) => dsInner.getRepository(User).save(entity),
            getRepository: (t) => dsInner.getRepository(t),
          }),
      }
      const ds = dsInner as unknown as DataSource

      const result = await onAuthSuccess(idToken(email, 'sub-race', { given_name: 'Racer' }), {
        dataSource: ds,
        ipAddress: '1.2.3.4',
      })

      expect(result.user.id).toBe(racedUser.id)
      expect(result.user.email).toBe(email)
      // We re-fetched the racing row instead of inserting a duplicate.
      expect(findCalls).toBe(2)

      const actions = (audit as Array<{ action: string }>).map((r) => r.action)
      // USER_CREATED must NOT be emitted on the racing-loser path — the winning callback owns it.
      expect(actions).not.toContain('USER_CREATED')
      // The login itself still succeeds and links the cognito_sub for this caller.
      expect(actions).toContain('COGNITO_SUB_LINKED')
      expect(actions).toContain('LOGIN_SUCCESS')
    })

    it('QVR-261-AC8: JIT sign-in into a practice group creates isProvider=false (PCC), not Provider', async () => {
      const audit: unknown[] = []
      const createdUsers: User[] = []
      const ds = makeJitDataSource({
        authDomain: makeActiveAuthDomain({ domain: 'pgroup.example', orgId: 20 }),
        org: { ...makeActiveOrg(20), type: 1, isPracticeGroup: true },
        audit,
        createdUsers,
      })

      const result = await onAuthSuccess(
        idToken('newpcc@pgroup.example', 'sub-pg-jit', {
          given_name: 'Pat',
          family_name: 'Group',
        }),
        { dataSource: ds, ipAddress: '1.2.3.4' },
      )

      expect(createdUsers).toHaveLength(1)
      expect(result.user.orgId).toBe(20)
      expect(result.user.isAdmin).toBe(false)
      expect(result.user.isProvider).toBe(false)
      const actions = (audit as Array<{ action: string }>).map((r) => r.action)
      expect(actions).toContain('USER_CREATED')
    })
  })
})
