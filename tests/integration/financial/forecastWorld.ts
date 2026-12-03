import {
  generateSlug,
  NONCLINICAL_SCOPE_BY_KEY,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { backfillFinancialPersonAssignments } from '../../../apps/api/src/migrations/1745645100149-FinancialPersonAssignmentBackfill'
import { CdrAppointmentType } from '../../../apps/api/src/entities/CdrAppointmentType'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrInvoice } from '../../../apps/api/src/entities/CdrInvoice'
import { CdrLineItem } from '../../../apps/api/src/entities/CdrLineItem'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { CdrVisit } from '../../../apps/api/src/entities/CdrVisit'
import { Location } from '../../../apps/api/src/entities/Location'
import { OperatingUnit } from '../../../apps/api/src/entities/OperatingUnit'
import type { Org } from '../../../apps/api/src/entities/Org'
import type { User } from '../../../apps/api/src/entities/User'
import { UserOperatingUnitGrant } from '../../../apps/api/src/entities/UserOperatingUnitGrant'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
import { currentMonthWindow } from '../../../apps/api/src/services/financial/locationMonthWindow'
import { seedAuthDomain, seedOrg, seedRelationship, seedUser } from '../seed'

export const FORECAST_ZONE = 'America/Chicago'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/**
 * The forecast reads "now" from the server clock, so seeded visits sit relative to it.
 * Within an hour of a Chicago month boundary the past and future rows cannot both land
 * in the current month; callers skip rather than assert a different month.
 */
export function forecastClock(now = new Date()): { now: Date; roomy: boolean } {
  const window = currentMonthWindow(now, FORECAST_ZONE)
  const ahead = window.endExclusive.getTime() - now.getTime()
  const behind = now.getTime() - window.startInclusive.getTime()
  return { now, roomy: ahead >= 3 * HOUR && behind >= HOUR }
}

type Practice = { org: Org; captureId: string }

export type ForecastUser = { user: User; email: string }

export type ForecastWorld = {
  practiceA: Org
  practiceB: Org
  partnerPractice: Org
  investor: Org
  main: Location
  annex: Location
  unit: OperatingUnit
  /** Practice A admin: org-wide nonclinical scope, PHI at home. */
  admin: ForecastUser
  /** Practice A non-admin limited to the operating unit that holds `main`. */
  unitUser: ForecastUser
  /** Practice A non-admin whose membership scope is `none`. */
  noneUser: ForecastUser
  /** Admin of a second practice with a stakeholder edge into A (no PHI there). */
  partnerAdmin: ForecastUser
  investorAdmin: ForecastUser
  /** Visit slugs that satisfy the forecast opportunity rule, per bucket. */
  counted: { main: string[]; annex: string[]; unattributed: string[]; practiceB: string[] }
  practiceOrgIds: number[]
}

export async function seedForecastWorld(label: string, now: Date): Promise<ForecastWorld> {
  const sys = await seedOrg(AppDataSource, { name: `Fin forecast ${label} sys`, type: 0 })
  process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)

  const a = await seedPractice(`${label} A`)
  const b = await seedPractice(`${label} B`)
  const partner = await seedOrg(AppDataSource, {
    name: `Fin forecast ${label} partner ${generateSlug()}`,
    type: ORG_TYPE_BY_KEY.get('network')!.code,
  })
  const investor = await seedOrg(AppDataSource, {
    name: `Fin forecast ${label} investor ${generateSlug()}`,
    type: 7,
  })

  const stakeholder = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code
  await seedRelationship(AppDataSource, {
    sourceOrgId: investor.id,
    targetOrgId: a.org.id,
    context: stakeholder,
  })
  await seedRelationship(AppDataSource, {
    sourceOrgId: partner.id,
    targetOrgId: a.org.id,
    context: stakeholder,
  })

  const unit = new OperatingUnit()
  unit.orgId = a.org.id
  unit.name = 'Alpha unit'
  unit.code = null
  unit.deactivatedAt = null
  const savedUnit = await AppDataSource.getRepository(OperatingUnit).save(unit)

  const main = await seedLocation(a, 'Alpha Main', savedUnit.id)
  const annex = await seedLocation(a, 'Alpha Annex', null)
  const bMain = await seedLocation(b, 'Bravo Main', null)

  const aptA = await seedAppointmentTypes(a)
  const aptB = await seedAppointmentTypes(b)

  const future = (i: number): Date => new Date(now.getTime() + HOUR + i * MINUTE)
  const nextMonth = new Date(
    currentMonthWindow(now, FORECAST_ZONE).endExclusive.getTime() + 2 * HOUR,
  )

  const counted: ForecastWorld['counted'] = { main: [], annex: [], unattributed: [], practiceB: [] }

  const flaggedFitting = await seedVisit(a, {
    locationId: main.id,
    isOpportunity: true,
    appointmentTypeId: aptA.fitting.id,
    status: 'confirmed',
    scheduledAt: future(1),
  })
  await seedInvoice(a, flaggedFitting, {
    status: null,
    lineCents: [10_000, 5_000],
    deadLineCents: 99_999,
  })
  await seedInvoice(a, flaggedFitting, { status: 'draft', lineCents: [77_777] })
  await seedInvoice(a, flaggedFitting, { status: 'canceled', lineCents: [66_666] })
  await seedInvoice(a, flaggedFitting, { status: null, lineCents: [55_555], deactivated: true })
  counted.main.push(flaggedFitting.slug)

  const countedMain: Array<Omit<VisitInput, 'locationId' | 'scheduledAt'>> = [
    { isOpportunity: false, appointmentTypeId: aptA.testing.id, status: 'confirmed' },
    { isOpportunity: null, appointmentTypeId: aptA.testAndFit.id, status: 'unconfirmed' },
    { isOpportunity: true, appointmentTypeId: null, status: null },
    { isOpportunity: false, appointmentTypeId: aptA.testing.id, status: 'draft' },
    { isOpportunity: true, appointmentTypeId: aptA.fitting.id, status: 'no_show' },
  ]
  for (const [i, input] of countedMain.entries()) {
    const visit = await seedVisit(a, { ...input, locationId: main.id, scheduledAt: future(10 + i) })
    counted.main.push(visit.slug)
  }

  const excludedMain: VisitInput[] = [
    {
      isOpportunity: false,
      appointmentTypeId: aptA.fitting.id,
      status: 'confirmed',
      scheduledAt: future(20),
    },
    {
      isOpportunity: null,
      appointmentTypeId: aptA.other.id,
      status: 'confirmed',
      scheduledAt: future(21),
    },
    { isOpportunity: false, appointmentTypeId: null, status: 'confirmed', scheduledAt: future(22) },
    {
      isOpportunity: true,
      appointmentTypeId: aptA.testing.id,
      status: 'canceled',
      scheduledAt: future(23),
    },
    {
      isOpportunity: true,
      appointmentTypeId: aptA.testing.id,
      status: 'rescheduled',
      scheduledAt: future(24),
    },
    {
      isOpportunity: true,
      appointmentTypeId: aptA.testing.id,
      status: 'confirmed',
      scheduledAt: new Date(now.getTime() - 30 * MINUTE),
    },
    {
      isOpportunity: true,
      appointmentTypeId: aptA.testing.id,
      status: 'confirmed',
      scheduledAt: nextMonth,
    },
    {
      isOpportunity: true,
      appointmentTypeId: aptA.testing.id,
      status: 'confirmed',
      scheduledAt: future(25),
      deactivated: true,
    },
  ]
  for (const input of excludedMain) {
    const visit = await seedVisit(a, { ...input, locationId: main.id })
    await seedInvoice(a, visit, { status: null, lineCents: [88_888] })
  }

  const annexVisit = await seedVisit(a, {
    locationId: annex.id,
    isOpportunity: null,
    appointmentTypeId: aptA.testing.id,
    status: 'confirmed',
    scheduledAt: future(30),
  })
  await seedInvoice(a, annexVisit, { status: null, lineCents: [2_000] })
  counted.annex.push(annexVisit.slug)

  const unlocated = await seedVisit(a, {
    locationId: null,
    isOpportunity: null,
    appointmentTypeId: aptA.testing.id,
    status: 'confirmed',
    scheduledAt: future(31),
  })
  await seedInvoice(a, unlocated, { status: null, lineCents: [300] })
  counted.unattributed.push(unlocated.slug)

  for (const i of [40, 41]) {
    const visit = await seedVisit(b, {
      locationId: bMain.id,
      isOpportunity: true,
      appointmentTypeId: aptB.testing.id,
      status: 'confirmed',
      scheduledAt: future(i),
    })
    await seedInvoice(b, visit, { status: null, lineCents: [20_000] })
    counted.practiceB.push(visit.slug)
  }
  const bUnlocated = await seedVisit(b, {
    locationId: null,
    isOpportunity: true,
    appointmentTypeId: aptB.testing.id,
    status: 'confirmed',
    scheduledAt: future(42),
  })
  await seedInvoice(b, bUnlocated, { status: null, lineCents: [700] })
  counted.practiceB.push(bUnlocated.slug)

  const domainA = await seedDomain(a.org.id, 'alpha')
  const admin = await seedLoginUser(a.org.id, domainA, 'admin', true)
  const unitUser = await seedLoginUser(a.org.id, domainA, 'unit', false)
  const noneUser = await seedLoginUser(a.org.id, domainA, 'none', false)

  const units = NONCLINICAL_SCOPE_BY_KEY.get('units')
  if (units == null) throw new Error('nonclinical scope "units" is missing from the catalog')
  await AppDataSource.getRepository(UserOrgMembership).update(
    { userId: unitUser.user.id, orgId: a.org.id },
    { nonclinicalScope: units.code },
  )
  const grant = new UserOperatingUnitGrant()
  grant.userId = unitUser.user.id
  grant.orgId = a.org.id
  grant.operatingUnitId = savedUnit.id
  await AppDataSource.getRepository(UserOperatingUnitGrant).save(grant)

  const partnerAdmin = await seedLoginUser(
    partner.id,
    await seedDomain(partner.id, 'partner'),
    'admin',
    true,
  )
  const investorAdmin = await seedLoginUser(
    investor.id,
    await seedDomain(investor.id, 'investor'),
    'admin',
    true,
  )
  const backfillRunner = AppDataSource.createQueryRunner()
  try {
    await backfillFinancialPersonAssignments(backfillRunner)
  } finally {
    await backfillRunner.release()
  }

  return {
    practiceA: a.org,
    practiceB: b.org,
    partnerPractice: partner,
    investor,
    main,
    annex,
    unit: savedUnit,
    admin,
    unitUser,
    noneUser,
    partnerAdmin,
    investorAdmin,
    counted,
    practiceOrgIds: [a.org.id, b.org.id, partner.id],
  }
}

/** CDR rows only; identity rows stay, as in the other auth integration suites. */
export async function cleanupForecastWorld(orgIds: number[]): Promise<void> {
  if (!AppDataSource.isInitialized || orgIds.length === 0) return
  for (const table of [
    'cdr_line_item',
    'cdr_invoice',
    'cdr_visit',
    'cdr_patient',
    'cdr_appointment_type',
    'cdr_source_capture',
    'cdr_ingestion_run',
  ]) {
    await AppDataSource.query(`DELETE FROM ${table} WHERE org_id IN (?)`, [orgIds])
  }
}

async function seedPractice(name: string): Promise<Practice> {
  const org = await seedOrg(AppDataSource, {
    name: `Fin forecast ${name} ${generateSlug()}`,
    type: 2,
    isHipaaCe: true,
  })

  const run = new CdrIngestionRun()
  run.orgId = org.id
  run.importMechanism = 2
  run.sourceRef = 'financial-forecast-test'
  run.startedAt = new Date()
  run.status = 'succeeded'
  const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)

  const cap = new CdrSourceCapture()
  cap.orgId = org.id
  cap.firstRunId = savedRun.id
  cap.lastRunId = savedRun.id
  cap.ehrSystem = 1
  cap.ehrRecordKind = 'visit'
  cap.ehrRecordId = generateSlug()
  cap.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
  cap.hashVersion = 1
  cap.rawPayload = {}
  cap.firstSeenAt = new Date()
  cap.lastSeenAt = new Date()
  const savedCap = await AppDataSource.getRepository(CdrSourceCapture).save(cap)

  return { org, captureId: savedCap.id }
}

async function seedLocation(
  fx: Practice,
  name: string,
  operatingUnitId: number | null,
): Promise<Location> {
  const location = new Location()
  location.orgId = fx.org.id
  location.name = name
  location.type = 'clinic'
  location.timeZone = FORECAST_ZONE
  location.internalCode = generateSlug()
  location.operatingUnitId = operatingUnitId
  location.deactivatedAt = null
  return AppDataSource.getRepository(Location).save(location)
}

async function seedAppointmentTypes(fx: Practice): Promise<{
  testing: CdrAppointmentType
  testAndFit: CdrAppointmentType
  fitting: CdrAppointmentType
  other: CdrAppointmentType
}> {
  const one = async (key: string): Promise<CdrAppointmentType> => {
    const apt = new CdrAppointmentType()
    apt.orgId = fx.org.id
    apt.sourceCaptureId = fx.captureId
    apt.name = `Fixture ${key}`
    apt.quiverAppointmentTypeKey = key
    apt.payerChannel = null
    apt.deactivatedAt = null
    return AppDataSource.getRepository(CdrAppointmentType).save(apt)
  }
  return {
    testing: await one('testing'),
    testAndFit: await one('test_and_fit'),
    fitting: await one('fitting'),
    other: await one('other'),
  }
}

type VisitInput = {
  locationId: number | null
  isOpportunity: boolean | null
  appointmentTypeId: number | null
  status: string | null
  scheduledAt: Date
  deactivated?: boolean
}

async function seedVisit(fx: Practice, input: VisitInput): Promise<CdrVisit> {
  const patient = new CdrPatient()
  patient.orgId = fx.org.id
  patient.sourceCaptureId = fx.captureId
  patient.givenName = 'Fixture'
  patient.familyName = 'Forecast'
  patient.ehrSystem = null
  patient.ehrId = null
  patient.deactivatedAt = null
  const savedPatient = await AppDataSource.getRepository(CdrPatient).save(patient)

  const visit = new CdrVisit()
  visit.orgId = fx.org.id
  visit.patientId = savedPatient.id
  visit.locationId = input.locationId
  visit.appointmentTypeId = input.appointmentTypeId
  visit.sourceCaptureId = fx.captureId
  visit.scheduledAt = input.scheduledAt
  visit.scheduledEndAt = new Date(input.scheduledAt.getTime() + 30 * MINUTE)
  visit.status = input.status
  visit.isOpportunity = input.isOpportunity
  visit.deactivatedAt = input.deactivated === true ? new Date() : null
  return AppDataSource.getRepository(CdrVisit).save(visit)
}

async function seedInvoice(
  fx: Practice,
  visit: CdrVisit,
  input: {
    status: string | null
    lineCents: number[]
    deadLineCents?: number
    deactivated?: boolean
  },
): Promise<void> {
  const invoice = new CdrInvoice()
  invoice.orgId = fx.org.id
  invoice.patientId = visit.patientId
  invoice.locationId = visit.locationId
  invoice.visitId = visit.id
  invoice.sourceCaptureId = fx.captureId
  invoice.status = input.status
  invoice.issuedAt = null
  invoice.deactivatedAt = input.deactivated === true ? new Date() : null
  const saved = await AppDataSource.getRepository(CdrInvoice).save(invoice)

  const lines = input.lineCents.map((cents) => ({ cents, dead: false }))
  if (input.deadLineCents != null) lines.push({ cents: input.deadLineCents, dead: true })
  for (const { cents, dead } of lines) {
    const line = new CdrLineItem()
    line.orgId = fx.org.id
    line.invoiceId = saved.id
    line.sourceCaptureId = fx.captureId
    line.typeCode = 'SERV'
    line.totalAmountCents = String(cents)
    line.deactivatedAt = dead ? new Date() : null
    await AppDataSource.getRepository(CdrLineItem).save(line)
  }
}

async function seedDomain(orgId: number, tag: string): Promise<string> {
  const domain = `${generateSlug()}.fin-${tag}.test`
  await seedAuthDomain(AppDataSource, {
    orgId,
    domain,
    providerType: 'cognito_native',
    syncStatus: 'active',
  })
  return domain
}

async function seedLoginUser(
  orgId: number,
  domain: string,
  localPart: string,
  isAdmin: boolean,
): Promise<ForecastUser> {
  const email = `${localPart}@${domain}`
  const user = await seedUser(AppDataSource, { orgId, email, isAdmin })
  return { user, email }
}
