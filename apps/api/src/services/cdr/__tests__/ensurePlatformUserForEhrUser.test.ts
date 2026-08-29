import { describe, expect, it, vi } from 'vitest'
import type { EntityManager } from 'typeorm'
import { CdrEhrUser } from '../../../entities/CdrEhrUser'
import { User } from '../../../entities/User'
import { UserOrgMembership } from '../../../entities/UserOrgMembership'
import { ensurePlatformUserForEhrUser } from '../ensurePlatformUserForEhrUser'

function makeRepos(opts: {
  ehr: CdrEhrUser | null
  linkedMembership?: UserOrgMembership | null
  linkedUser?: User | null
  emailUser?: User | null
  emailMembership?: UserOrgMembership | null
}) {
  const ehrRepo = {
    findOne: vi.fn().mockResolvedValue(opts.ehr),
  }
  const membershipRepo = {
    findOne: vi
      .fn()
      .mockResolvedValueOnce(opts.linkedMembership ?? null)
      .mockResolvedValue(opts.emailMembership ?? null),
    create: vi.fn((v: Partial<UserOrgMembership>) => Object.assign(new UserOrgMembership(), v)),
    save: vi.fn(async (m: UserOrgMembership) => m),
  }
  const userRepo = {
    findOne: vi.fn().mockResolvedValue(opts.linkedUser ?? null),
    createQueryBuilder: vi.fn(() => ({
      innerJoin: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getOne: vi.fn().mockResolvedValue(opts.emailUser ?? null),
    })),
    create: vi.fn((v: Partial<User>) => Object.assign(new User(), v)),
    save: vi.fn(async (u: User) => {
      u.id = 42
      u.slug = u.slug ?? 'newuser'
      return u
    }),
  }

  const em = {
    getRepository: (entity: unknown) => {
      if (entity === CdrEhrUser) return ehrRepo
      if (entity === UserOrgMembership) return membershipRepo
      if (entity === User) return userRepo
      throw new Error('unexpected repo')
    },
    save: membershipRepo.save,
  } as unknown as EntityManager

  return { em, ehrRepo, membershipRepo, userRepo }
}

describe('ensurePlatformUserForEhrUser', () => {
  it('returns not_found when EHR user is missing', async () => {
    const { em } = makeRepos({ ehr: null })
    const result = await ensurePlatformUserForEhrUser(em, 1, 'missing')
    expect(result).toEqual({ error: 'not_found' })
  })

  it('returns existing user linked via membership.cdrEhrUserId', async () => {
    const ehr = Object.assign(new CdrEhrUser(), {
      id: 7,
      slug: 'ehr-1',
      orgId: 1,
      email: null,
      deactivatedAt: null,
    })
    const user = Object.assign(new User(), {
      id: 3,
      slug: 'u-1',
      email: null,
      deactivatedAt: null,
    })
    const membership = Object.assign(new UserOrgMembership(), {
      userId: 3,
      orgId: 1,
      cdrEhrUserId: 7,
      deactivatedAt: null,
    })
    const { em } = makeRepos({ ehr, linkedMembership: membership, linkedUser: user })
    const result = await ensurePlatformUserForEhrUser(em, 1, 'ehr-1')
    expect(result).toMatchObject({ user: { id: 3 }, ehrUserSlug: 'ehr-1' })
  })

  it('links an email-matched user when no membership link exists', async () => {
    const ehr = Object.assign(new CdrEhrUser(), {
      id: 7,
      slug: 'ehr-1',
      orgId: 1,
      email: 'sam@clinic.example',
      deactivatedAt: null,
    })
    const user = Object.assign(new User(), {
      id: 5,
      slug: 'u-5',
      email: 'sam@clinic.example',
      deactivatedAt: null,
    })
    const membership = Object.assign(new UserOrgMembership(), {
      userId: 5,
      orgId: 1,
      cdrEhrUserId: null,
      deactivatedAt: null,
    })
    const { em, membershipRepo } = makeRepos({
      ehr,
      linkedMembership: null,
      emailUser: user,
      emailMembership: membership,
    })
    const result = await ensurePlatformUserForEhrUser(em, 1, 'ehr-1')
    expect(result).toMatchObject({ user: { id: 5 }, ehrUserSlug: 'ehr-1' })
    expect(membershipRepo.save).toHaveBeenCalled()
    expect(membership.cdrEhrUserId).toBe(7)
  })

  it('invite mode returns no_email when EHR staff has no email', async () => {
    const ehr = Object.assign(new CdrEhrUser(), {
      id: 7,
      slug: 'ehr-1',
      orgId: 1,
      email: null,
      deactivatedAt: null,
    })
    const { em } = makeRepos({ ehr })
    const result = await ensurePlatformUserForEhrUser(em, 1, 'ehr-1', { invite: true })
    expect(result).toEqual({ error: 'no_email' })
  })

  it('invite mode creates an invited user', async () => {
    const ehr = Object.assign(new CdrEhrUser(), {
      id: 7,
      slug: 'ehr-1',
      orgId: 1,
      email: 'sam@clinic.example',
      givenName: 'Sam',
      familyName: 'Staff',
      isProvider: true,
      deactivatedAt: null,
    })
    const { em, userRepo } = makeRepos({ ehr, linkedMembership: null, emailUser: null })
    const result = await ensurePlatformUserForEhrUser(em, 1, 'ehr-1', { invite: true })
    expect(result).toMatchObject({
      ehrUserSlug: 'ehr-1',
      user: { firstName: 'Sam', lastName: 'Staff', provisioningStatus: 2 },
    })
    expect(userRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ provisioningStatus: 2, email: 'sam@clinic.example' }),
    )
  })

  it('invite mode promotes an ehr_imported linked user to invited', async () => {
    const ehr = Object.assign(new CdrEhrUser(), {
      id: 7,
      slug: 'ehr-1',
      orgId: 1,
      email: 'sam@clinic.example',
      deactivatedAt: null,
    })
    const user = Object.assign(new User(), {
      id: 3,
      slug: 'u-1',
      email: 'sam@clinic.example',
      provisioningStatus: 1,
      deactivatedAt: null,
    })
    const membership = Object.assign(new UserOrgMembership(), {
      userId: 3,
      orgId: 1,
      cdrEhrUserId: 7,
      deactivatedAt: null,
    })
    const { em, userRepo } = makeRepos({ ehr, linkedMembership: membership, linkedUser: user })
    const result = await ensurePlatformUserForEhrUser(em, 1, 'ehr-1', { invite: true })
    expect('user' in result && result.user.provisioningStatus === 2).toBe(true)
    expect(user.provisioningStatus).toBe(2)
    expect(userRepo.save).toHaveBeenCalled()
  })
})
