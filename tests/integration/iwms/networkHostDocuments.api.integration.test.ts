import request from 'supertest'
import { expect, it } from 'vitest'
import type { DocumentResponse } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { Org } from '../../../apps/api/src/entities/Org'
import { runOrgDeactivation } from '../../../apps/api/src/services/orgRelationships/deactivateIncidentEdges'
import { describeDb } from '../setup'
import {
  assignSubsetPractices,
  buildPrincipal,
  grantUserUnitScope,
  HOLDING_CTX,
  INVESTOR_TYPE,
  linkEdge,
  makeContract,
  makeDocument,
  makeIwmsDocsApp,
  makeLocation,
  makeOrg,
  makeUser,
  makeVendor,
  NETWORK_TYPE,
  NON_STAFF_HOST_TYPES,
  PORTFOLIO_CTX,
  PRACTICE_TYPE,
  seedFiveHostTypesWithDocs,
  seedGroupOperatingUnit,
  STAKEHOLDER_CTX,
  SUPPORT_CTX,
  SUPPORT_TYPE,
  type HostBundle,
  type NonStaffHostType,
} from './networkHostDocumentsFixtures'
import {
  makeStaffApp,
  makeStaffOrg,
  makeStaffUser,
  seedNetworkStaffAssignment,
} from '../staff/staffTestHelpers'

const RECORD_HOST_TYPES: readonly NonStaffHostType[] = [
  'vendor_contract',
  'ops_license',
  'equipment',
  'location',
]

type DocsApp = ReturnType<typeof makeIwmsDocsApp>

const slugsOf = (body: unknown): string[] => (body as DocumentResponse[]).map((d) => d.slug).sort()

const getDocs = (app: DocsApp, query: Record<string, string>) =>
  request(app).get('/api/documents').query(query)

const seedDoc = (
  orgId: number,
  hostType: string,
  hostId: number,
  title: string,
  extra?: Partial<Parameters<typeof makeDocument>[0]>,
) => makeDocument({ orgId, hostType, hostId, title, ...extra })

async function expectHostsOk(
  app: DocsApp,
  bundle: HostBundle,
  label: string,
  hostTypes: readonly NonStaffHostType[] = NON_STAFF_HOST_TYPES,
) {
  for (const hostType of hostTypes) {
    const { hostSlug, stored, pending } = bundle[hostType]
    const res = await getDocs(app, { hostType, hostSlug })
    expect(res.status, `${label}:${hostType}`).toBe(200)
    expect(slugsOf(res.body), `${label}:${hostType}`).toEqual([stored.slug, pending.slug].sort())
  }
}

async function expectHostsStatus(
  app: DocsApp,
  bundle: HostBundle,
  status: number,
  label: string,
  hostTypes: readonly NonStaffHostType[] = NON_STAFF_HOST_TYPES,
) {
  for (const hostType of hostTypes) {
    const res = await getDocs(app, { hostType, hostSlug: bundle[hostType].hostSlug })
    expect(res.status, `${label}:${hostType}`).toBe(status)
  }
}

describeDb('integration: QVR-296 IWMS host-scoped document reads across org relationships', () => {
  it('QVR-296-AC1: network and practice-group parents list stored and pending docs on all 5 child host types without X-Org-Context', async () => {
    const network = await makeOrg('NetAC1', NETWORK_TYPE)
    const netChild = await makeOrg('NetChildAC1', PRACTICE_TYPE)
    await linkEdge(network, netChild, PORTFOLIO_CTX)
    const netUser = await makeUser(network)
    const netBundle = await seedFiveHostTypesWithDocs(netChild)

    const pg = await makeOrg('PgAC1', NETWORK_TYPE, { isPracticeGroup: true })
    const pgChild = await makeOrg('PgChildAC1', PRACTICE_TYPE)
    await linkEdge(pg, pgChild, PORTFOLIO_CTX)
    const pgUser = await makeUser(pg)
    const pgBundle = await seedFiveHostTypesWithDocs(pgChild)

    await expectHostsOk(
      makeIwmsDocsApp(() => buildPrincipal(netUser, network)),
      netBundle,
      'network',
    )
    await expectHostsOk(
      makeIwmsDocsApp(() => buildPrincipal(pgUser, pg)),
      pgBundle,
      'practice-group',
    )
  })

  it('QVR-296-AC2: host list excludes parent/sibling/unrelated orgId decoys, cross-hostType same-hostId decoys, and sibling hosts', async () => {
    const network = await makeOrg('NetAC2', NETWORK_TYPE)
    const childA = await makeOrg('ChildAAC2', PRACTICE_TYPE)
    const childB = await makeOrg('ChildBAC2', PRACTICE_TYPE)
    const unrelated = await makeOrg('UnrelAC2', PRACTICE_TYPE)
    await linkEdge(network, childA, PORTFOLIO_CTX)
    await linkEdge(network, childB, PORTFOLIO_CTX)
    const netUser = await makeUser(network)

    const bundleA = await seedFiveHostTypesWithDocs(childA)
    const bundleB = await seedFiveHostTypesWithDocs(childB)
    const vcA = bundleA.vendor_contract

    const decoys = [
      await seedDoc(network.id, 'vendor_contract', vcA.hostId, 'decoy-parent'),
      await seedDoc(childB.id, 'vendor_contract', vcA.hostId, 'decoy-sibling'),
      await seedDoc(unrelated.id, 'vendor_contract', vcA.hostId, 'decoy-unrelated'),
      await seedDoc(childA.id, 'ops_license', vcA.hostId, 'decoy-diff-host-type'),
      bundleB.vendor_contract.stored,
    ]

    const app = makeIwmsDocsApp(() => buildPrincipal(netUser, network))
    const res = await getDocs(app, { hostType: 'vendor_contract', hostSlug: vcA.hostSlug })
    expect(res.status).toBe(200)
    const returned = slugsOf(res.body)
    expect(returned).toEqual([vcA.stored.slug, vcA.pending.slug].sort())
    for (const d of decoys) expect(returned).not.toContain(d.slug)
  })

  it('QVR-296-AC3a-d: uncovered, deactivated-edge, reactivated-without-edges (QVR-36), and stakeholder-only children 404 across all 5 host types', async () => {
    const network = await makeOrg('NetAC3', NETWORK_TYPE)
    const netUser = await makeUser(network)
    const investor = await makeOrg('InvAC3', INVESTOR_TYPE)
    const invUser = await makeUser(investor)

    const uncovered = await makeOrg('UncovAC3', PRACTICE_TYPE)
    const deactEdgeChild = await makeOrg('DeactEdgeAC3', PRACTICE_TYPE)
    await linkEdge(network, deactEdgeChild, PORTFOLIO_CTX, { deactivated: true })

    const reactivatedChild = await makeOrg('ReactAC3', PRACTICE_TYPE)
    await linkEdge(network, reactivatedChild, PORTFOLIO_CTX)
    await runOrgDeactivation(AppDataSource.manager, reactivatedChild)
    reactivatedChild.deactivatedAt = null
    await AppDataSource.getRepository(Org).save(reactivatedChild)

    const stakeholderChild = await makeOrg('StakeAC3', PRACTICE_TYPE)
    await linkEdge(investor, stakeholderChild, STAKEHOLDER_CTX)

    const netApp = makeIwmsDocsApp(() => buildPrincipal(netUser, network))
    const invApp = makeIwmsDocsApp(() => buildPrincipal(invUser, investor))
    const cases: Array<[DocsApp, Org, string]> = [
      [netApp, uncovered, 'AC3a-no-edge'],
      [netApp, deactEdgeChild, 'AC3b-deact-edge'],
      [netApp, reactivatedChild, 'AC3c-reactivated'],
      [invApp, stakeholderChild, 'AC3d-stakeholder'],
    ]
    for (const [app, child, label] of cases) {
      await expectHostsStatus(app, await seedFiveHostTypesWithDocs(child), 404, label)
    }
  })

  it('QVR-296-AC3e & AC4: subset-assigned network caller sees P1 (200), gets 404 for unassigned P2, and gets 403 without feature grant', async () => {
    const network = await makeOrg('NetAC4', NETWORK_TYPE)
    const p1 = await makeOrg('P1AC4', PRACTICE_TYPE)
    const p2 = await makeOrg('P2AC4', PRACTICE_TYPE)
    await linkEdge(network, p1, PORTFOLIO_CTX)
    await linkEdge(network, p2, PORTFOLIO_CTX)
    const subUser = await makeUser(network, { assignAllIwms: false })
    await assignSubsetPractices(
      subUser.id,
      network.id,
      ['operational.facilities.manage', 'operational.equipment.manage'],
      [p1.id],
    )
    const subApp = makeIwmsDocsApp(() => buildPrincipal(subUser, network))
    await expectHostsOk(subApp, await seedFiveHostTypesWithDocs(p1), 'P1')
    await expectHostsStatus(subApp, await seedFiveHostTypesWithDocs(p2), 404, 'P2')

    const noEquipNet = await makeOrg('NoEquipAC4', NETWORK_TYPE, {
      features: ['operational.facilities.manage'],
    })
    const noEquipChild = await makeOrg('NoEquipChildAC4', PRACTICE_TYPE)
    await linkEdge(noEquipNet, noEquipChild, PORTFOLIO_CTX)
    const noEquipUser = await makeUser(noEquipNet)
    const noEquipBundle = await seedFiveHostTypesWithDocs(noEquipChild)
    const noEquipApp = makeIwmsDocsApp(() => buildPrincipal(noEquipUser, noEquipNet))
    const equip403 = await getDocs(noEquipApp, {
      hostType: 'equipment',
      hostSlug: noEquipBundle.equipment.hostSlug,
    })
    expect(equip403.status).toBe(403)
  })

  it('QVR-296-AC3f & AC3g: deactivated child hosts 404; unit-scoped parent sees Unit A and gets 404 on Unit B and org hosts', async () => {
    const pg = await makeOrg('PgUnitAC3fg', NETWORK_TYPE, { isPracticeGroup: true })
    const child = await makeOrg('ChildUnitAC3fg', PRACTICE_TYPE)
    await linkEdge(pg, child, PORTFOLIO_CTX)

    const fullUser = await makeUser(pg)
    const fullApp = makeIwmsDocsApp(() => buildPrincipal(fullUser, pg))
    const deactBundle = await seedFiveHostTypesWithDocs(child, { deactivated: true })
    await expectHostsStatus(fullApp, deactBundle, 404, 'deact', RECORD_HOST_TYPES)

    const locA = await makeLocation(child, 'Unit A Clinic')
    const locB = await makeLocation(child, 'Unit B Clinic')
    const unitA = await seedGroupOperatingUnit(pg, 'UnitA', [locA])
    await seedGroupOperatingUnit(pg, 'UnitB', [locB])
    const unitUser = await makeUser(pg, { isAdmin: false })
    const unitScope = await grantUserUnitScope(unitUser, pg, unitA, [locA.id])
    const bundleA = await seedFiveHostTypesWithDocs(child, { location: locA })
    const bundleB = await seedFiveHostTypesWithDocs(child, { location: locB })
    const unitApp = makeIwmsDocsApp(() =>
      buildPrincipal(unitUser, pg, { nonclinicalScope: unitScope }),
    )

    await expectHostsOk(unitApp, bundleA, 'unitA', RECORD_HOST_TYPES)
    await expectHostsStatus(unitApp, bundleB, 404, 'unitB', NON_STAFF_HOST_TYPES)
  })

  it('QVR-296-AC5: child practice gets 404 on parent and sibling hosts and 200 on its own hosts', async () => {
    const network = await makeOrg('NetAC5', NETWORK_TYPE)
    const childA = await makeOrg('ChildAAC5', PRACTICE_TYPE)
    const childB = await makeOrg('ChildBAC5', PRACTICE_TYPE)
    await linkEdge(network, childA, PORTFOLIO_CTX)
    await linkEdge(network, childB, PORTFOLIO_CTX)

    const userA = await makeUser(childA)
    const appA = makeIwmsDocsApp(() => buildPrincipal(userA, childA))
    await expectHostsOk(appA, await seedFiveHostTypesWithDocs(childA), 'own')
    await expectHostsStatus(appA, await seedFiveHostTypesWithDocs(network), 404, 'parent')
    await expectHostsStatus(appA, await seedFiveHostTypesWithDocs(childB), 404, 'sibling')
  })

  it('QVR-296-AC5a: hostType=org and ownerPracticeSlug return identical rows for unrestricted parent; unit-scoped gets 404 vs 403', async () => {
    const pg = await makeOrg('PgAC5a', NETWORK_TYPE, { isPracticeGroup: true })
    const child = await makeOrg('ChildAC5a', PRACTICE_TYPE)
    await linkEdge(pg, child, PORTFOLIO_CTX)
    const loc = await makeLocation(child, 'Clinic AC5a')
    const unit = await seedGroupOperatingUnit(pg, 'Unit5a', [loc])
    await seedFiveHostTypesWithDocs(child, { location: loc })

    const unrestrictedUser = await makeUser(pg)
    const unrestrictedApp = makeIwmsDocsApp(() => buildPrincipal(unrestrictedUser, pg))
    const byHost = await getDocs(unrestrictedApp, { hostType: 'org', hostSlug: child.slug })
    const byRegistry = await getDocs(unrestrictedApp, {
      scope: 'org',
      ownerPracticeSlug: child.slug,
    })
    expect(byHost.status).toBe(200)
    expect(byRegistry.status).toBe(200)
    expect(slugsOf(byHost.body)).toEqual(slugsOf(byRegistry.body))
    expect(slugsOf(byHost.body).length).toBe(2)

    const unitUser = await makeUser(pg, { isAdmin: false })
    const unitScope = await grantUserUnitScope(unitUser, pg, unit, [loc.id])
    const unitApp = makeIwmsDocsApp(() =>
      buildPrincipal(unitUser, pg, { nonclinicalScope: unitScope }),
    )
    expect((await getDocs(unitApp, { hostType: 'org', hostSlug: child.slug })).status).toBe(404)
    expect((await getDocs(unitApp, { scope: 'org', ownerPracticeSlug: child.slug })).status).toBe(
      403,
    )
  })

  it('QVR-296-AC5b: support_service caller lists covered network/practice host docs (matching single-doc GET) and gets 404 on uncovered/deactivated/stakeholder targets', async () => {
    const support = await makeOrg('SupportAC5b', SUPPORT_TYPE)
    const coveredNet = await makeOrg('CovNetAC5b', NETWORK_TYPE)
    const coveredPrac = await makeOrg('CovPracAC5b', PRACTICE_TYPE)
    const uncoveredPrac = await makeOrg('UncovPracAC5b', PRACTICE_TYPE)
    const deactPrac = await makeOrg('DeactEdgePracAC5b', PRACTICE_TYPE)
    const stakeholderPrac = await makeOrg('StakePracAC5b', PRACTICE_TYPE)

    await linkEdge(support, coveredNet, SUPPORT_CTX)
    await linkEdge(support, coveredPrac, SUPPORT_CTX)
    await linkEdge(support, deactPrac, SUPPORT_CTX, { deactivated: true })
    await linkEdge(support, stakeholderPrac, STAKEHOLDER_CTX)
    const holdingNet = await makeOrg('HoldNetAC5b', NETWORK_TYPE)
    await linkEdge(holdingNet, coveredPrac, HOLDING_CTX)

    const supportUser = await makeUser(support)
    const supportApp = makeIwmsDocsApp(() => buildPrincipal(supportUser, support))

    for (const bundle of [
      await seedFiveHostTypesWithDocs(coveredNet),
      await seedFiveHostTypesWithDocs(coveredPrac),
    ]) {
      await expectHostsOk(supportApp, bundle, 'covered')
      for (const hostType of NON_STAFF_HOST_TYPES) {
        const single = await request(supportApp).get(
          `/api/documents/${bundle[hostType].stored.slug}`,
        )
        expect(single.status).toBe(200)
      }
    }
    await expectHostsStatus(
      supportApp,
      await seedFiveHostTypesWithDocs(uncoveredPrac),
      404,
      'uncov',
    )
    await expectHostsStatus(supportApp, await seedFiveHostTypesWithDocs(deactPrac), 404, 'deact')
    await expectHostsStatus(
      supportApp,
      await seedFiveHostTypesWithDocs(stakeholderPrac),
      404,
      'stk',
    )
  })

  it('QVR-296-AC6a: staff host branch keeps multi-org staff scope across two practices and subset/empty scope untouched', async () => {
    const network = await makeStaffOrg('NetAC6a', NETWORK_TYPE)
    const pracA = await makeStaffOrg('PracAAC6a', PRACTICE_TYPE)
    const pracB = await makeStaffOrg('PracBAC6a', PRACTICE_TYPE)
    await linkEdge(network, pracA, PORTFOLIO_CTX)
    await linkEdge(network, pracB, PORTFOLIO_CTX)

    const sharedStaff = await makeStaffUser({
      org: pracA,
      extraOrgs: [pracB],
      firstName: 'Jordan',
      lastName: 'Shared',
      isProvider: true,
    })
    const docA = await seedDoc(pracA.id, 'staff', sharedStaff.id, 'Staff Lic A', {
      documentType: 'license',
    })
    const docB = await seedDoc(pracB.id, 'staff', sharedStaff.id, 'Staff Lic B', {
      documentType: 'license',
    })

    const netAdmin = (lastName: string) =>
      makeStaffUser({ org: network, firstName: 'Net', lastName, isAdmin: true })

    const netAll = await netAdmin('All')
    await seedNetworkStaffAssignment(netAll.id, network.id, { allPractices: true })
    const allRes = await getDocs(makeStaffApp(netAll, network), {
      hostType: 'staff',
      hostSlug: sharedStaff.slug,
    })
    expect(allRes.status).toBe(200)
    expect(slugsOf(allRes.body)).toEqual([docA.slug, docB.slug].sort())

    const netSubA = await netAdmin('SubA')
    await seedNetworkStaffAssignment(netSubA.id, network.id, {
      allPractices: false,
      practiceOrgIds: [pracA.id],
    })
    const subRes = await getDocs(makeStaffApp(netSubA, network), {
      hostType: 'staff',
      hostSlug: sharedStaff.slug,
    })
    expect(subRes.status).toBe(200)
    expect(slugsOf(subRes.body)).toEqual([docA.slug])

    const staffOnlyBDoc = await makeStaffUser({
      org: pracA,
      extraOrgs: [pracB],
      firstName: 'Alex',
      lastName: 'OnlyBDoc',
      isProvider: true,
    })
    await seedDoc(pracB.id, 'staff', staffOnlyBDoc.id, 'Staff Lic Only B', {
      documentType: 'license',
    })
    const emptyRes = await getDocs(makeStaffApp(netSubA, network), {
      hostType: 'staff',
      hostSlug: staffOnlyBDoc.slug,
    })
    expect(emptyRes.status).toBe(200)
    expect(emptyRes.body).toEqual([])

    const netNone = await netAdmin('None')
    const denied = await getDocs(makeStaffApp(netNone, network), {
      hostType: 'staff',
      hostSlug: sharedStaff.slug,
    })
    expect(denied.status).toBe(403)
  })

  it('QVR-296-AC7: GET /api/vendor-contracts documentCount/hasPendingDocument agrees with GET /api/documents at parent and child', async () => {
    const network = await makeOrg('NetAC7', NETWORK_TYPE)
    const child = await makeOrg('ChildAC7', PRACTICE_TYPE)
    await linkEdge(network, child, PORTFOLIO_CTX)
    const netUser = await makeUser(network)
    const childUser = await makeUser(child)

    const vendor = await makeVendor(child, 'AC7 Vendor')
    const contractA = await makeContract(child, vendor)
    const contractB = await makeContract(child, vendor)

    const aStored1 = await seedDoc(child.id, 'vendor_contract', contractA.id, 'A Stored 1')
    const aStored2 = await seedDoc(child.id, 'vendor_contract', contractA.id, 'A Stored 2')
    const aPending = await seedDoc(child.id, 'vendor_contract', contractA.id, 'A Pending', {
      status: 'pending',
    })
    await seedDoc(child.id, 'vendor_contract', contractA.id, 'A Deactivated', {
      deactivatedAt: new Date(),
    })
    await seedDoc(network.id, 'vendor_contract', contractA.id, 'A Decoy Parent OrgId')
    const bPending = await seedDoc(child.id, 'vendor_contract', contractB.id, 'B Pending Only', {
      status: 'pending',
    })

    for (const [label, user, org] of [
      ['parent', netUser, network],
      ['child', childUser, child],
    ] as const) {
      const app = makeIwmsDocsApp(() => buildPrincipal(user, org))
      const listRes = await request(app).get('/api/vendor-contracts')
      expect(listRes.status, label).toBe(200)
      const rows = listRes.body as Array<{
        slug: string
        documentCount: number
        hasPendingDocument: boolean
      }>
      const rowA = rows.find((r) => r.slug === contractA.slug)
      const rowB = rows.find((r) => r.slug === contractB.slug)
      expect(rowA?.documentCount, `${label}:A`).toBe(2)
      expect(rowA?.hasPendingDocument, `${label}:A`).toBe(true)
      expect(rowB?.documentCount, `${label}:B`).toBe(0)
      expect(rowB?.hasPendingDocument, `${label}:B`).toBe(true)

      const docsA = await getDocs(app, { hostType: 'vendor_contract', hostSlug: contractA.slug })
      expect(docsA.status, `${label}:docsA`).toBe(200)
      expect(slugsOf(docsA.body)).toEqual([aStored1.slug, aStored2.slug, aPending.slug].sort())
      expect((docsA.body as DocumentResponse[]).filter((d) => d.status === 'stored').length).toBe(
        rowA?.documentCount,
      )

      const docsB = await getDocs(app, { hostType: 'vendor_contract', hostSlug: contractB.slug })
      expect(docsB.status, `${label}:docsB`).toBe(200)
      expect(slugsOf(docsB.body)).toEqual([bPending.slug])
    }
  })

  it('BH296P-1: includeDeactivated=true exposes soft-deleted doc metadata on covered child host while content and download-url stay 404', async () => {
    const network = await makeOrg('NetBH', NETWORK_TYPE)
    const child = await makeOrg('ChildBH', PRACTICE_TYPE)
    await linkEdge(network, child, PORTFOLIO_CTX)
    const netUser = await makeUser(network)
    const vendor = await makeVendor(child, 'BH Vendor')
    const contract = await makeContract(child, vendor)

    const active = await seedDoc(child.id, 'vendor_contract', contract.id, 'Active Agreement', {
      fileName: 'active-agreement.pdf',
      notes: 'Current term',
    })
    const softDeleted = await seedDoc(
      child.id,
      'vendor_contract',
      contract.id,
      'Archived Addendum',
      {
        fileName: 'archived-addendum.pdf',
        notes: 'Superseded in 2025',
        deactivatedAt: new Date(),
      },
    )

    const app = makeIwmsDocsApp(() => buildPrincipal(netUser, network))
    const defaultList = await getDocs(app, { hostType: 'vendor_contract', hostSlug: contract.slug })
    expect(defaultList.status).toBe(200)
    expect(slugsOf(defaultList.body)).toEqual([active.slug])

    const withDeleted = await getDocs(app, {
      hostType: 'vendor_contract',
      hostSlug: contract.slug,
      includeDeactivated: 'true',
    })
    expect(withDeleted.status).toBe(200)
    const deletedRow = (withDeleted.body as DocumentResponse[]).find(
      (d) => d.slug === softDeleted.slug,
    )
    expect(deletedRow).toMatchObject({
      title: 'Archived Addendum',
      fileName: 'archived-addendum.pdf',
      notes: 'Superseded in 2025',
    })
    expect(deletedRow?.deactivatedAt).not.toBeNull()

    expect((await request(app).get(`/api/documents/${softDeleted.slug}/content`)).status).toBe(404)
    expect((await request(app).get(`/api/documents/${softDeleted.slug}/download-url`)).status).toBe(
      404,
    )
  })
})
