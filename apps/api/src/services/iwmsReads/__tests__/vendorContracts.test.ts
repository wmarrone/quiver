import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import {
  CONTRACT_TYPE_BY_KEY,
  DOCUMENT_HOST_TYPE_BY_KEY,
  DOCUMENT_STATUS_BY_KEY,
  OPS_SCOPE_BY_KEY,
} from '@quiver/types'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import {
  getVendorContract,
  listVendorContracts,
  loadRentStepsByContractIds,
} from '../vendorContracts'

vi.mock('../../operational/readableOpsScope', () => ({
  resolveReadableOpsScopeOrgIds: vi.fn(async () => [4]),
}))
vi.mock('../../operational/opsScopeWriteTarget', () => ({
  loadOrgOwnerLabels: vi.fn(async () => new Map()),
}))
vi.mock('../../authz/nonclinicalHostScope', () => ({
  loadAppliesToLocationIds: vi.fn(async () => new Map([[1, [7]]])),
}))

const created = new Date('2026-01-01T00:00:00Z')

function contract(deactivatedAt: Date | null, autoRenew: boolean | number = false) {
  return {
    id: 1,
    slug: 'vc1',
    orgId: 4,
    scope: OPS_SCOPE_BY_KEY.get('practice')!.code,
    locationId: null,
    vendorId: 2,
    contractType: [...CONTRACT_TYPE_BY_KEY.values()][0]!.code,
    insuranceType: null,
    description: null,
    amountCents: null,
    billingFrequency: null,
    startDate: null,
    endDate: null,
    renewalDate: null,
    autoRenew,
    cancellationNoticeDays: null,
    accountNumber: null,
    contactId: null,
    portalUrl: null,
    status: null,
    notes: null,
    deactivatedAt,
    createdAt: created,
    updatedAt: created,
  }
}

function dataSource(row: unknown, extra: unknown[] = []): DataSource {
  const rows = row == null ? [] : [row, ...extra]
  const qb = {
    where: () => qb,
    orderBy: () => qb,
    andWhere: vi.fn(() => qb),
    innerJoin: () => qb,
    select: () => qb,
    addSelect: () => qb,
    setParameter: () => qb,
    groupBy: () => qb,
    getMany: async () => rows,
    getRawMany: async () => [],
  }
  return {
    getRepository: () => ({
      findOne: async () => row,
      find: async () => [{ id: 2, slug: 'vendor1', name: 'Vendor One', deactivatedAt: null }],
      createQueryBuilder: () => qb,
    }),
  } as unknown as DataSource
}

const principal = testPrincipal({ userId: 1, orgId: 4 })
const noScope = testPrincipal({ userId: 1, orgId: 4, nonclinicalScope: { kind: 'none' } })
const otherUnit = testPrincipal({
  userId: 1,
  orgId: 4,
  nonclinicalScope: {
    kind: 'units',
    operatingUnitIds: [1],
    operatingUnitSlugs: ['u1'],
    locationIds: [9],
  },
})

describe('vendor contract reads', () => {
  it('reads a rent-step DATE column as a calendar day', async () => {
    const qb = {
      select: () => qb,
      addSelect: () => qb,
      where: () => qb,
      andWhere: () => qb,
      getRawMany: async () => [
        {
          vendorContractId: 9,
          orgId: 4,
          slug: 'step1',
          effectiveDate: new Date(Date.UTC(2027, 0, 1)),
          amountCents: '120000',
          note: null,
        },
        {
          vendorContractId: 9,
          orgId: 4,
          slug: 'step2',
          effectiveDate: '2026-06-01',
          amountCents: '110000',
          note: 'June',
        },
      ],
    }
    const source = {
      getRepository: () => ({ createQueryBuilder: () => qb }),
    } as unknown as DataSource
    const loaded = await loadRentStepsByContractIds(source, [9])
    expect(loaded.get(9)?.map((row) => row.step)).toEqual([
      { slug: 'step2', effectiveDate: '2026-06-01', amountCents: '110000', note: 'June' },
      { slug: 'step1', effectiveDate: '2027-01-01', amountCents: '120000', note: null },
    ])
  })

  it('keeps a UTC-midnight DATE on that day in America/Chicago', () => {
    const reads = fileURLToPath(new URL('../vendorContracts.ts', import.meta.url))
    const result = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        '--input-type=module',
        '-e',
        `
          import reads from ${JSON.stringify(reads)}
          const instant = new Date(Date.UTC(2027, 0, 1))
          const local = [
            instant.getFullYear(),
            String(instant.getMonth() + 1).padStart(2, '0'),
            String(instant.getDate()).padStart(2, '0'),
          ].join('-')
          if (local === '2027-01-01') {
            console.error('America/Chicago did not move the local calendar day')
            process.exit(2)
          }
          const qb = {
            select() { return this },
            addSelect() { return this },
            where() { return this },
            andWhere() { return this },
            async getRawMany() {
              return [{
                vendorContractId: 9,
                orgId: 4,
                slug: 'step1',
                effectiveDate: instant,
                amountCents: '120000',
                note: null,
              }]
            },
          }
          const loaded = await reads.loadRentStepsByContractIds(
            { getRepository: () => ({ createQueryBuilder: () => qb }) },
            [9],
          )
          const day = loaded.get(9)?.[0]?.step.effectiveDate
          if (day !== '2027-01-01') {
            console.error(String(day))
            process.exit(1)
          }
        `,
      ],
      {
        cwd: path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../..'),
        env: { ...process.env, TZ: 'America/Chicago' },
        encoding: 'utf8',
      },
    )
    expect(result.status, `${result.stdout ?? ''}\n${result.stderr ?? ''}`).toBe(0)
  })

  it('denies a caller without a non-clinical grant and marks the scope denial', async () => {
    const list = await listVendorContracts(dataSource(null), noScope, { includeDeactivated: false })
    const get = await getVendorContract(dataSource(null), noScope, {
      slug: 'bad!',
      includeDeactivated: false,
    })
    for (const result of [list, get]) {
      expect(result).toMatchObject({
        kind: 'problem',
        status: 403,
        type: '/problems/operating-unit-scope-required',
        scopeDenial: true,
      })
    }
  })

  it('rejects a malformed or missing slug after the scope check', async () => {
    const bad = await getVendorContract(dataSource(null), principal, {
      slug: 'bad!',
      includeDeactivated: false,
    })
    const missing = await getVendorContract(dataSource(null), principal, {
      slug: undefined,
      includeDeactivated: false,
    })
    expect(bad).toMatchObject({
      status: 400,
      detail: 'Vendor contract slug must be 1–24 alphanumeric characters',
    })
    expect(missing).toMatchObject({ status: 400, detail: 'Vendor contract slug is required' })
  })

  it('returns 404 for missing, deactivated, and out-of-unit contracts', async () => {
    const missing = await getVendorContract(dataSource(null), principal, {
      slug: 'vc1',
      includeDeactivated: false,
    })
    const hidden = await getVendorContract(dataSource(contract(created)), principal, {
      slug: 'vc1',
      includeDeactivated: false,
    })
    const outOfUnit = await getVendorContract(dataSource(contract(null)), otherUnit, {
      slug: 'vc1',
      includeDeactivated: false,
    })
    for (const result of [missing, hidden, outOfUnit]) {
      expect(result).toMatchObject({
        status: 404,
        type: '/problems/not-found',
        title: 'Vendor contract not found',
      })
      expect(result).not.toHaveProperty('scopeDenial')
    }
  })

  it('gets a contract with its vendor slug and name', async () => {
    const result = await getVendorContract(dataSource(contract(created)), principal, {
      slug: 'vc1',
      includeDeactivated: true,
    })
    expect(result).toMatchObject({
      kind: 'ok',
      body: {
        slug: 'vc1',
        scope: 'practice',
        vendorSlug: 'vendor1',
        vendorName: 'Vendor One',
        vendorDeactivated: false,
        contactSlug: null,
        contactName: null,
        contactTitle: null,
        contactDeactivated: false,
        documentCount: 0,
        hasPendingDocument: false,
      },
    })
  })

  it('reads a stored 1 as auto-renew and a stored 0 as not', async () => {
    const on = await getVendorContract(dataSource(contract(null, 1)), principal, {
      slug: 'vc1',
      includeDeactivated: false,
    })
    const off = await getVendorContract(dataSource(contract(null, 0)), principal, {
      slug: 'vc1',
      includeDeactivated: false,
    })
    expect(on).toMatchObject({ kind: 'ok', body: { autoRenew: true } })
    expect(off).toMatchObject({ kind: 'ok', body: { autoRenew: false } })
  })

  it('lists a known contract beside an unknown stored code', async () => {
    const known = contract(null)
    const unknown = {
      ...contract(null),
      id: 2,
      slug: 'vcunknown',
      contractType: 99,
      insuranceType: 21,
    }
    const result = await listVendorContracts(dataSource(known, [unknown]), principal, {
      includeDeactivated: true,
    })
    expect(result).toMatchObject({
      kind: 'ok',
      body: [
        {
          slug: 'vc1',
          contractType: 'rent',
          contractTypeUnknown: null,
          insuranceTypeUnknown: null,
        },
        {
          slug: 'vcunknown',
          contractType: null,
          contractTypeUnknown: 'Unknown (code 99)',
          insuranceType: null,
          insuranceTypeUnknown: 'Unknown (code 21)',
        },
      ],
    })
    const got = await getVendorContract(dataSource(unknown), principal, {
      slug: 'vcunknown',
      includeDeactivated: true,
    })
    expect(got).toMatchObject({
      kind: 'ok',
      body: { contractTypeUnknown: 'Unknown (code 99)', insuranceTypeUnknown: 'Unknown (code 21)' },
    })
  })

  it('lists contracts and hides out-of-unit rows', async () => {
    const result = await listVendorContracts(dataSource(contract(null)), principal, {
      includeDeactivated: true,
    })
    const scoped = await listVendorContracts(dataSource(contract(null)), otherUnit, {
      includeDeactivated: false,
    })
    expect(result).toMatchObject({
      kind: 'ok',
      body: [{ slug: 'vc1', ownerOrgSlug: '', documentCount: 0, hasPendingDocument: false }],
    })
    expect(scoped).toEqual({ kind: 'ok', body: [] })
  })

  it('counts stored documents only and still counts a deactivated contract', async () => {
    const stored = DOCUMENT_STATUS_BY_KEY.get('stored')!.code
    const pending = DOCUMENT_STATUS_BY_KEY.get('pending')!.code
    const contractHost = DOCUMENT_HOST_TYPE_BY_KEY.get('vendor_contract')!.code
    const locationHost = DOCUMENT_HOST_TYPE_BY_KEY.get('location')!.code
    const rows = [
      contractRow({ id: 1, slug: 'storedandpending' }),
      contractRow({ id: 2, slug: 'emptycontract' }),
      contractRow({ id: 3, slug: 'deactivatedhost', deactivatedAt: created }),
      contractRow({ id: 4, slug: 'pendingonly' }),
    ]
    const docs: FakeDocument[] = [
      {
        hostId: 1,
        orgId: 4,
        contractOrgId: 4,
        hostType: contractHost,
        status: stored,
        deactivatedAt: null,
      },
      {
        hostId: 1,
        orgId: 4,
        contractOrgId: 4,
        hostType: contractHost,
        status: pending,
        deactivatedAt: null,
      },
      {
        hostId: 1,
        orgId: 4,
        contractOrgId: 4,
        hostType: contractHost,
        status: stored,
        deactivatedAt: created,
      },
      {
        hostId: 1,
        orgId: 4,
        contractOrgId: 4,
        hostType: locationHost,
        status: stored,
        deactivatedAt: null,
      },
      {
        hostId: 1,
        orgId: 99,
        contractOrgId: 4,
        hostType: contractHost,
        status: stored,
        deactivatedAt: null,
      },
      {
        hostId: 3,
        orgId: 4,
        contractOrgId: 4,
        hostType: contractHost,
        status: stored,
        deactivatedAt: null,
      },
      {
        hostId: 4,
        orgId: 4,
        contractOrgId: 4,
        hostType: contractHost,
        status: pending,
        deactivatedAt: null,
      },
    ]
    const result = await listVendorContracts(dataSourceWithDocuments(rows, docs), principal, {
      includeDeactivated: true,
    })
    expect(result.kind).toBe('ok')
    if (result.kind !== 'ok') return
    const bySlug = new Map(result.body.map((row) => [row.slug, row]))
    expect(bySlug.get('storedandpending')).toMatchObject({
      documentCount: 1,
      hasPendingDocument: true,
    })
    expect(bySlug.get('emptycontract')).toMatchObject({
      documentCount: 0,
      hasPendingDocument: false,
    })
    expect(bySlug.get('deactivatedhost')).toMatchObject({
      documentCount: 1,
      hasPendingDocument: false,
    })
    expect(bySlug.get('pendingonly')).toMatchObject({
      documentCount: 0,
      hasPendingDocument: true,
    })

    const got = await getVendorContract(dataSourceWithDocuments(rows, docs), principal, {
      slug: 'pendingonly',
      includeDeactivated: true,
    })
    expect(got).toMatchObject({
      kind: 'ok',
      body: { slug: 'pendingonly', documentCount: 0, hasPendingDocument: true },
    })
  })
})

type FakeDocument = {
  hostId: number
  orgId: number
  contractOrgId: number
  hostType: number
  status: number
  deactivatedAt: Date | null
}

function contractRow(overrides: { id: number; slug: string; deactivatedAt?: Date | null }) {
  return {
    id: overrides.id,
    slug: overrides.slug,
    orgId: 4,
    scope: OPS_SCOPE_BY_KEY.get('practice')!.code,
    locationId: null,
    vendorId: 2,
    contractType: [...CONTRACT_TYPE_BY_KEY.values()][0]!.code,
    insuranceType: null,
    description: null,
    amountCents: null,
    billingFrequency: null,
    startDate: null,
    endDate: null,
    renewalDate: null,
    autoRenew: false,
    cancellationNoticeDays: null,
    accountNumber: null,
    contactId: null,
    portalUrl: null,
    status: null,
    notes: null,
    deactivatedAt: overrides.deactivatedAt ?? null,
    createdAt: created,
    updatedAt: created,
  }
}

/**
 * Applies the rollup query's predicates. A count that includes pending, removed,
 * wrong-host, or wrong-org rows fails the expectations above.
 */
function documentRollupBuilder(docs: FakeDocument[]) {
  const params: Record<string, unknown> = {}
  const wheres: string[] = []
  let joinMatchesOrg = false
  const selections: { expr: string; alias: string }[] = []
  const qb = {
    innerJoin: (_entity: unknown, _alias: string, condition: string) => {
      joinMatchesOrg = condition.includes('orgId')
      return qb
    },
    select: (expr: string, alias: string) => {
      selections.push({ expr, alias })
      return qb
    },
    addSelect: (expr: string, alias: string) => {
      selections.push({ expr, alias })
      return qb
    },
    where: (sql: string, p?: Record<string, unknown>) => {
      wheres.push(sql)
      Object.assign(params, p)
      return qb
    },
    andWhere: (sql: string, p?: Record<string, unknown>) => {
      wheres.push(sql)
      Object.assign(params, p)
      return qb
    },
    setParameter: (key: string, value: unknown) => {
      params[key] = value
      return qb
    },
    groupBy: () => qb,
    getRawMany: async () => {
      const hostIds = params.hostIds
      const idList = Array.isArray(hostIds) ? hostIds.map((id) => Number(id)) : []
      const storedExpr = selections.find((s) => s.alias === 'storedCount')?.expr ?? ''
      const pendingExpr = selections.find((s) => s.alias === 'pendingCount')?.expr ?? ''
      const requireActive = wheres.some((sql) => sql.includes('deactivatedAt IS NULL'))
      const requireHostType = wheres.some((sql) => sql.includes('hostType'))
      const matched = docs.filter((doc) => {
        if (joinMatchesOrg && doc.orgId !== doc.contractOrgId) return false
        if (requireActive && doc.deactivatedAt != null) return false
        if (requireHostType && doc.hostType !== params.hostType) return false
        return idList.includes(doc.hostId)
      })
      const byHost = new Map<number, { stored: number; pending: number }>()
      for (const doc of matched) {
        const bucket = byHost.get(doc.hostId) ?? { stored: 0, pending: 0 }
        if (statusMatches(storedExpr, params, doc.status)) bucket.stored += 1
        if (statusMatches(pendingExpr, params, doc.status)) bucket.pending += 1
        byHost.set(doc.hostId, bucket)
      }
      return [...byHost.entries()].map(([hostId, counts]) => ({
        hostId,
        storedCount: String(counts.stored),
        pendingCount: String(counts.pending),
      }))
    },
  }
  return qb
}

function statusMatches(expr: string, params: Record<string, unknown>, status: number): boolean {
  const name = expr.match(/:(\w+)/)?.[1]
  if (name == null) return true
  return status === Number(params[name])
}

function dataSourceWithDocuments(rows: unknown[], docs: FakeDocument[]): DataSource {
  const qb = {
    where: () => qb,
    orderBy: () => qb,
    andWhere: () => qb,
    innerJoin: () => qb,
    select: () => qb,
    addSelect: () => qb,
    setParameter: () => qb,
    groupBy: () => qb,
    getMany: async () => rows,
    getRawMany: async () => [],
  }
  return {
    getRepository: (entity: { name?: string }) => ({
      findOne: async (opts?: { where?: { slug?: string } }) => {
        const slug = opts?.where?.slug
        return rows.find((row) => (row as { slug?: string }).slug === slug) ?? null
      },
      find: async () => [{ id: 2, slug: 'vendor1', name: 'Vendor One', deactivatedAt: null }],
      createQueryBuilder: () => (entity.name === 'Document' ? documentRollupBuilder(docs) : qb),
    }),
  } as unknown as DataSource
}
