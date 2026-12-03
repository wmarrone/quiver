import {
  generateSlug,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
  type FeatureKey,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { backfillFinancialPersonAssignments } from '../../../apps/api/src/migrations/1745645100149-FinancialPersonAssignmentBackfill'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrInvoice } from '../../../apps/api/src/entities/CdrInvoice'
import { CdrLineItem } from '../../../apps/api/src/entities/CdrLineItem'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { Location } from '../../../apps/api/src/entities/Location'
import { LocationTag } from '../../../apps/api/src/entities/LocationTag'
import { LocationTagAssignment } from '../../../apps/api/src/entities/LocationTagAssignment'
import { OperatingUnit } from '../../../apps/api/src/entities/OperatingUnit'
import { Org } from '../../../apps/api/src/entities/Org'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { wallPartsInZone } from '../../../apps/api/src/services/financial/locationMonthWindow'
import { seedAuthDomain, seedOrg, seedRelationship, seedUser } from '../seed'

export const NETWORK = ORG_TYPE_BY_KEY.get('network')!.code
export const PRACTICE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
export const SUPPORT_SERVICE = ORG_TYPE_BY_KEY.get('support_service')!.code
export const INVESTOR = ORG_TYPE_BY_KEY.get('investor')!.code
export const PORTFOLIO = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
export const HOLDING = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code
const SUPPORT = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
export const STAKEHOLDER = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code

export const ZONE = 'America/Chicago'
export const P_CENTS = 11_100
export const Q_CENTS = 22_200
export const HELD_CENTS = 5_100
export const DEEP_CENTS = 6_100
export const BLOCKED_CENTS = 7_100

export type Site = {
  org: Org
  location: Location
  unit: OperatingUnit
  tag: LocationTag
  patientSlug: string
  patientName: string
}

export type Caller = { email: string }

export type World = {
  orgIds: number[]
  r1: Org
  n: Org
  s: Org
  r1p: Site
  r2p: Site
  p: Site
  pUnattributedPatientSlug: string
  q: Site
  y: Org
  further: Org
  investor: Org
  held: Site
  deepGroup: Org
  deepPractice: Site
  behindSupport: Site
  otherInvestorPractice: Site
  r1User: Caller
  nUser: Caller
  sUser: Caller
  investorUser: Caller
  otherInvestorUser: Caller
  networkUser: Caller
  holdingUser: Caller
  stakeholderUser: Caller
  networkHome: Org
  holdingHome: Org
  stakeholderHome: Org
  networkNear: Site
  networkDeepGroup: Org
  networkDeep: Site
  holdingNear: Site
  holdingDeepGroup: Org
  holdingDeep: Site
  stakeholderNear: Site
  stakeholderDeepGroup: Org
  stakeholderDeep: Site
  stakeholderNetwork: Org
  notSourced: Site
  deactivatedBridge: Org
  networkBehind: Site
  holdingBehind: Site
  stakeholderBehind: Site
  networkExcluded: Excluded
  holdingExcluded: Excluded
  investorExcluded: Excluded
  stakeholderExcluded: Excluded
}

export type Excluded = {
  sibling: Site
  dead: Org
  notSourced: Org
  orgIds: number[]
}

function issuedInCurrentCivilMonth(): Date {
  const wall = wallPartsInZone(new Date(), ZONE)
  return new Date(Date.UTC(wall.year, wall.month - 1, wall.day, 12, 0, 0))
}

export async function seedWorld(): Promise<World> {
  const label = generateSlug()
  const sys = await seedOrg(AppDataSource, { name: `Rollup ${label} sys`, type: 0 })
  process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)

  const h = await seedOrg(AppDataSource, { name: `Rollup ${label} holding`, type: NETWORK })
  const r1 = await seedOrg(AppDataSource, { name: `Rollup ${label} region one`, type: NETWORK })
  const r2 = await seedOrg(AppDataSource, { name: `Rollup ${label} region two`, type: NETWORK })
  const n = await seedOrg(AppDataSource, { name: `Rollup ${label} network`, type: NETWORK })
  const s = await seedOrg(AppDataSource, { name: `Rollup ${label} support`, type: SUPPORT_SERVICE })
  const m = await seedOrg(AppDataSource, { name: `Rollup ${label} other network`, type: NETWORK })

  const r1p = await seedSite(`R1 practice ${label}`, 33_300, 'Quinlan North')
  const r2p = await seedSite(`R2 practice ${label}`, 44_400, 'Sibling West')
  const p = await seedSite(`P practice ${label}`, P_CENTS, 'Portfolio East')
  const pUnattributedPatientSlug = await seedUnattributedDevice(p.org.id, 'Portfolio Unassigned')
  const q = await seedSite(`Q practice ${label}`, Q_CENTS, 'Tenant South')
  const y = await seedOrg(AppDataSource, { name: `Y practice ${label}`, type: PRACTICE })
  const further = await seedOrg(AppDataSource, { name: `Y further ${label}`, type: PRACTICE })

  const links = [
    seedRelationship(AppDataSource, { sourceOrgId: h.id, targetOrgId: r1.id, context: HOLDING }),
    seedRelationship(AppDataSource, { sourceOrgId: h.id, targetOrgId: r2.id, context: HOLDING }),
    seedRelationship(AppDataSource, {
      sourceOrgId: r1.id,
      targetOrgId: r1p.org.id,
      context: PORTFOLIO,
    }),
    seedRelationship(AppDataSource, {
      sourceOrgId: r2.id,
      targetOrgId: r2p.org.id,
      context: PORTFOLIO,
    }),
    seedRelationship(AppDataSource, {
      sourceOrgId: n.id,
      targetOrgId: p.org.id,
      context: PORTFOLIO,
    }),
    seedRelationship(AppDataSource, { sourceOrgId: s.id, targetOrgId: p.org.id, context: SUPPORT }),
    seedRelationship(AppDataSource, { sourceOrgId: s.id, targetOrgId: q.org.id, context: SUPPORT }),
    seedRelationship(AppDataSource, {
      sourceOrgId: m.id,
      targetOrgId: q.org.id,
      context: PORTFOLIO,
    }),
    seedRelationship(AppDataSource, { sourceOrgId: n.id, targetOrgId: y.id, context: STAKEHOLDER }),
    seedRelationship(AppDataSource, {
      sourceOrgId: y.id,
      targetOrgId: further.id,
      context: STAKEHOLDER,
    }),
  ]
  await Promise.all(links)

  const investor = await seedOrg(AppDataSource, {
    name: `Rollup ${label} investor`,
    type: INVESTOR,
  })
  const heldParent = await seedOrg(AppDataSource, {
    name: `Rollup ${label} held parent`,
    type: NETWORK,
  })
  const held = await seedSite(`Held practice ${label}`, HELD_CENTS, 'Held North')
  await seedRelationship(AppDataSource, {
    sourceOrgId: heldParent.id,
    targetOrgId: held.org.id,
    context: PORTFOLIO,
  })
  await seedRelationship(AppDataSource, {
    sourceOrgId: investor.id,
    targetOrgId: held.org.id,
    context: STAKEHOLDER,
  })
  const invested = await seedOrg(AppDataSource, { name: `Rollup ${label} invested`, type: NETWORK })
  await seedRelationship(AppDataSource, {
    sourceOrgId: investor.id,
    targetOrgId: invested.id,
    context: STAKEHOLDER,
  })
  const deep = await seedPastCap(invested.id, `Investor deep ${label}`, DEEP_CENTS, BLOCKED_CENTS)
  const investorExcluded = await seedExcluded(invested.id, deep.group.id, `Investor ${label}`)
  const otherInvestor = await seedOrg(AppDataSource, {
    name: `Rollup ${label} investor two`,
    type: INVESTOR,
  })
  const otherInvestorPractice = await seedSite(`Other investor ${label}`, 8_100, 'Other East')
  await seedRelationship(AppDataSource, {
    sourceOrgId: otherInvestor.id,
    targetOrgId: otherInvestorPractice.org.id,
    context: STAKEHOLDER,
  })

  const networkHome = await seedOrg(AppDataSource, {
    name: `Rollup ${label} portfolio home`,
    type: NETWORK,
    isPracticeGroup: true,
  })
  const networkNear = await seedBarePractice(`Portfolio near ${label}`)
  await seedRelationship(AppDataSource, {
    sourceOrgId: networkHome.id,
    targetOrgId: networkNear.org.id,
    context: PORTFOLIO,
  })
  const networkDeep = await seedPastCap(networkHome.id, `Portfolio deep ${label}`, 0, 0)
  const networkExcluded = await seedExcluded(
    networkHome.id,
    networkDeep.group.id,
    `Portfolio ${label}`,
  )

  const holdingHome = await seedOrg(AppDataSource, {
    name: `Rollup ${label} holding home`,
    type: NETWORK,
    isPracticeGroup: true,
  })
  const holdingNear = await seedBarePractice(`Holding near ${label}`)
  await seedRelationship(AppDataSource, {
    sourceOrgId: holdingHome.id,
    targetOrgId: holdingNear.org.id,
    context: PORTFOLIO,
  })
  const holdingDeep = await seedPastCap(holdingHome.id, `Holding deep ${label}`, 0, 0)
  const holdingExcluded = await seedExcluded(
    holdingHome.id,
    holdingDeep.group.id,
    `Holding ${label}`,
  )

  const stakeholderHome = await seedOrg(AppDataSource, {
    name: `Rollup ${label} stakeholder home`,
    type: NETWORK,
  })
  const stakeholderNearParent = await seedOrg(AppDataSource, {
    name: `Rollup ${label} near parent`,
    type: NETWORK,
  })
  const stakeholderNear = await seedBarePractice(`Stakeholder near ${label}`)
  await seedRelationship(AppDataSource, {
    sourceOrgId: stakeholderNearParent.id,
    targetOrgId: stakeholderNear.org.id,
    context: PORTFOLIO,
  })
  await seedRelationship(AppDataSource, {
    sourceOrgId: stakeholderHome.id,
    targetOrgId: stakeholderNear.org.id,
    context: STAKEHOLDER,
  })
  const stakeholderNetwork = await seedOrg(AppDataSource, {
    name: `Rollup ${label} stakeholder network`,
    type: NETWORK,
  })
  await seedRelationship(AppDataSource, {
    sourceOrgId: stakeholderHome.id,
    targetOrgId: stakeholderNetwork.id,
    context: STAKEHOLDER,
  })
  const stakeholderDeep = await seedPastCap(
    stakeholderNetwork.id,
    `Stakeholder deep ${label}`,
    0,
    0,
  )
  const stakeholderExcluded = await seedExcluded(
    stakeholderNetwork.id,
    stakeholderDeep.group.id,
    `Stakeholder ${label}`,
  )
  const notSourced = await seedSite(`Not sourced ${label}`, 8_100, 'Unsourced Patient')
  await seedRelationship(AppDataSource, {
    sourceOrgId: stakeholderNetwork.id,
    targetOrgId: notSourced.org.id,
    context: STAKEHOLDER,
  })
  const dead = await seedOrg(AppDataSource, { name: `Deactivated hop ${label}`, type: NETWORK })
  await AppDataSource.getRepository(Org).update(dead.id, {
    deactivatedAt: new Date('2020-01-01T00:00:00.000Z'),
  })
  const deactivatedBridge = await seedOrg(AppDataSource, {
    name: `Behind deactivated ${label}`,
    type: PRACTICE,
  })
  await seedRelationship(AppDataSource, {
    sourceOrgId: networkHome.id,
    targetOrgId: dead.id,
    context: HOLDING,
  })
  await seedRelationship(AppDataSource, {
    sourceOrgId: dead.id,
    targetOrgId: deactivatedBridge.id,
    context: PORTFOLIO,
  })

  const grantIds = [
    r1.id,
    n.id,
    s.id,
    investor.id,
    otherInvestor.id,
    networkHome.id,
    holdingHome.id,
    stakeholderHome.id,
  ]
  for (const orgId of grantIds) {
    await grant(orgId, 'financial.dashboard.practice')
    await grant(orgId, 'financial.dashboard.portfolio')
    await grant(orgId, 'vcp.planner')
  }
  await grant(investor.id, 'operational.facilities.manage')
  await grant(networkHome.id, 'operational.facilities.manage')
  await grant(stakeholderHome.id, 'operational.facilities.manage')

  const r1User = await seedCaller(r1.id, 'r1')
  const nUser = await seedCaller(n.id, 'n')
  const sUser = await seedCaller(s.id, 's')
  const investorUser = await seedCaller(investor.id, 'investor')
  const otherInvestorUser = await seedCaller(otherInvestor.id, 'investor-two')
  const networkUser = await seedCaller(networkHome.id, 'portfolio')
  const holdingUser = await seedCaller(holdingHome.id, 'holding')
  const stakeholderUser = await seedCaller(stakeholderHome.id, 'stakeholder')
  const backfillRunner = AppDataSource.createQueryRunner()
  try {
    await backfillFinancialPersonAssignments(backfillRunner)
  } finally {
    await backfillRunner.release()
  }

  return {
    orgIds: [
      sys.id,
      h.id,
      r1.id,
      r2.id,
      n.id,
      s.id,
      m.id,
      r1p.org.id,
      r2p.org.id,
      p.org.id,
      q.org.id,
      y.id,
      further.id,
      investor.id,
      heldParent.id,
      held.org.id,
      invested.id,
      ...deep.orgIds,
      ...investorExcluded.orgIds,
      otherInvestor.id,
      otherInvestorPractice.org.id,
      networkHome.id,
      networkNear.org.id,
      ...networkDeep.orgIds,
      ...networkExcluded.orgIds,
      holdingHome.id,
      holdingNear.org.id,
      ...holdingDeep.orgIds,
      ...holdingExcluded.orgIds,
      stakeholderHome.id,
      stakeholderNearParent.id,
      stakeholderNear.org.id,
      stakeholderNetwork.id,
      ...stakeholderDeep.orgIds,
      ...stakeholderExcluded.orgIds,
      notSourced.org.id,
      dead.id,
      deactivatedBridge.id,
    ],
    r1,
    n,
    s,
    r1p,
    r2p,
    p,
    pUnattributedPatientSlug,
    q,
    y,
    further,
    investor,
    held,
    deepGroup: deep.group,
    deepPractice: deep.practice,
    behindSupport: deep.behindSupport,
    otherInvestorPractice,
    r1User,
    nUser,
    sUser,
    investorUser,
    otherInvestorUser,
    networkUser,
    holdingUser,
    stakeholderUser,
    networkHome,
    holdingHome,
    stakeholderHome,
    networkNear,
    networkDeepGroup: networkDeep.group,
    networkDeep: networkDeep.practice,
    holdingNear,
    holdingDeepGroup: holdingDeep.group,
    holdingDeep: holdingDeep.practice,
    stakeholderNear,
    stakeholderDeepGroup: stakeholderDeep.group,
    stakeholderDeep: stakeholderDeep.practice,
    stakeholderNetwork,
    notSourced,
    deactivatedBridge,
    networkBehind: networkDeep.behindSupport,
    holdingBehind: holdingDeep.behindSupport,
    stakeholderBehind: stakeholderDeep.behindSupport,
    networkExcluded,
    holdingExcluded,
    investorExcluded,
    stakeholderExcluded,
  }
}

async function seedExcluded(
  anchorId: number,
  descendantId: number,
  label: string,
): Promise<Excluded> {
  const parent = await seedOrg(AppDataSource, { name: `${label} sibling parent`, type: NETWORK })
  const region = await seedOrg(AppDataSource, {
    name: `${label} sibling region`,
    type: NETWORK,
    isPracticeGroup: true,
  })
  const sibling = await seedBarePractice(`${label} sibling`)
  await seedRelationship(AppDataSource, {
    sourceOrgId: parent.id,
    targetOrgId: anchorId,
    context: HOLDING,
  })
  await seedRelationship(AppDataSource, {
    sourceOrgId: parent.id,
    targetOrgId: region.id,
    context: HOLDING,
  })
  await seedRelationship(AppDataSource, {
    sourceOrgId: region.id,
    targetOrgId: sibling.org.id,
    context: PORTFOLIO,
  })
  const dead = await seedOrg(AppDataSource, { name: `${label} dead hop`, type: NETWORK })
  await AppDataSource.getRepository(Org).update(dead.id, {
    deactivatedAt: new Date('2020-01-01T00:00:00.000Z'),
  })
  const deadPractice = await seedOrg(AppDataSource, {
    name: `${label} dead practice`,
    type: PRACTICE,
  })
  await seedRelationship(AppDataSource, {
    sourceOrgId: anchorId,
    targetOrgId: dead.id,
    context: HOLDING,
  })
  await seedRelationship(AppDataSource, {
    sourceOrgId: dead.id,
    targetOrgId: deadPractice.id,
    context: PORTFOLIO,
  })
  const notSourced = await seedOrg(AppDataSource, { name: `${label} not sourced`, type: PRACTICE })
  await seedRelationship(AppDataSource, {
    sourceOrgId: descendantId,
    targetOrgId: notSourced.id,
    context: STAKEHOLDER,
  })
  return {
    sibling,
    dead: deadPractice,
    notSourced,
    orgIds: [parent.id, region.id, sibling.org.id, dead.id, deadPractice.id, notSourced.id],
  }
}

async function seedPastCap(
  fromOrgId: number,
  label: string,
  practiceCents: number,
  blockedCents: number,
): Promise<{ orgIds: number[]; group: Org; practice: Site; behindSupport: Site }> {
  const orgIds: number[] = []
  let previous = fromOrgId
  let group: Org | null = null
  // Six holding hops, then the portfolio edge: seven edges. The grant walk,
  // the operator containment walk, and an omitted-depth practice walk are
  // all uncapped, so this practice is inside each of them.
  for (let hop = 0; hop < 6; hop += 1) {
    const node = await seedOrg(AppDataSource, {
      name: `${label} hop ${hop}`,
      type: NETWORK,
      isPracticeGroup: hop === 5,
    })
    if (hop === 5) {
      group = node
    }
    await seedRelationship(AppDataSource, {
      sourceOrgId: previous,
      targetOrgId: node.id,
      context: HOLDING,
    })
    previous = node.id
    orgIds.push(node.id)
  }
  if (group == null) throw new Error('past-cap chain did not name a practice group')
  const practice =
    practiceCents > 0
      ? await seedSite(`${label} practice`, practiceCents, 'Deep Practice')
      : await seedBarePractice(`${label} practice`)
  await seedRelationship(AppDataSource, {
    sourceOrgId: group.id,
    targetOrgId: practice.org.id,
    context: PORTFOLIO,
  })
  const support = await seedOrg(AppDataSource, { name: `${label} support`, type: SUPPORT_SERVICE })
  await seedRelationship(AppDataSource, {
    sourceOrgId: group.id,
    targetOrgId: support.id,
    context: HOLDING,
  })
  const behindSupport =
    blockedCents > 0
      ? await seedSite(`${label} blocked`, blockedCents, 'Blocked Practice')
      : await seedBarePractice(`${label} blocked`)
  await seedRelationship(AppDataSource, {
    sourceOrgId: support.id,
    targetOrgId: behindSupport.org.id,
    context: PORTFOLIO,
  })
  orgIds.push(practice.org.id, support.id, behindSupport.org.id)
  return { orgIds, group, practice, behindSupport }
}

async function seedBarePractice(name: string): Promise<Site> {
  const org = await seedOrg(AppDataSource, { name, type: PRACTICE })
  const unit = new OperatingUnit()
  unit.orgId = org.id
  unit.name = `${name} unit`
  unit.code = null
  unit.deactivatedAt = null
  const savedUnit = await AppDataSource.getRepository(OperatingUnit).save(unit)
  const location = new Location()
  location.orgId = org.id
  location.name = `${name} clinic`
  location.type = 'clinic'
  location.timeZone = ZONE
  location.internalCode = generateSlug()
  location.operatingUnitId = savedUnit.id
  location.deactivatedAt = null
  const savedLocation = await AppDataSource.getRepository(Location).save(location)
  const tag = new LocationTag()
  tag.orgId = org.id
  tag.name = `${name} tag`
  tag.deactivatedAt = null
  const savedTag = await AppDataSource.getRepository(LocationTag).save(tag)
  return {
    org,
    location: savedLocation,
    unit: savedUnit,
    tag: savedTag,
    patientSlug: '',
    patientName: name,
  }
}

async function seedCaller(orgId: number, local: string): Promise<Caller> {
  const domain = `${generateSlug()}.rollup-${local}.test`
  await seedAuthDomain(AppDataSource, {
    orgId,
    domain,
    providerType: 'cognito_native',
    syncStatus: 'active',
  })
  const email = `${local}@${domain}`
  await seedUser(AppDataSource, { orgId, email, isAdmin: true })
  return { email }
}

async function grant(orgId: number, featureKey: FeatureKey): Promise<void> {
  const org = await AppDataSource.getRepository(Org).findOne({ where: { id: orgId } })
  const roleKey =
    org != null && (org.type === PRACTICE || org.isPracticeGroup) ? 'practice_manager' : 'org_admin'
  const repo = AppDataSource.getRepository(OrgFeatureGrant)
  const existing = await repo.findOne({ where: { orgId, roleKey, featureKey } })
  if (existing == null) {
    const row = new OrgFeatureGrant()
    row.orgId = orgId
    row.roleKey = roleKey
    row.featureKey = featureKey
    row.enabled = true
    await repo.save(row)
    return
  }
  if (!existing.enabled) {
    existing.enabled = true
    await repo.save(existing)
  }
}

async function seedUnattributedDevice(orgId: number, patientName: string): Promise<string> {
  const run = new CdrIngestionRun()
  run.orgId = orgId
  run.importMechanism = 2
  run.sourceRef = 'practice-rollup-scope'
  run.startedAt = new Date()
  run.status = 'succeeded'
  const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)
  const cap = new CdrSourceCapture()
  cap.orgId = orgId
  cap.firstRunId = savedRun.id
  cap.lastRunId = savedRun.id
  cap.ehrSystem = 1
  cap.ehrRecordKind = 'invoice'
  cap.ehrRecordId = generateSlug()
  cap.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
  cap.hashVersion = 1
  cap.rawPayload = {}
  cap.firstSeenAt = new Date()
  cap.lastSeenAt = new Date()
  const savedCap = await AppDataSource.getRepository(CdrSourceCapture).save(cap)
  const [givenName, familyName] = patientName.split(' ')
  const patient = new CdrPatient()
  patient.orgId = orgId
  patient.sourceCaptureId = savedCap.id
  patient.givenName = givenName ?? patientName
  patient.familyName = familyName ?? 'Rollup'
  patient.displayFullName = patientName
  patient.ehrSystem = null
  patient.ehrId = null
  patient.deactivatedAt = null
  const savedPatient = await AppDataSource.getRepository(CdrPatient).save(patient)
  const invoice = new CdrInvoice()
  invoice.orgId = orgId
  invoice.patientId = savedPatient.id
  invoice.locationId = null
  invoice.sourceCaptureId = savedCap.id
  invoice.status = null
  invoice.issuedAt = issuedInCurrentCivilMonth()
  invoice.totalAmountCents = '0'
  invoice.deactivatedAt = null
  const savedInvoice = await AppDataSource.getRepository(CdrInvoice).save(invoice)
  const line = new CdrLineItem()
  line.orgId = orgId
  line.invoiceId = savedInvoice.id
  line.sourceCaptureId = savedCap.id
  line.description = 'Fixture hearing aid'
  line.typeCode = 'HAID'
  line.quantity = '1'
  line.totalAmountCents = '0'
  line.deliveredAt = null
  line.deactivatedAt = null
  await AppDataSource.getRepository(CdrLineItem).save(line)
  return savedPatient.slug
}

async function seedSite(name: string, cents: number, patientName: string): Promise<Site> {
  const org = await seedOrg(AppDataSource, { name, type: PRACTICE, isHipaaCe: true })
  const run = new CdrIngestionRun()
  run.orgId = org.id
  run.importMechanism = 2
  run.sourceRef = 'practice-rollup-scope'
  run.startedAt = new Date()
  run.status = 'succeeded'
  const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)

  const cap = new CdrSourceCapture()
  cap.orgId = org.id
  cap.firstRunId = savedRun.id
  cap.lastRunId = savedRun.id
  cap.ehrSystem = 1
  cap.ehrRecordKind = 'invoice'
  cap.ehrRecordId = generateSlug()
  cap.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
  cap.hashVersion = 1
  cap.rawPayload = {}
  cap.firstSeenAt = new Date()
  cap.lastSeenAt = new Date()
  const savedCap = await AppDataSource.getRepository(CdrSourceCapture).save(cap)

  const unit = new OperatingUnit()
  unit.orgId = org.id
  unit.name = `${name} unit`
  unit.code = null
  unit.deactivatedAt = null
  const savedUnit = await AppDataSource.getRepository(OperatingUnit).save(unit)

  const location = new Location()
  location.orgId = org.id
  location.name = `${name} clinic`
  location.type = 'clinic'
  location.timeZone = ZONE
  location.internalCode = generateSlug()
  location.operatingUnitId = savedUnit.id
  location.deactivatedAt = null
  const savedLocation = await AppDataSource.getRepository(Location).save(location)

  const tag = new LocationTag()
  tag.orgId = org.id
  tag.name = `${name} tag`
  tag.deactivatedAt = null
  const savedTag = await AppDataSource.getRepository(LocationTag).save(tag)
  const assignment = new LocationTagAssignment()
  assignment.locationTagId = savedTag.id
  assignment.locationId = savedLocation.id
  await AppDataSource.getRepository(LocationTagAssignment).save(assignment)

  const [givenName, familyName] = patientName.split(' ')
  const patient = new CdrPatient()
  patient.orgId = org.id
  patient.sourceCaptureId = savedCap.id
  patient.givenName = givenName ?? patientName
  patient.familyName = familyName ?? 'Rollup'
  patient.displayFullName = patientName
  patient.ehrSystem = null
  patient.ehrId = null
  patient.deactivatedAt = null
  const savedPatient = await AppDataSource.getRepository(CdrPatient).save(patient)

  const invoice = new CdrInvoice()
  invoice.orgId = org.id
  invoice.patientId = savedPatient.id
  invoice.locationId = savedLocation.id
  invoice.sourceCaptureId = savedCap.id
  invoice.status = null
  invoice.issuedAt = issuedInCurrentCivilMonth()
  invoice.totalAmountCents = String(cents)
  invoice.deactivatedAt = null
  const savedInvoice = await AppDataSource.getRepository(CdrInvoice).save(invoice)

  const line = new CdrLineItem()
  line.orgId = org.id
  line.invoiceId = savedInvoice.id
  line.sourceCaptureId = savedCap.id
  line.description = 'Fixture hearing aid'
  line.typeCode = 'HAID'
  line.quantity = '1'
  line.totalAmountCents = String(cents)
  line.deliveredAt = null
  line.deactivatedAt = null
  await AppDataSource.getRepository(CdrLineItem).save(line)

  return {
    org,
    location: savedLocation,
    unit: savedUnit,
    tag: savedTag,
    patientSlug: savedPatient.slug,
    patientName,
  }
}

export async function cleanupWorld(orgIds: number[]): Promise<void> {
  if (!AppDataSource.isInitialized || orgIds.length === 0) return
  await AppDataSource.query(
    `DELETE FROM rpt_org_location_monthly_kpi_snapshot WHERE org_id IN (?)`,
    [orgIds],
  )
  await AppDataSource.query(
    `DELETE h FROM rpt_location_monthly_hours h
     INNER JOIN location l ON l.id = h.location_id
     WHERE l.org_id IN (?)`,
    [orgIds],
  )
  await AppDataSource.query(
    `DELETE a FROM rpt_provider_location_assignment a
     INNER JOIN location l ON l.id = a.location_id
     WHERE l.org_id IN (?)`,
    [orgIds],
  )
  await AppDataSource.query(
    `DELETE a FROM location_tag_assignment a
     INNER JOIN location_tag t ON t.id = a.location_tag_id
     WHERE t.org_id IN (?)`,
    [orgIds],
  )
  await AppDataSource.query(
    `DELETE g FROM user_operating_unit_grant g
     INNER JOIN user u ON u.id = g.user_id
     WHERE u.org_id IN (?) OR g.org_id IN (?)`,
    [orgIds, orgIds],
  )
  for (const table of [
    'cdr_ehr_user',
    'cdr_line_item',
    'cdr_invoice',
    'cdr_patient',
    'cdr_source_capture',
    'cdr_ingestion_run',
    'contact',
    'document',
    'org_operational_profile',
    'location',
    'operating_unit',
    'location_tag',
    'rpt_org_monthly_cohort_member',
    'rpt_org_monthly_cohort_materialized',
    'rpt_org_cohort_recompute_lock',
    'rpt_org_planner_metric_snapshot',
  ]) {
    await AppDataSource.query(`DELETE FROM \`${table}\` WHERE org_id IN (?)`, [orgIds])
  }
  for (const table of [
    'vcp_plan_frozen_month',
    'vcp_plan_revision',
    'vcp_plan_unit',
    'vcp_plan_group',
  ]) {
    await AppDataSource.query(
      `DELETE child FROM \`${table}\` child
       INNER JOIN vcp_plan plan ON plan.id = child.plan_id
       WHERE plan.org_id IN (?)`,
      [orgIds],
    )
  }
  await AppDataSource.query(`DELETE FROM vcp_plan WHERE org_id IN (?)`, [orgIds])
  await AppDataSource.query(
    `DELETE FROM org_relationship WHERE source_org_id IN (?) OR target_org_id IN (?)`,
    [orgIds, orgIds],
  )
  await deleteOrgAudit(orgIds)
  await AppDataSource.query(
    `DELETE FROM user_feature_assignment_practice WHERE practice_org_id IN (?)`,
    [orgIds],
  )
  await AppDataSource.query(
    `DELETE FROM user_feature_assignment WHERE org_id IN (?) OR user_id IN (SELECT id FROM user WHERE org_id IN (?))`,
    [orgIds, orgIds],
  )
  await AppDataSource.query(
    `DELETE FROM user_org_membership WHERE org_id IN (?) OR user_id IN (SELECT id FROM user WHERE org_id IN (?))`,
    [orgIds, orgIds],
  )
  await AppDataSource.query(`DELETE FROM org_feature_grant WHERE org_id IN (?)`, [orgIds])
  await AppDataSource.query(`DELETE FROM user WHERE org_id IN (?)`, [orgIds])
  await AppDataSource.query(`DELETE FROM auth_domain WHERE org_id IN (?)`, [orgIds])
  await deleteOrgAudit(orgIds)
  try {
    await AppDataSource.query(`DELETE FROM org WHERE id IN (?)`, [orgIds])
  } catch (error) {
    if (!isAuditActorOrgFk(error)) throw error
    await deleteOrgAudit(orgIds)
    await AppDataSource.query(`DELETE FROM org WHERE id IN (?)`, [orgIds])
  }
}

/** Audit rows can land while a timed-out history read is still finishing. */
async function deleteOrgAudit(orgIds: number[]): Promise<void> {
  await AppDataSource.query(
    `DELETE a FROM audit_log a
      LEFT JOIN user u ON u.id = a.actor_user_id
      WHERE a.actor_org_id IN (?)
         OR a.effective_org_id IN (?)
         OR u.org_id IN (?)`,
    [orgIds, orgIds, orgIds],
  )
}

function isAuditActorOrgFk(error: unknown): boolean {
  if (typeof error !== 'object' || error == null || !('driverError' in error)) return false
  const driver = (error as { driverError?: { errno?: number; sqlMessage?: string } }).driverError
  return driver?.errno === 1451 && (driver.sqlMessage?.includes('FK_audit_actor_org') ?? false)
}
