import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DOCUMENT_HOST_TYPE_BY_KEY,
  DOCUMENT_STATUS_BY_KEY,
  DOCUMENT_TYPE_BY_KEY,
} from '@quiver/types'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import { hostVisibleInNonclinicalScope } from '../../authz/nonclinicalHostScope'
import { readableOpsScope } from '../../operational/readableOpsScope'
import { getDocument, listDocuments, type ListDocumentsQuery } from '../documents'

const featureEnabled = vi.fn(async (_key: string) => true)

vi.mock('../../operational/readableOpsScope', () => ({
  readableOpsScope: vi.fn(),
  resolveReadableOpsScopeOrgIds: vi.fn(async () => [4]),
}))
vi.mock('../../featureAccess/FeatureAccessResolver', () => ({
  FeatureAccessResolver: vi.fn().mockImplementation(() => ({
    isFeatureEnabled: (k: string) => featureEnabled(k),
    isRoleEligible: (k: string) => featureEnabled(k),
    evaluateNetworkAssignment: async () => ({ granted: true }),
    evaluatePersonAssignment: async () => ({ granted: true }),
    evaluateFeatureGrant: async (k: string) => {
      const granted = await featureEnabled(k)
      return granted ? { granted: true } : { granted: false, reason: 'not-granted' }
    },
  })),
}))
vi.mock('../../authz/nonclinicalHostScope', () => ({
  hostVisibleInNonclinicalScope: vi.fn(async () => true),
}))

const created = new Date('2026-01-01T00:00:00Z')

function doc(deactivatedAt: Date | null = null) {
  return {
    id: 7,
    slug: 'doc1',
    orgId: 4,
    hostType: DOCUMENT_HOST_TYPE_BY_KEY.get('location')!.code,
    hostId: 20,
    documentType: DOCUMENT_TYPE_BY_KEY.get('contract')!.code,
    title: 'Lease',
    fileName: 'lease.pdf',
    contentType: 'application/pdf',
    byteSize: '4',
    status: DOCUMENT_STATUS_BY_KEY.get('stored')!.code,
    uploadedByUserId: null,
    notes: null,
    deactivatedAt,
    createdAt: created,
    updatedAt: created,
  }
}

const location = { id: 20, slug: 'loc1', name: 'Main', orgId: 4, deactivatedAt: null }

function dataSource(document: unknown, host: unknown = location): DataSource {
  const qb = {
    where: () => qb,
    orderBy: () => qb,
    andWhere: vi.fn(() => qb),
    getMany: async () => (document == null ? [] : [document]),
  }
  return {
    getRepository: (entity: { name: string }) => ({
      findOne: async () => (entity.name === 'Document' ? document : host),
      find: async () => [],
      createQueryBuilder: () => qb,
    }),
  } as unknown as DataSource
}

const principal = testPrincipal({ userId: 1, orgId: 4 })
const noScope = testPrincipal({ userId: 1, orgId: 4, nonclinicalScope: { kind: 'none' } })
const unitScope = testPrincipal({
  userId: 1,
  orgId: 4,
  nonclinicalScope: {
    kind: 'units',
    operatingUnitIds: [2],
    operatingUnitSlugs: ['u2'],
    locationIds: [5],
  },
})

function listQuery(q: Partial<ListDocumentsQuery> = {}): ListDocumentsQuery {
  return {
    includeDeactivated: false,
    scope: null,
    hostType: null,
    hostSlug: null,
    ownerPracticeSlug: null,
    ...q,
  }
}

const featureDenied = {
  kind: 'problem',
  status: 403,
  type: '/problems/forbidden',
  title: 'Access denied',
  detail: 'You do not have access to documents for this record type.',
}

beforeEach(() => {
  featureEnabled.mockImplementation(async () => true)
  vi.mocked(hostVisibleInNonclinicalScope).mockResolvedValue(true)
  vi.mocked(readableOpsScope).mockResolvedValue({
    self: { id: 4, slug: 'self', name: 'Self', type: 2 },
    practices: [{ id: 10, slug: 'hub', name: 'Hub', type: 2 }],
  } as never)
})

describe('document list', () => {
  it('denies a caller without a non-clinical grant and marks the scope denial', async () => {
    const result = await listDocuments(dataSource(null), noScope, listQuery())
    expect(result).toMatchObject({ status: 403, scopeDenial: true })
  })

  it('404s when the ops scope or the owner practice cannot be resolved', async () => {
    const unknown = await listDocuments(
      dataSource(null),
      principal,
      listQuery({ ownerPracticeSlug: 'nope' }),
    )
    vi.mocked(readableOpsScope).mockResolvedValue(null)
    const noOrg = await listDocuments(
      dataSource(null),
      principal,
      listQuery({ ownerPracticeSlug: 'hub' }),
    )
    expect(unknown).toEqual({
      kind: 'problem',
      status: 404,
      type: '/problems/not-found',
      title: 'Practice not found: nope',
    })
    expect(noOrg).toEqual({
      kind: 'problem',
      status: 404,
      type: '/problems/not-found',
      title: 'Organization not found',
    })
  })

  it('requires unrestricted scope for the org registry after resolving the owner practice', async () => {
    const orgWide = await listDocuments(dataSource(null), unitScope, listQuery({ scope: 'org' }))
    const practice = await listDocuments(
      dataSource(null),
      unitScope,
      listQuery({ ownerPracticeSlug: 'hub' }),
    )
    const unknown = await listDocuments(
      dataSource(null),
      unitScope,
      listQuery({ ownerPracticeSlug: 'nope' }),
    )
    for (const result of [orgWide, practice]) {
      expect(result).toMatchObject({ status: 403, type: '/problems/forbidden', scopeDenial: true })
    }
    expect(unknown).toMatchObject({ status: 404, title: 'Practice not found: nope' })
  })

  it('returns the feature-gate 403 with its audit reason', async () => {
    featureEnabled.mockImplementation(async () => false)
    const orgWide = await listDocuments(dataSource(null), principal, listQuery())
    const hosted = await listDocuments(
      dataSource(null),
      principal,
      listQuery({ hostType: 'equipment', hostSlug: 'eq1' }),
    )
    expect(orgWide).toMatchObject({
      ...featureDenied,
      featureGateReason: 'feature_gate:host:org:operational.facilities.manage',
    })
    expect(hosted).toMatchObject({
      ...featureDenied,
      featureGateReason: 'feature_gate:host:equipment:operational.equipment.manage',
    })
    expect(orgWide).not.toHaveProperty('scopeDenial')
  })

  it('400s when hostType or hostSlug is missing or unknown', async () => {
    const bad = await listDocuments(
      dataSource(null),
      principal,
      listQuery({ hostType: 'bogus', hostSlug: 'x' }),
    )
    const empty = await listDocuments(
      dataSource(null),
      principal,
      listQuery({ hostType: 'location', hostSlug: '' }),
    )
    for (const result of [bad, empty]) {
      expect(result).toEqual({
        kind: 'problem',
        status: 400,
        type: '/problems/bad-request',
        title: 'hostType and hostSlug are required (or scope=org)',
      })
    }
  })

  it('404s for a missing host and masks an out-of-unit host', async () => {
    const missing = await listDocuments(
      dataSource(null, null),
      principal,
      listQuery({ hostType: 'location', hostSlug: 'loc1' }),
    )
    vi.mocked(hostVisibleInNonclinicalScope).mockResolvedValue(false)
    const masked = await listDocuments(
      dataSource(null),
      unitScope,
      listQuery({ hostType: 'location', hostSlug: 'loc1' }),
    )
    for (const result of [missing, masked]) {
      expect(result).toEqual({
        kind: 'problem',
        status: 404,
        type: '/problems/not-found',
        title: 'Host not found',
      })
    }
  })

  it('lists documents for a host and for the org registry', async () => {
    const hosted = await listDocuments(
      dataSource(doc()),
      principal,
      listQuery({ hostType: 'location', hostSlug: 'loc1' }),
    )
    const orgWide = await listDocuments(dataSource(doc()), principal, listQuery({ scope: 'org' }))
    for (const result of [hosted, orgWide]) {
      expect(result).toMatchObject({
        kind: 'ok',
        body: [{ slug: 'doc1', hostSlug: 'loc1', status: 'stored' }],
      })
    }
  })
})

describe('document get', () => {
  it('denies a caller without a non-clinical grant before validating the slug', async () => {
    const result = await getDocument(dataSource(null), noScope, { slug: 'bad!' })
    expect(result).toMatchObject({ status: 403, scopeDenial: true })
  })

  it('rejects a malformed or missing slug', async () => {
    const bad = await getDocument(dataSource(null), principal, { slug: 'bad!' })
    const missing = await getDocument(dataSource(null), principal, { slug: undefined })
    expect(bad).toMatchObject({
      status: 400,
      detail: 'Document slug must be 1–24 alphanumeric characters',
    })
    expect(missing).toMatchObject({ status: 400, detail: 'Document slug is required' })
  })

  it('404s for a missing or deactivated document', async () => {
    const missing = await getDocument(dataSource(null), principal, { slug: 'doc1' })
    const deactivated = await getDocument(dataSource(doc(created)), principal, { slug: 'doc1' })
    for (const result of [missing, deactivated]) {
      expect(result).toEqual({
        kind: 'problem',
        status: 404,
        type: '/problems/not-found',
        title: 'Document not found',
      })
    }
  })

  it('returns the feature-gate 403 before the unit-scope mask', async () => {
    featureEnabled.mockImplementation(async () => false)
    vi.mocked(hostVisibleInNonclinicalScope).mockResolvedValue(false)
    const result = await getDocument(dataSource(doc()), principal, { slug: 'doc1' })
    expect(result).toMatchObject({
      ...featureDenied,
      featureGateReason: 'feature_gate:host:location:operational.facilities.manage',
    })
  })

  it('masks an out-of-unit document and 404s a missing host', async () => {
    vi.mocked(hostVisibleInNonclinicalScope).mockResolvedValue(false)
    const masked = await getDocument(dataSource(doc()), unitScope, { slug: 'doc1' })
    vi.mocked(hostVisibleInNonclinicalScope).mockResolvedValue(true)
    const noHost = await getDocument(dataSource(doc(), null), principal, { slug: 'doc1' })
    expect(masked).toEqual({
      kind: 'problem',
      status: 404,
      type: '/problems/not-found',
      title: 'Document not found',
    })
    expect(noHost).toEqual({
      kind: 'problem',
      status: 404,
      type: '/problems/not-found',
      title: 'Document host not found',
    })
  })

  it('returns the document', async () => {
    const result = await getDocument(dataSource(doc()), principal, { slug: 'doc1' })
    expect(result).toMatchObject({
      kind: 'ok',
      body: { slug: 'doc1', hostType: 'location', hostLabel: 'Main', uploadedByUserSlug: null },
    })
  })
})
