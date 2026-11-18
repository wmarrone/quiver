import type { DataSource, EntityManager } from 'typeorm'
import { calendarDateInZone, resolveCivilTimeZone } from '../../services/time/civilDate'
import {
  CDR_IMPORT_MECHANISM_BY_KEY,
  EHR_SYSTEM_BY_KEY,
  OPERATIONAL_STATUS_BY_KEY,
  ORG_TYPE_BY_KEY,
  PRODUCT_TYPE_BY_KEY,
  QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS,
  RELATIONSHIP_CONTEXT_BY_KEY,
  USER_PROVISIONING_STATUS_BY_KEY,
  NONCLINICAL_SCOPE_BY_KEY,
  AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY,
  BUSINESS_EQUIPMENT_TYPE_BY_KEY,
  EQUIPMENT_CATEGORY_BY_KEY,
  EQUIPMENT_CONDITION_BY_KEY,
  LICENSE_TYPE_BY_KEY,
  LICENSE_STATUS_BY_KEY,
  CONTRACT_TYPE_BY_KEY,
  CONTRACT_STATUS_BY_KEY,
  BILLING_FREQUENCY_BY_KEY,
  OPS_SCOPE_BY_KEY,
} from '@quiver/types'
import { AuthDomain } from '../../entities/AuthDomain'
import { AuthDomainOrgMembership } from '../../entities/AuthDomainOrgMembership'
import { CdrAppointmentType } from '../../entities/CdrAppointmentType'
import { CdrEhrUser } from '../../entities/CdrEhrUser'
import { CdrFeeMapping } from '../../entities/CdrFeeMapping'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { CdrAdjustment } from '../../entities/CdrAdjustment'
import { CdrAdjustmentTypeMapping } from '../../entities/CdrAdjustmentTypeMapping'
import { CdrLineItem } from '../../entities/CdrLineItem'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrPatientMeasure } from '../../entities/CdrPatientMeasure'
import { CdrPayment } from '../../entities/CdrPayment'
import { CdrSourceCapture } from '../../entities/CdrSourceCapture'
import { CdrVisit } from '../../entities/CdrVisit'
import { Contact } from '../../entities/Contact'
import { Equipment } from '../../entities/Equipment'
import { EquipmentLocation } from '../../entities/EquipmentLocation'
import { Location } from '../../entities/Location'
import { OpsLicense } from '../../entities/OpsLicense'
import { OpsLicensePractice } from '../../entities/OpsLicensePractice'
import { Org } from '../../entities/Org'
import { OrgOperationalProfile } from '../../entities/OrgOperationalProfile'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { RptProviderLocationAssignment } from '../../entities/RptProviderLocationAssignment'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { Vendor } from '../../entities/Vendor'
import { VendorContract } from '../../entities/VendorContract'
import { VendorContractPractice } from '../../entities/VendorContractPractice'
import type { PracticeArchetype, SampleDataConfig } from './config'
import { US_METROS, type Metro } from './metros'
import {
  addUtcDays,
  addUtcMonths,
  createSeededRng,
  dollarsToCents,
  isoDateUtc,
  nextSampleSlug,
  type SeededRng,
} from './rng'

/** NANP-safe E.164 for IWMS sample phones (platform stores E.164). */
function sampleUsE164(rng: SeededRng): string {
  const area = String(rng.int(200, 999))
  const exchange = String(rng.int(200, 999))
  const subscriber = String(rng.int(0, 9999)).padStart(4, '0')
  return `+1${area}${exchange}${subscriber}`
}

const SUNO = EHR_SYSTEM_BY_KEY.get('suno')!.code
const HAID = PRODUCT_TYPE_BY_KEY.get('hearing_aid')!.code
const FEE = PRODUCT_TYPE_BY_KEY.get('fee')!.code
const ACTIVE_PROVISIONING = USER_PROVISIONING_STATUS_BY_KEY.get('active')!.code
const OPS_ACTIVE = OPERATIONAL_STATUS_BY_KEY.get('active')!.code
const BATCH_FILE = CDR_IMPORT_MECHANISM_BY_KEY.get('batch_file')!.code

const FEE_FIT_DESC = 'TPA Fitting Fee'
const FEE_ADDL_DESC = 'TPA Additional Services'

const HEARING_TEST_DURATION_SEC = 60 * 60
const FOLLOW_UP_DURATION_SEC = 45 * 60
const OTHER_DURATION_SEC = 30 * 60

export type SeedSummary = {
  portfolioOrgs: Array<{ id: number; slug: string; name: string; type: string }>
  practices: Array<{
    id: number
    slug: string
    name: string
    archetype: string
    locations: number
    providers: number
    patients: number
    users: string[]
  }>
}

type PracticeBundle = {
  org: Org
  slug: string
  metro: Metro
  locations: Location[]
  providers: CdrEhrUser[]
  patients: CdrPatient[]
  sourceCaptureId: string
  users: User[]
  archetype: PracticeArchetype
}

function pickArchetype(
  rng: SeededRng,
  archetypes: PracticeArchetype[],
  keys?: string[],
): PracticeArchetype {
  const pool = keys?.length ? archetypes.filter((a) => keys.includes(a.key)) : archetypes
  if (pool.length === 0) {
    throw new Error('No archetypes available for portfolio draw')
  }
  const total = pool.reduce((s, a) => s + a.weight, 0)
  let roll = rng.float(0, total)
  for (const a of pool) {
    roll -= a.weight
    if (roll <= 0) return a
  }
  return pool[pool.length - 1]!
}

function practiceDisplayName(rng: SeededRng, orgPrefix: string): string {
  const base = rng.faker.company
    .name()
    .replace(/[,.\-']/g, '')
    .replace(/\s+(Inc|LLC|Ltd|Group|Company|Co)\.?$/i, '')
    .trim()
  const suffixes = ['Hearing', 'Audiology', 'Hearing Care', 'Hearing Center']
  return `${orgPrefix} ${base} ${rng.pick(suffixes)}`.slice(0, 255)
}

async function saveChunked<T extends object>(
  em: EntityManager,
  entity: new () => T,
  rows: T[],
  chunkSize = 500,
): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize)
    const saved = await em.getRepository(entity).save(chunk)
    out.push(...saved)
  }
  return out
}

async function createAuthAndUsers(
  em: EntityManager,
  rng: SeededRng,
  opts: {
    org: Org
    orgSlug: string
    authDomainSuffix: string
    usersPerOrg: number
    isPractice: boolean
    seq: number
  },
): Promise<User[]> {
  const domain = `${opts.orgSlug}.${opts.authDomainSuffix}`.toLowerCase()
  const ad = em.getRepository(AuthDomain).create({
    slug: nextSampleSlug(rng, 'ad', opts.seq),
    orgId: opts.org.id,
    domain,
    providerType: 'cognito_native',
    cognitoIdpName: null,
    providerConfig: {},
    verificationToken: null,
    verifiedAt: new Date(),
    syncStatus: 'active',
    allowJitProvisioning: false,
    emailOtpLoginEnabled: false,
    deactivatedAt: null,
  })
  const savedAd = await em.getRepository(AuthDomain).save(ad)
  await em.getRepository(AuthDomainOrgMembership).save(
    em.getRepository(AuthDomainOrgMembership).create({
      authDomainId: savedAd.id,
      orgId: opts.org.id,
      isOwner: true,
      jitEnabled: false,
      isPrimaryForJit: false,
    }),
  )

  const users: User[] = []
  for (let i = 0; i < opts.usersPerOrg; i++) {
    const first = rng.faker.person.firstName()
    const last = rng.faker.person.lastName()
    const isAdmin = i === 0 || !opts.isPractice
    const isProvider = opts.isPractice && i === 1
    const emailLocal = `${first}.${last}.${opts.seq}.${i}`.toLowerCase().replace(/[^a-z0-9.]/g, '')
    const u = em.getRepository(User).create({
      slug: nextSampleSlug(rng, 'u', opts.seq * 10 + i),
      email: `${emailLocal}@${domain}`,
      firstName: first,
      lastName: last,
      orgId: opts.org.id,
      isAdmin,
      isProvider,
      cognitoSub: null,
      provisioningStatus: ACTIVE_PROVISIONING,
      deactivatedAt: null,
      lastLoginAt: null,
    })
    const saved = await em.getRepository(User).save(u)
    await em.getRepository(UserOrgMembership).save(
      em.getRepository(UserOrgMembership).create({
        userId: saved.id,
        orgId: opts.org.id,
        isAdmin,
        isProvider,
        nonclinicalScope: isAdmin ? NONCLINICAL_SCOPE_BY_KEY.get('practice')!.code : 0,
        cdrEhrUserId: null,
        deactivatedAt: null,
      }),
    )
    users.push(saved)
  }
  return users
}

async function seedPractice(
  em: EntityManager,
  rng: SeededRng,
  config: SampleDataConfig,
  archetype: PracticeArchetype,
  metro: Metro,
  seq: number,
  asOf: Date,
): Promise<PracticeBundle> {
  const locCount = rng.sampleInt(archetype.capacity.locations)
  const density = rng.sample(archetype.capacity.providersPerLocation)
  const providerCount = Math.max(1, Math.round(locCount * density))
  const monthsHistory = archetype.monthsHistory
  const closeRate = rng.sample(archetype.closeRate)
  const util = rng.sample(archetype.capacity.targetUtilization)
  const testsPerProv = rng.sample(archetype.hearingTestsPerProviderMonth)
  const panelPerProv = rng.sampleInt(archetype.patientsPerProviderPanel)
  const tpaShare = archetype.payerMix.tpaShare
  const binauralShare = archetype.pricing.binauralShare

  const orgSlug = nextSampleSlug(rng, 'smpl', seq)
  const orgName = practiceDisplayName(rng, config.orgPrefix)
  const org = await em.getRepository(Org).save(
    em.getRepository(Org).create({
      slug: orgSlug,
      name: orgName,
      type: ORG_TYPE_BY_KEY.get('aud_practice')!.code,
      isHipaaCe: true,
      // Realism on CDR rows via ehrSystem; leave OrgEhrConnection absent (no harvest).
      ehrSystem: null,
      ehrPracticeId: null,
      isPracticeGroup: false,
      deactivatedAt: null,
    }),
  )

  const historyStart = addUtcMonths(asOf, -monthsHistory)
  const openedOn = isoDateUtc(addUtcMonths(historyStart, rng.int(0, 6)))

  // Provenance
  const run = await em.getRepository(CdrIngestionRun).save(
    em.getRepository(CdrIngestionRun).create({
      slug: nextSampleSlug(rng, 'run', seq),
      orgId: org.id,
      ehrSystem: SUNO,
      importMechanism: BATCH_FILE,
      sourceRef: `sample-data:${orgSlug}`,
      actorUserId: null,
      startedAt: asOf,
      finishedAt: asOf,
      status: 'succeeded',
      recordsSeen: 0,
      recordsWritten: 0,
      recordsSkipped: 0,
      errorsSummary: null,
      archivedAt: null,
      archiveUri: null,
    }),
  )
  const capture = await em.getRepository(CdrSourceCapture).save(
    em.getRepository(CdrSourceCapture).create({
      slug: nextSampleSlug(rng, 'cap', seq),
      orgId: org.id,
      firstRunId: run.id,
      lastRunId: run.id,
      ehrSystem: SUNO,
      ehrRecordKind: 'seed',
      ehrRecordId: `seed-${orgSlug}`,
      payloadHash: rng.faker.string.hexadecimal({ length: 64, prefix: '' }).toLowerCase(),
      hashVersion: 1,
      rawPayload: { source: 'sample-data', orgSlug },
      firstSeenAt: asOf,
      lastSeenAt: asOf,
      seenCount: 1,
      archivedAt: null,
      archiveUri: null,
    }),
  )

  // Contacts + org profile
  const ownerContact = await em.getRepository(Contact).save(
    em.getRepository(Contact).create({
      slug: nextSampleSlug(rng, 'ct', seq * 100),
      orgId: org.id,
      prefix: null,
      firstName: rng.faker.person.firstName(),
      lastName: rng.faker.person.lastName(),
      suffix: null,
      email: `owner@${orgSlug}.${config.authDomainSuffix}`,
      phone: sampleUsE164(rng),
      phoneExt: null,
      title: 'Owner',
      notes: null,
      deactivatedAt: null,
    }),
  )
  await em.getRepository(OrgOperationalProfile).save(
    em.getRepository(OrgOperationalProfile).create({
      slug: nextSampleSlug(rng, 'op', seq),
      orgId: org.id,
      legalNames: [`${orgName} LLC`],
      dbaNames: [orgName.replace(config.orgPrefix, '').trim()],
      taxId: rng.faker.string.numeric(9),
      entityStructure: null,
      yearFounded: rng.int(1995, 2018),
      hqAddressLine1: rng.faker.location.streetAddress(),
      hqAddressLine2: null,
      hqCity: metro.city,
      hqState: metro.state,
      hqPostalCode: rng.pick(metro.postalCodes),
      hqCountry: 'US',
      acquisitionDate: null,
      notes: `Sample practice archetype=${archetype.key}`,
      ownerContactId: ownerContact.id,
      primaryContactId: ownerContact.id,
      deactivatedAt: null,
    }),
  )

  const users = await createAuthAndUsers(em, rng, {
    org,
    orgSlug,
    authDomainSuffix: config.authDomainSuffix,
    usersPerOrg: config.usersPerPractice,
    isPractice: true,
    seq,
  })

  // Locations
  const locations: Location[] = []
  for (let i = 0; i < locCount; i++) {
    const locMetro = i === 0 ? metro : rng.pick(US_METROS.filter((m) => m.region === metro.region))
    const loc = await em.getRepository(Location).save(
      em.getRepository(Location).create({
        slug: nextSampleSlug(rng, 'loc', seq * 20 + i),
        orgId: org.id,
        name:
          i === 0
            ? `${metro.city} Main`
            : `${locMetro.city} ${rng.pick(['North', 'South', 'East', 'West', 'Plaza'])}`,
        type: 'physical',
        addressLine1: rng.faker.location.streetAddress(),
        addressLine2: null,
        city: locMetro.city,
        state: locMetro.state,
        postalCode: rng.pick(locMetro.postalCodes),
        country: 'US',
        phone: sampleUsE164(rng),
        phoneExt: null,
        phoneType: null,
        email: null,
        clinicType: null,
        fax: null,
        website: null,
        taxId: null,
        squareFootage: rng.int(1200, 4500),
        treatmentRoomCount: rng.int(2, 6),
        internalCode: `L${i + 1}`,
        timeZone: locMetro.timeZone,
        tenure: null,
        hasMortgage: null,
        occupiedSince: openedOn,
        operatingSchedule: null,
        operationalStatus: OPS_ACTIVE,
        acquiredDate: null,
        deactivatedAt: null,
        openedOn,
      }),
    )
    locations.push(loc)
  }

  // Providers + assignments (home + up to 2 satellites = 1..3 locations)
  const MAX_LOCATIONS_PER_PROVIDER = 3
  const providers: CdrEhrUser[] = []
  const assignments: RptProviderLocationAssignment[] = []
  const effectiveStart = isoDateUtc(addUtcMonths(historyStart, -6))
  for (let i = 0; i < providerCount; i++) {
    const given = rng.faker.person.firstName()
    const family = rng.faker.person.lastName()
    const prov = await em.getRepository(CdrEhrUser).save(
      em.getRepository(CdrEhrUser).create({
        slug: nextSampleSlug(rng, 'pr', seq * 30 + i),
        orgId: org.id,
        sourceCaptureId: capture.id,
        ehrSystem: SUNO,
        ehrId: `smpl-${orgSlug}-prov-${i}`,
        givenName: given,
        familyName: family,
        fullName: `AuD ${given} ${family}`,
        email: `${given}.${family}.${i}@${orgSlug}.${config.authDomainSuffix}`.toLowerCase(),
        phone: null,
        title: 'AuD',
        credentials: 'AuD',
        roleCode: 'provider',
        isProvider: true,
        isProviderOverridden: true,
        ehrUpdatedAt: null,
        ehrCreatedAt: null,
        deactivatedAt: null,
      }),
    )
    providers.push(prov)

    const homeLoc = locations[i % locations.length]!
    const primaryHours = rng.sample(archetype.capacity.primaryWeeklyHours)
    let assignmentOrdinal = 0
    assignments.push(
      em.getRepository(RptProviderLocationAssignment).create({
        slug: nextSampleSlug(
          rng,
          'as',
          seq * 40 + i * MAX_LOCATIONS_PER_PROVIDER + assignmentOrdinal,
        ),
        orgId: org.id,
        locationId: homeLoc.id,
        cdrEhrUserId: prov.id,
        weeklyHours: primaryHours.toFixed(2),
        effectiveStart,
        effectiveEnd: null,
        deactivatedAt: null,
      }),
    )
    assignmentOrdinal++

    const assignedLocIds = new Set<number>([homeLoc.id])
    const maxLocs = Math.min(MAX_LOCATIONS_PER_PROVIDER, locations.length)
    while (assignedLocIds.size < maxLocs && rng.chance(archetype.capacity.multiLocationShare)) {
      const candidates = locations.filter((l) => !assignedLocIds.has(l.id))
      if (candidates.length === 0) break
      const sat = rng.pick(candidates)
      assignedLocIds.add(sat.id)
      assignments.push(
        em.getRepository(RptProviderLocationAssignment).create({
          slug: nextSampleSlug(
            rng,
            'as',
            seq * 40 + i * MAX_LOCATIONS_PER_PROVIDER + assignmentOrdinal,
          ),
          orgId: org.id,
          locationId: sat.id,
          cdrEhrUserId: prov.id,
          weeklyHours: rng.sample(archetype.capacity.satelliteWeeklyHours).toFixed(2),
          effectiveStart,
          effectiveEnd: null,
          deactivatedAt: null,
        }),
      )
      assignmentOrdinal++
    }
  }
  // Ensure every location has >=1 assignment
  for (const loc of locations) {
    const has = assignments.some((a) => a.locationId === loc.id)
    if (!has && providers.length > 0) {
      assignments.push(
        em.getRepository(RptProviderLocationAssignment).create({
          slug: nextSampleSlug(rng, 'as', seq * 40 + 900 + loc.id),
          orgId: org.id,
          locationId: loc.id,
          cdrEhrUserId: providers[0]!.id,
          weeklyHours: rng.sample(archetype.capacity.satelliteWeeklyHours).toFixed(2),
          effectiveStart,
          effectiveEnd: null,
          deactivatedAt: null,
        }),
      )
    }
  }
  await saveChunked(em, RptProviderLocationAssignment, assignments)

  // Appointment types
  const aptPrivate = await em.getRepository(CdrAppointmentType).save(
    em.getRepository(CdrAppointmentType).create({
      slug: nextSampleSlug(rng, 'apt', seq * 10),
      orgId: org.id,
      sourceCaptureId: capture.id,
      ehrSystem: SUNO,
      ehrId: `smpl-${orgSlug}-apt-ht-priv`,
      name: 'Comprehensive Hearing Test',
      color: '#4A90D9',
      defaultDurationSeconds: HEARING_TEST_DURATION_SEC,
      isWebSchedule: true,
      quiverAppointmentTypeKey: QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS[0],
      payerChannel: 'private',
      ehrGeneralType: null,
      ehrPatientVisibility: null,
      ehrUpdatedAt: null,
      ehrCreatedAt: null,
      deactivatedAt: null,
    }),
  )
  const aptTpa = await em.getRepository(CdrAppointmentType).save(
    em.getRepository(CdrAppointmentType).create({
      slug: nextSampleSlug(rng, 'apt', seq * 10 + 1),
      orgId: org.id,
      sourceCaptureId: capture.id,
      ehrSystem: SUNO,
      ehrId: `smpl-${orgSlug}-apt-ht-tpa`,
      name: 'Managed Care Hearing Test',
      color: '#7B68EE',
      defaultDurationSeconds: HEARING_TEST_DURATION_SEC,
      isWebSchedule: true,
      quiverAppointmentTypeKey: QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS[0],
      payerChannel: 'tpa',
      ehrGeneralType: null,
      ehrPatientVisibility: null,
      ehrUpdatedAt: null,
      ehrCreatedAt: null,
      deactivatedAt: null,
    }),
  )
  const aptFollowUp = await em.getRepository(CdrAppointmentType).save(
    em.getRepository(CdrAppointmentType).create({
      slug: nextSampleSlug(rng, 'apt', seq * 10 + 2),
      orgId: org.id,
      sourceCaptureId: capture.id,
      ehrSystem: SUNO,
      ehrId: `smpl-${orgSlug}-apt-fu`,
      name: 'Follow-up / Fitting',
      color: '#2ECC71',
      defaultDurationSeconds: FOLLOW_UP_DURATION_SEC,
      isWebSchedule: false,
      quiverAppointmentTypeKey: 'test_and_fit',
      payerChannel: 'private',
      ehrGeneralType: null,
      ehrPatientVisibility: null,
      ehrUpdatedAt: null,
      ehrCreatedAt: null,
      deactivatedAt: null,
    }),
  )
  const aptOther = await em.getRepository(CdrAppointmentType).save(
    em.getRepository(CdrAppointmentType).create({
      slug: nextSampleSlug(rng, 'apt', seq * 10 + 3),
      orgId: org.id,
      sourceCaptureId: capture.id,
      ehrSystem: SUNO,
      ehrId: `smpl-${orgSlug}-apt-other`,
      name: 'Office Visit',
      color: '#95A5A6',
      defaultDurationSeconds: OTHER_DURATION_SEC,
      isWebSchedule: false,
      quiverAppointmentTypeKey: null,
      payerChannel: null,
      ehrGeneralType: null,
      ehrPatientVisibility: null,
      ehrUpdatedAt: null,
      ehrCreatedAt: null,
      deactivatedAt: null,
    }),
  )

  // Fee mappings
  await em.getRepository(CdrFeeMapping).save([
    em.getRepository(CdrFeeMapping).create({
      slug: nextSampleSlug(rng, 'fm', seq * 2),
      orgId: org.id,
      description: FEE_FIT_DESC,
      feeRole: 'tpa_fitting_fee',
    }),
    em.getRepository(CdrFeeMapping).create({
      slug: nextSampleSlug(rng, 'fm', seq * 2 + 1),
      orgId: org.id,
      description: FEE_ADDL_DESC,
      feeRole: 'tpa_addl',
    }),
  ])

  // Available hours/month ≈ sum(weeklyHours) * (30.4/7)
  const weeklyHoursTotal = assignments.reduce((s, a) => s + (parseFloat(a.weeklyHours) || 0), 0)
  const availableHoursPerMonth = (weeklyHoursTotal * 30.4) / 7
  const targetUsedHours = availableHoursPerMonth * util
  // Mix of visit durations: tests 60m, follow-ups 45m, other 30m — aim ~45m average
  const avgVisitMinutes = 45
  let visitsPerMonth = Math.max(1, Math.round((targetUsedHours * 60) / avgVisitMinutes))
  const hearingTestsPerMonth = Math.max(1, Math.round(providerCount * testsPerProv))
  if (hearingTestsPerMonth > visitsPerMonth) {
    visitsPerMonth = hearingTestsPerMonth
  }
  const salesPerMonth = Math.max(0, Math.round(hearingTestsPerMonth * closeRate))

  // Patients: need enough unique never-tested patients for T12 close-rate denominator.
  const patientCount = Math.max(
    panelPerProv * providerCount,
    Math.ceil(hearingTestsPerMonth * 16),
    80,
  )
  const patientDrafts: CdrPatient[] = []
  for (let i = 0; i < patientCount; i++) {
    const given = rng.faker.person.firstName()
    const family = rng.faker.person.lastName()
    patientDrafts.push(
      em.getRepository(CdrPatient).create({
        slug: nextSampleSlug(rng, 'pt', seq * 10000 + i),
        orgId: org.id,
        sourceCaptureId: capture.id,
        ehrSystem: SUNO,
        ehrId: `smpl-${orgSlug}-pt-${i}`,
        noahPatientGuid: null,
        givenName: given,
        familyName: family,
        middleName: null,
        preferredName: null,
        displayFullName: `${given} ${family}`,
        title: null,
        dateOfBirth: isoDateUtc(
          new Date(Date.UTC(rng.int(1935, 1975), rng.int(0, 11), rng.int(1, 28))),
        ),
        sex: rng.pick(['male', 'female']),
        gender: null,
        maritalStatus: null,
        email: null,
        phone: null,
        phoneType: null,
        secondaryPhone: null,
        secondaryPhoneType: null,
        addressLine1: null,
        addressLine2: null,
        city: metro.city,
        state: metro.state,
        country: 'US',
        postalCode: rng.pick(metro.postalCodes),
        preferredClinicEhrId: null,
        preferredProviderEhrId: null,
        preferredCommunicationMethod: null,
        doNotEmail: false,
        doNotMessage: false,
        photoUrl: null,
        referralSourceEhrId: null,
        referralSourceName: null,
        subReferralSourceEhrId: null,
        subReferralSourceName: null,
        primaryCarePhysicianName: null,
        referringPhysicianName: null,
        crmSegment: null,
        unreadInboundMessageCount: null,
        ehrUpdatedAt: null,
        ehrCreatedAt: null,
        deactivatedAt: null,
      }),
    )
  }
  const patients = await saveChunked(em, CdrPatient, patientDrafts)

  // Patient home location is the attribution source of truth: every visit/invoice
  // for a patient lands at that single location. Providers may cover 1–3 sites.
  const patientHomeLoc = new Map<number, number>()
  for (let i = 0; i < patients.length; i++) {
    patientHomeLoc.set(patients[i]!.id, locations[i % locations.length]!.id)
  }

  const providersByLocation = new Map<number, CdrEhrUser[]>()
  for (const a of assignments) {
    const prov = providers.find((p) => p.id === a.cdrEhrUserId)
    if (prov == null) continue
    const list = providersByLocation.get(a.locationId) ?? []
    if (!list.some((p) => p.id === prov.id)) {
      list.push(prov)
      providersByLocation.set(a.locationId, list)
    }
  }
  const pickProviderAt = (locId: number): CdrEhrUser => {
    const atLoc = providersByLocation.get(locId)
    if (atLoc != null && atLoc.length > 0) {
      return rng.pick(atLoc)
    }
    return rng.pick(providers)
  }

  const visitDrafts: CdrVisit[] = []
  const measureDrafts: CdrPatientMeasure[] = []
  const invoiceDrafts: Array<{
    invoice: CdrInvoice
    lines: CdrLineItem[]
    payment: CdrPayment | null
    ehrId: string
  }> = []

  let visitSeq = 0
  let invSeq = 0
  let measureSeq = 0

  // Split pools so early-history tests don't burn the T12 "new patient" pool.
  const windowReserveCount = Math.min(
    patients.length,
    Math.max(Math.ceil(hearingTestsPerMonth * 14), Math.floor(patients.length / 2)),
  )
  const windowPatients = patients.slice(0, windowReserveCount)
  const earlyPatients =
    patients.length > windowReserveCount ? patients.slice(windowReserveCount) : patients

  // Patients who receive an early HAID sale (>4y before a later test) for repurchase cohort.
  const repurchasePoolSize = Math.round(
    earlyPatients.length * Math.min(0.35, archetype.repurchaseShare + 0.1),
  )
  const repurchasePatients = earlyPatients.slice(0, Math.max(1, repurchasePoolSize))
  const patientsWithHearingTest = new Set<number>()
  let nextFreshPatientIdx = 0

  const takeFreshWindowPatient = (): CdrPatient => {
    while (nextFreshPatientIdx < windowPatients.length) {
      const p = windowPatients[nextFreshPatientIdx++]!
      if (!patientsWithHearingTest.has(p.id)) {
        return p
      }
    }
    return windowPatients[rng.int(0, windowPatients.length - 1)]!
  }

  for (let m = 0; m < monthsHistory; m++) {
    const monthStart = addUtcMonths(historyStart, m)
    const monthEnd = addUtcMonths(monthStart, 1)
    const inRecentWindow = m >= monthsHistory - 18

    // Early history HAID for repurchase cohort (first ~12 months of history)
    if (m < 12 && repurchasePatients.length > 0) {
      for (let r = 0; r < Math.ceil(repurchasePatients.length / 12); r++) {
        const patient = repurchasePatients[(m * 10 + r) % repurchasePatients.length]
        if (patient == null) continue
        const locId = patientHomeLoc.get(patient.id) ?? locations[0]!.id
        const prov = pickProviderAt(locId)
        const issued = addUtcDays(monthStart, rng.int(1, 25))
        const price = rng.sample(archetype.pricing.privateTransactionPrice)
        const ehrId = `smpl-${orgSlug}-inv-hist-${invSeq++}`
        const inv = em.getRepository(CdrInvoice).create({
          slug: nextSampleSlug(rng, 'inv', seq * 200000 + invSeq),
          orgId: org.id,
          patientId: patient.id,
          locationId: locId,
          staffEhrUserId: prov.id,
          clinicName: null,
          staffName: prov.fullName,
          sourceCaptureId: capture.id,
          ehrSystem: SUNO,
          ehrId,
          issuedAt: issued,
          totalAmountCents: dollarsToCents(price),
          currency: 'USD',
          status: 'paid',
          paymentSource: 'private',
          paymentSourceName: 'Private Pay',
          managedCarePlan: null,
          insurancePolicy: null,
          deactivatedAt: null,
          ehrCreatedAt: issued,
          ehrUpdatedAt: issued,
        })
        invoiceDrafts.push({
          invoice: inv,
          lines: [
            em.getRepository(CdrLineItem).create({
              slug: nextSampleSlug(rng, 'li', seq * 300000 + invSeq),
              orgId: org.id,
              invoiceId: '0',
              sourceCaptureId: capture.id,
              ehrSystem: SUNO,
              ehrId: `${ehrId}-haid`,
              description: 'Hearing Aid',
              typeCode: HAID,
              subtypeCode: null,
              cptCode: null,
              quantity: '2.000',
              unitAmountCents: dollarsToCents(price / 2),
              totalAmountCents: dollarsToCents(price),
              taxable: false,
              taxRate: null,
              taxableAmountCents: null,
              lineTaxCents: null,
              costCents: null,
              lineAmountPaidCents: dollarsToCents(price),
              lineAmountAdjustedCents: null,
              lineAmountReturnedCents: null,
              deactivatedAt: null,
              ehrCreatedAt: issued,
              ehrUpdatedAt: issued,
            }),
          ],
          payment: null,
          ehrId,
        })
      }
    }

    // Monthly visits (denser in recent 18mo for active DB; sparse earlier)
    const monthVisits = inRecentWindow
      ? visitsPerMonth
      : Math.max(hearingTestsPerMonth, Math.round(visitsPerMonth * 0.35))
    const monthTests = inRecentWindow
      ? hearingTestsPerMonth
      : Math.round(hearingTestsPerMonth * 0.5)
    const monthSales = inRecentWindow ? salesPerMonth : Math.round(salesPerMonth * 0.4)

    const monthPatientOffset = (m * 17) % earlyPatients.length
    let testsMade = 0
    let salesMade = 0

    for (let v = 0; v < monthVisits; v++) {
      const isTest = testsMade < monthTests
      const patient = isTest
        ? inRecentWindow
          ? takeFreshWindowPatient()
          : earlyPatients[(monthPatientOffset + v) % earlyPatients.length]!
        : earlyPatients[(monthPatientOffset + v) % earlyPatients.length]!
      const locId = patientHomeLoc.get(patient.id) ?? locations[0]!.id
      const prov = pickProviderAt(locId)
      const day = rng.int(1, 27)
      const hour = rng.int(8, 16)
      const scheduledAt = new Date(
        Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth(), day, hour, 0, 0, 0),
      )
      if (scheduledAt >= monthEnd || scheduledAt >= asOf) continue

      const isTpaSaleChannel = isTest && rng.chance(tpaShare)
      let apt = aptOther
      let durationSec = OTHER_DURATION_SEC
      if (isTest) {
        apt = isTpaSaleChannel ? aptTpa : aptPrivate
        durationSec = HEARING_TEST_DURATION_SEC
        testsMade++
        if (inRecentWindow) {
          patientsWithHearingTest.add(patient.id)
        }
      } else if (rng.chance(0.35)) {
        apt = aptFollowUp
        durationSec = FOLLOW_UP_DURATION_SEC
      }

      const scheduledEnd = new Date(scheduledAt.getTime() + durationSec * 1000)
      const ehrVisitId = `smpl-${orgSlug}-vis-${visitSeq++}`
      const visit = em.getRepository(CdrVisit).create({
        slug: nextSampleSlug(rng, 'vis', seq * 400000 + visitSeq),
        orgId: org.id,
        patientId: patient.id,
        locationId: locId,
        providerEhrUserId: prov.id,
        appointmentTypeId: apt.id,
        sourceCaptureId: capture.id,
        ehrSystem: SUNO,
        ehrId: ehrVisitId,
        ehrProviderId: prov.ehrId,
        ehrAppointmentTypeId: apt.ehrId,
        scheduledAt,
        scheduledEndAt: scheduledEnd,
        startedAt: scheduledAt,
        visitAnchorDate: calendarDateInZone(
          scheduledAt,
          resolveCivilTimeZone(locations.find((loc) => loc.id === locId)?.timeZone),
        ),
        endedAt: scheduledEnd,
        status: 'completed',
        ehrStatusCode: null,
        ehrOutcomeCode: null,
        notes: null,
        ehrUpdatedAt: scheduledAt,
        ehrCreatedAt: scheduledAt,
        deactivatedAt: null,
      })
      visitDrafts.push(visit)

      if (isTest) {
        measureDrafts.push(
          em.getRepository(CdrPatientMeasure).create({
            slug: nextSampleSlug(rng, 'ms', seq * 500000 + measureSeq++),
            orgId: org.id,
            patientId: patient.id,
            visitId: null, // filled after visit save
            deviceId: null,
            sourceCaptureId: capture.id,
            ehrSystem: SUNO,
            ehrId: `smpl-${orgSlug}-audg-${measureSeq}`,
            classCode: 'DIAG',
            typeCode: 'AUDG',
            data: { source: 'sample-data', stub: true },
            dataSchemaVersion: 1,
            observedAt: scheduledAt,
            deactivatedAt: null,
            ehrCreatedAt: scheduledAt,
            ehrUpdatedAt: scheduledAt,
          }),
        )

        // Sale within 90 days of test
        if (salesMade < monthSales) {
          const isTpa = isTpaSaleChannel
          const saleDay = addUtcDays(scheduledAt, rng.int(0, 60))
          if (saleDay < asOf) {
            salesMade++
            const units = rng.chance(binauralShare) ? 2 : 1
            let totalDollars: number
            let managedCarePlan: string | null = null
            const lines: CdrLineItem[] = []
            const ehrId = `smpl-${orgSlug}-inv-${invSeq++}`

            if (isTpa) {
              const fit = rng.sample(archetype.tpa.fitFee)
              const addl = rng.sample(archetype.tpa.additional)
              totalDollars = fit + addl
              managedCarePlan = rng.pick(archetype.tpa.planNames)
              lines.push(
                em.getRepository(CdrLineItem).create({
                  slug: nextSampleSlug(rng, 'li', seq * 300000 + invSeq * 3),
                  orgId: org.id,
                  invoiceId: '0',
                  sourceCaptureId: capture.id,
                  ehrSystem: SUNO,
                  ehrId: `${ehrId}-haid`,
                  description: 'Hearing Aid (TPA)',
                  typeCode: HAID,
                  subtypeCode: null,
                  cptCode: null,
                  quantity: units.toFixed(3),
                  unitAmountCents: '0',
                  totalAmountCents: '0',
                  taxable: false,
                  taxRate: null,
                  taxableAmountCents: null,
                  lineTaxCents: null,
                  costCents: null,
                  lineAmountPaidCents: '0',
                  lineAmountAdjustedCents: null,
                  lineAmountReturnedCents: null,
                  deactivatedAt: null,
                  ehrCreatedAt: saleDay,
                  ehrUpdatedAt: saleDay,
                }),
                em.getRepository(CdrLineItem).create({
                  slug: nextSampleSlug(rng, 'li', seq * 300000 + invSeq * 3 + 1),
                  orgId: org.id,
                  invoiceId: '0',
                  sourceCaptureId: capture.id,
                  ehrSystem: SUNO,
                  ehrId: `${ehrId}-fit`,
                  description: FEE_FIT_DESC,
                  typeCode: FEE,
                  subtypeCode: null,
                  cptCode: null,
                  quantity: '1.000',
                  unitAmountCents: dollarsToCents(fit),
                  totalAmountCents: dollarsToCents(fit),
                  taxable: false,
                  taxRate: null,
                  taxableAmountCents: null,
                  lineTaxCents: null,
                  costCents: null,
                  lineAmountPaidCents: dollarsToCents(fit),
                  lineAmountAdjustedCents: null,
                  lineAmountReturnedCents: null,
                  deactivatedAt: null,
                  ehrCreatedAt: saleDay,
                  ehrUpdatedAt: saleDay,
                }),
                em.getRepository(CdrLineItem).create({
                  slug: nextSampleSlug(rng, 'li', seq * 300000 + invSeq * 3 + 2),
                  orgId: org.id,
                  invoiceId: '0',
                  sourceCaptureId: capture.id,
                  ehrSystem: SUNO,
                  ehrId: `${ehrId}-addl`,
                  description: FEE_ADDL_DESC,
                  typeCode: FEE,
                  subtypeCode: null,
                  cptCode: null,
                  quantity: '1.000',
                  unitAmountCents: dollarsToCents(addl),
                  totalAmountCents: dollarsToCents(addl),
                  taxable: false,
                  taxRate: null,
                  taxableAmountCents: null,
                  lineTaxCents: null,
                  costCents: null,
                  lineAmountPaidCents: dollarsToCents(addl),
                  lineAmountAdjustedCents: null,
                  lineAmountReturnedCents: null,
                  deactivatedAt: null,
                  ehrCreatedAt: saleDay,
                  ehrUpdatedAt: saleDay,
                }),
              )
            } else {
              totalDollars = rng.sample(archetype.pricing.privateTransactionPrice)
              const unitAmt = totalDollars / units
              lines.push(
                em.getRepository(CdrLineItem).create({
                  slug: nextSampleSlug(rng, 'li', seq * 300000 + invSeq * 3),
                  orgId: org.id,
                  invoiceId: '0',
                  sourceCaptureId: capture.id,
                  ehrSystem: SUNO,
                  ehrId: `${ehrId}-haid`,
                  description: 'Hearing Aid',
                  typeCode: HAID,
                  subtypeCode: null,
                  cptCode: null,
                  quantity: units.toFixed(3),
                  unitAmountCents: dollarsToCents(unitAmt),
                  totalAmountCents: dollarsToCents(totalDollars),
                  taxable: false,
                  taxRate: null,
                  taxableAmountCents: null,
                  lineTaxCents: null,
                  costCents: null,
                  lineAmountPaidCents: dollarsToCents(totalDollars),
                  lineAmountAdjustedCents: null,
                  lineAmountReturnedCents: null,
                  deactivatedAt: null,
                  ehrCreatedAt: saleDay,
                  ehrUpdatedAt: saleDay,
                }),
              )
            }

            const inv = em.getRepository(CdrInvoice).create({
              slug: nextSampleSlug(rng, 'inv', seq * 200000 + invSeq),
              orgId: org.id,
              patientId: patient.id,
              locationId: locId,
              staffEhrUserId: prov.id,
              clinicName: null,
              staffName: prov.fullName,
              sourceCaptureId: capture.id,
              ehrSystem: SUNO,
              ehrId,
              issuedAt: saleDay,
              totalAmountCents: dollarsToCents(totalDollars),
              currency: 'USD',
              status: 'paid',
              paymentSource: isTpa ? 'managed_care' : 'private',
              paymentSourceName: isTpa ? managedCarePlan : 'Private Pay',
              managedCarePlan,
              insurancePolicy: null,
              deactivatedAt: null,
              ehrCreatedAt: saleDay,
              ehrUpdatedAt: saleDay,
            })

            const payment =
              isTpa && managedCarePlan != null
                ? em.getRepository(CdrPayment).create({
                    slug: nextSampleSlug(rng, 'pay', seq * 200000 + invSeq),
                    orgId: org.id,
                    patientId: patient.id,
                    invoiceId: null,
                    lineItemId: null,
                    locationId: locId,
                    staffEhrUserId: prov.id,
                    clinicName: null,
                    staffName: prov.fullName,
                    sourceCaptureId: capture.id,
                    ehrSystem: SUNO,
                    ehrId: `${ehrId}-pay`,
                    paidAt: saleDay,
                    amountCents: dollarsToCents(totalDollars),
                    transactionType: 'sale',
                    paymentMethod: 'insurance',
                    payerType: 'managed_care',
                    insurer: managedCarePlan,
                    managedCarePlan,
                    chargeId: null,
                    saleTaxableTotalCents: null,
                    saleNonTaxableTotalCents: dollarsToCents(totalDollars),
                    saleTotalTaxCents: null,
                    saleTotalCents: dollarsToCents(totalDollars),
                    saleReturnsTotalCents: null,
                    saleUnpaidTotalTaxRemainingCents: null,
                    deactivatedAt: null,
                    ehrCreatedAt: saleDay,
                    ehrUpdatedAt: saleDay,
                  })
                : null

            invoiceDrafts.push({ invoice: inv, lines, payment, ehrId })
          }
        }
      }
    }
  }

  console.log(
    `    [${orgSlug}] visits=${visitDrafts.length} invoices=${invoiceDrafts.length} patients=${patients.length} ` +
      `locs=${locations.length} providers=${providers.length} util~${(util * 100).toFixed(0)}%`,
  )

  const savedVisits = await saveChunked(em, CdrVisit, visitDrafts)
  // Attach measures to hearing-test visits (those with hearing-test apt)
  const testAptIds = new Set([aptPrivate.id, aptTpa.id])
  const testVisits = savedVisits.filter(
    (v) => v.appointmentTypeId != null && testAptIds.has(v.appointmentTypeId),
  )
  for (let i = 0; i < measureDrafts.length && i < testVisits.length; i++) {
    measureDrafts[i]!.visitId = testVisits[i]!.id
  }
  await saveChunked(em, CdrPatientMeasure, measureDrafts.slice(0, testVisits.length))

  // Save invoices then wire line items + payments
  let seededAdjustments = false
  for (const batch of chunk(invoiceDrafts, 200)) {
    const invs = await em.getRepository(CdrInvoice).save(batch.map((b) => b.invoice))
    const lines: CdrLineItem[] = []
    const pays: CdrPayment[] = []
    for (let i = 0; i < batch.length; i++) {
      const inv = invs[i]!
      const draft = batch[i]!
      for (const line of draft.lines) {
        line.invoiceId = inv.id
        lines.push(line)
      }
      if (draft.payment != null) {
        draft.payment.invoiceId = inv.id
        pays.push(draft.payment)
      }
    }
    await saveChunked(em, CdrLineItem, lines)
    if (!seededAdjustments && invs[0] != null) {
      seededAdjustments = true
      const host = invs[0]
      const sampleAt = new Date('2026-04-15T15:00:00.000Z')
      await em.getRepository(CdrAdjustment).save([
        em.getRepository(CdrAdjustment).create({
          orgId: org.id,
          patientId: host.patientId,
          invoiceId: host.id,
          sourceCaptureId: capture.id,
          adjustmentType: 'SAMPLE_ADJ_TYPE_A',
          amountCents: '-400',
          description: 'Synthetic sample concession',
          adjustedAt: sampleAt,
          ehrId: `${org.slug}-sample-adj-a`,
        }),
        em.getRepository(CdrAdjustment).create({
          orgId: org.id,
          patientId: host.patientId,
          invoiceId: host.id,
          sourceCaptureId: capture.id,
          adjustmentType: 'SAMPLE_ADJ_TYPE_B',
          amountCents: '-200',
          description: 'Synthetic sample write-off',
          adjustedAt: sampleAt,
          ehrId: `${org.slug}-sample-adj-b`,
        }),
        em.getRepository(CdrAdjustment).create({
          orgId: org.id,
          patientId: host.patientId,
          invoiceId: host.id,
          sourceCaptureId: capture.id,
          adjustmentType: 'SAMPLE_ADJ_TYPE_C',
          amountCents: '-100',
          description: 'Synthetic sample unmapped adjustment',
          adjustedAt: sampleAt,
          ehrId: `${org.slug}-sample-adj-c`,
        }),
        em.getRepository(CdrAdjustment).create({
          orgId: org.id,
          patientId: host.patientId,
          invoiceId: host.id,
          sourceCaptureId: capture.id,
          adjustmentType: null,
          amountCents: '-50',
          description: 'Synthetic sample with no type',
          adjustedAt: sampleAt,
          ehrId: `${org.slug}-sample-adj-none`,
        }),
        em.getRepository(CdrAdjustment).create({
          orgId: org.id,
          patientId: host.patientId,
          invoiceId: host.id,
          sourceCaptureId: capture.id,
          adjustmentType: 'SAMPLE_ADJ_TYPE_A',
          amountCents: '-25',
          description: 'Synthetic deactivated adjustment',
          adjustedAt: sampleAt,
          deactivatedAt: sampleAt,
          ehrId: `${org.slug}-sample-adj-off`,
        }),
      ])
      await em.getRepository(CdrAdjustmentTypeMapping).save([
        em.getRepository(CdrAdjustmentTypeMapping).create({
          orgId: org.id,
          adjustmentType: 'SAMPLE_ADJ_TYPE_A',
          role: 'price_concession',
        }),
        em.getRepository(CdrAdjustmentTypeMapping).create({
          orgId: org.id,
          adjustmentType: 'SAMPLE_ADJ_TYPE_B',
          role: 'write_off',
        }),
      ])
    }
    if (pays.length > 0) {
      await saveChunked(em, CdrPayment, pays)
    }
  }

  // Optional IWMS operational layer
  if (
    config.operational.contacts ||
    config.operational.vendorsAndContracts ||
    config.operational.opsLicenses ||
    config.operational.equipment
  ) {
    await seedOperational(em, rng, config, org, locations, metro, seq, users)
  }

  return {
    org,
    slug: orgSlug,
    metro,
    locations,
    providers,
    patients,
    sourceCaptureId: capture.id,
    users,
    archetype,
  }
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

async function seedOperational(
  em: EntityManager,
  rng: SeededRng,
  config: SampleDataConfig,
  org: Org,
  locations: Location[],
  metro: Metro,
  seq: number,
  users: User[],
): Promise<void> {
  const contacts: Contact[] = []
  if (config.operational.contacts) {
    for (let i = 0; i < 3; i++) {
      contacts.push(
        await em.getRepository(Contact).save(
          em.getRepository(Contact).create({
            slug: nextSampleSlug(rng, 'ct', seq * 200 + i + 1),
            orgId: org.id,
            prefix: null,
            firstName: rng.faker.person.firstName(),
            lastName: rng.faker.person.lastName(),
            suffix: null,
            email: rng.faker.internet.email().toLowerCase(),
            phone: sampleUsE164(rng),
            phoneExt: null,
            title: rng.pick(['Office Manager', 'Billing', 'Clinical Coordinator']),
            notes: null,
            deactivatedAt: null,
          }),
        ),
      )
    }
  }

  if (config.operational.vendorsAndContracts) {
    const n = rng.sampleInt(config.operational.vendorsPerPractice)
    for (let i = 0; i < n; i++) {
      const vendor = await em.getRepository(Vendor).save(
        em.getRepository(Vendor).create({
          slug: nextSampleSlug(rng, 'vn', seq * 50 + i),
          orgId: org.id,
          name: rng.faker.company.name(),
          website: rng.faker.internet.url(),
          phone: sampleUsE164(rng),
          phoneExt: null,
          addressLine1: rng.faker.location.streetAddress(),
          addressLine2: null,
          city: metro.city,
          state: metro.state,
          postalCode: rng.pick(metro.postalCodes),
          country: 'US',
          notes: null,
          defaultContactId: contacts[0]?.id ?? null,
          deactivatedAt: null,
        }),
      )
      const scopeLoc = rng.chance(0.4)
      const loc = scopeLoc ? rng.pick(locations) : null
      await em.getRepository(VendorContract).save(
        em.getRepository(VendorContract).create({
          slug: nextSampleSlug(rng, 'vc', seq * 50 + i),
          orgId: org.id,
          scope: OPS_SCOPE_BY_KEY.get(scopeLoc ? 'location' : 'practice')!.code,
          locationId: loc?.id ?? null,
          vendorId: vendor.id,
          contractType: rng.pick([
            CONTRACT_TYPE_BY_KEY.get('rent')!.code,
            CONTRACT_TYPE_BY_KEY.get('equipment_maintenance')!.code,
            CONTRACT_TYPE_BY_KEY.get('telecom')!.code,
            CONTRACT_TYPE_BY_KEY.get('cleaning')!.code,
          ]),
          insuranceType: null,
          description: 'Sample vendor contract',
          amountCents: dollarsToCents(rng.int(200, 5000)),
          billingFrequency: BILLING_FREQUENCY_BY_KEY.get('monthly')!.code,
          startDate: isoDateUtc(addUtcMonths(new Date(), -18)),
          endDate: isoDateUtc(addUtcMonths(new Date(), 18)),
          renewalDate: isoDateUtc(addUtcMonths(new Date(), 12)),
          autoRenew: true,
          cancellationNoticeDays: 30,
          accountNumber: rng.faker.string.alphanumeric(10),
          contactId: contacts[0]?.id ?? null,
          portalUrl: null,
          status: CONTRACT_STATUS_BY_KEY.get('active')!.code,
          notes: null,
          deactivatedAt: null,
        }),
      )
    }
  }

  if (config.operational.opsLicenses) {
    const n = rng.sampleInt(config.operational.licensesPerPractice)
    for (let i = 0; i < n; i++) {
      const scopeLoc = rng.chance(0.5)
      const loc = scopeLoc ? rng.pick(locations) : null
      await em.getRepository(OpsLicense).save(
        em.getRepository(OpsLicense).create({
          slug: nextSampleSlug(rng, 'ol', seq * 50 + i),
          orgId: org.id,
          scope: OPS_SCOPE_BY_KEY.get(scopeLoc ? 'location' : 'practice')!.code,
          locationId: loc?.id ?? null,
          licenseType: rng.pick([
            LICENSE_TYPE_BY_KEY.get('business_operating')!.code,
            LICENSE_TYPE_BY_KEY.get('dispensing_business')!.code,
            LICENSE_TYPE_BY_KEY.get('facility')!.code,
            LICENSE_TYPE_BY_KEY.get('sales_tax')!.code,
          ]),
          issuingAuthority: `${metro.state} Board`,
          licenseNumber: rng.faker.string.alphanumeric(12).toUpperCase(),
          issuedDate: isoDateUtc(addUtcMonths(new Date(), -24)),
          expirationDate: isoDateUtc(addUtcMonths(new Date(), 12)),
          renewalDate: isoDateUtc(addUtcMonths(new Date(), 10)),
          status: LICENSE_STATUS_BY_KEY.get('active')!.code,
          contactId: contacts[0]?.id ?? null,
          portalUrl: null,
          notes: null,
          deactivatedAt: null,
        }),
      )
    }
  }

  if (config.operational.equipment) {
    for (const loc of locations) {
      const n = rng.sampleInt(config.operational.equipmentPerLocation)
      for (let i = 0; i < n; i++) {
        const isAudio = rng.chance(0.6)
        const eq = await em.getRepository(Equipment).save(
          em.getRepository(Equipment).create({
            slug: nextSampleSlug(rng, 'eq', seq * 100 + loc.id * 10 + i),
            orgId: org.id,
            category: EQUIPMENT_CATEGORY_BY_KEY.get(isAudio ? 'audiology' : 'business')!.code,
            equipmentType: isAudio
              ? rng.pick([
                  AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY.get('audiometer')!.code,
                  AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY.get('sound_booth')!.code,
                  AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY.get('tympanometer')!.code,
                ])
              : rng.pick([
                  BUSINESS_EQUIPMENT_TYPE_BY_KEY.get('pc')!.code,
                  BUSINESS_EQUIPMENT_TYPE_BY_KEY.get('printer')!.code,
                ]),
            make: rng.faker.company.name().slice(0, 80),
            model: rng.faker.commerce.productName().slice(0, 80),
            serialNumber: rng.faker.string.alphanumeric(10).toUpperCase(),
            purchaseCostCents: dollarsToCents(rng.int(500, 25000)),
            currentValueCents: dollarsToCents(rng.int(200, 15000)),
            purchaseDate: isoDateUtc(addUtcMonths(new Date(), -rng.int(6, 60))),
            warrantyExpiration: isoDateUtc(addUtcMonths(new Date(), rng.int(1, 24))),
            condition: EQUIPMENT_CONDITION_BY_KEY.get('good')!.code,
            isSpare: false,
            notes: null,
            calibrationDate: isAudio ? isoDateUtc(addUtcMonths(new Date(), -6)) : null,
            calibrationDueDate: isAudio ? isoDateUtc(addUtcMonths(new Date(), 6)) : null,
            assignedToUserId: users[0]?.id ?? null,
            deactivatedAt: null,
          }),
        )
        await em.getRepository(EquipmentLocation).save(
          em.getRepository(EquipmentLocation).create({
            equipmentId: eq.id,
            locationId: loc.id,
          }),
        )
      }
    }
  }
}

export async function generateSampleData(
  ds: DataSource,
  config: SampleDataConfig,
): Promise<SeedSummary> {
  const rng = createSeededRng(config.seed)
  const asOf = new Date()
  const summary: SeedSummary = { portfolioOrgs: [], practices: [] }

  let practiceSeq = 1
  let plannedPractices =
    config.standalonePractices + config.portfolios.reduce((s, p) => s + p.practices, 0)
  if (plannedPractices > config.maxPractices) {
    console.warn(
      `[sample-data] Cap: planned ${plannedPractices} practices > maxPractices=${config.maxPractices}; truncating.`,
    )
    plannedPractices = config.maxPractices
  }

  // Network / investor portfolios
  for (const portfolio of config.portfolios) {
    if (summary.practices.length >= config.maxPractices) break

    const region = rng.pick(['midwest', 'south', 'northeast', 'west'] as const)
    const regionMetros = US_METROS.filter((m) => m.region === region)

    const portSlug = nextSampleSlug(rng, portfolio.type === 'network' ? 'net' : 'inv', practiceSeq)
    const portType =
      portfolio.type === 'network'
        ? ORG_TYPE_BY_KEY.get('network')!.code
        : ORG_TYPE_BY_KEY.get('investor')!.code

    const { portOrg, portUsers } = await ds.transaction(async (em) => {
      const portOrg = await em.getRepository(Org).save(
        em.getRepository(Org).create({
          slug: portSlug,
          name: `${config.orgPrefix} ${portfolio.name}`,
          type: portType,
          isHipaaCe: false,
          ehrSystem: null,
          ehrPracticeId: null,
          isPracticeGroup: false,
          deactivatedAt: null,
        }),
      )
      const portUsers = await createAuthAndUsers(em, rng, {
        org: portOrg,
        orgSlug: portSlug,
        authDomainSuffix: config.authDomainSuffix,
        usersPerOrg: 1,
        isPractice: false,
        seq: practiceSeq * 1000,
      })
      return { portOrg, portUsers }
    })

    summary.portfolioOrgs.push({
      id: portOrg.id,
      slug: portSlug,
      name: portOrg.name,
      type: portfolio.type,
    })
    console.log(
      `[sample-data] Portfolio ${portOrg.name} (${portfolio.type}) admin=${portUsers[0]?.email}`,
    )

    const relContext =
      portfolio.type === 'network'
        ? RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
        : RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code

    const memberPracticeIds: number[] = []
    const count = Math.min(portfolio.practices, config.maxPractices - summary.practices.length)
    for (let i = 0; i < count; i++) {
      const arch = pickArchetype(rng, config.archetypes, portfolio.archetypeKeys)
      const metro = rng.pick(regionMetros.length > 0 ? regionMetros : [...US_METROS])
      console.log(
        `[sample-data] Seeding practice ${practiceSeq} archetype=${arch.key} metro=${metro.city}, ${metro.state}`,
      )
      const bundle = await ds.transaction(async (em) => {
        const b = await seedPractice(em, rng, config, arch, metro, practiceSeq, asOf)
        await em.getRepository(OrgRelationship).save(
          em.getRepository(OrgRelationship).create({
            slug: nextSampleSlug(rng, 'rel', practiceSeq),
            sourceOrgId: portOrg.id,
            targetOrgId: b.org.id,
            context: relContext,
            isHipaaBa: false,
            deactivatedAt: null,
            metadata: null,
          }),
        )
        return b
      })
      practiceSeq++
      memberPracticeIds.push(bundle.org.id)
      summary.practices.push({
        id: bundle.org.id,
        slug: bundle.slug,
        name: bundle.org.name,
        archetype: arch.key,
        locations: bundle.locations.length,
        providers: bundle.providers.length,
        patients: bundle.patients.length,
        users: bundle.users.map((u) => u.email ?? ''),
      })
    }

    // Network-scoped IWMS rows
    if (
      portfolio.type === 'network' &&
      config.operational.networkScopedRows &&
      memberPracticeIds.length > 0
    ) {
      await ds.transaction(async (em) => {
        const vendor = await em.getRepository(Vendor).save(
          em.getRepository(Vendor).create({
            slug: nextSampleSlug(rng, 'vn', practiceSeq * 10),
            orgId: portOrg.id,
            name: `${portfolio.name} Preferred Supplier`,
            website: null,
            phone: null,
            addressLine1: null,
            addressLine2: null,
            city: null,
            state: null,
            postalCode: null,
            country: 'US',
            notes: 'Network-scoped sample vendor',
            defaultContactId: null,
            deactivatedAt: null,
          }),
        )
        const vc = await em.getRepository(VendorContract).save(
          em.getRepository(VendorContract).create({
            slug: nextSampleSlug(rng, 'vc', practiceSeq * 10),
            orgId: portOrg.id,
            scope: OPS_SCOPE_BY_KEY.get('network')!.code,
            locationId: null,
            vendorId: vendor.id,
            contractType: CONTRACT_TYPE_BY_KEY.get('equipment_maintenance')!.code,
            insuranceType: null,
            description: 'Network-wide equipment maintenance',
            amountCents: dollarsToCents(12_000),
            billingFrequency: BILLING_FREQUENCY_BY_KEY.get('annual')!.code,
            startDate: isoDateUtc(addUtcMonths(asOf, -12)),
            endDate: isoDateUtc(addUtcMonths(asOf, 12)),
            renewalDate: isoDateUtc(addUtcMonths(asOf, 11)),
            autoRenew: true,
            cancellationNoticeDays: 60,
            accountNumber: null,
            contactId: null,
            portalUrl: null,
            status: CONTRACT_STATUS_BY_KEY.get('active')!.code,
            notes: null,
            deactivatedAt: null,
          }),
        )
        // Vendor credit — exercises signed operational cents in KPI strips.
        await em.getRepository(VendorContract).save(
          em.getRepository(VendorContract).create({
            slug: nextSampleSlug(rng, 'vc', practiceSeq * 10 + 1),
            orgId: portOrg.id,
            scope: OPS_SCOPE_BY_KEY.get('network')!.code,
            locationId: null,
            vendorId: vendor.id,
            contractType: CONTRACT_TYPE_BY_KEY.get('other')!.code,
            insuranceType: null,
            description: 'Network vendor credit / rebate',
            amountCents: dollarsToCents(-500),
            billingFrequency: BILLING_FREQUENCY_BY_KEY.get('annual')!.code,
            startDate: isoDateUtc(addUtcMonths(asOf, -6)),
            endDate: isoDateUtc(addUtcMonths(asOf, 6)),
            renewalDate: null,
            autoRenew: false,
            cancellationNoticeDays: null,
            accountNumber: null,
            contactId: null,
            portalUrl: null,
            status: CONTRACT_STATUS_BY_KEY.get('active')!.code,
            notes: null,
            deactivatedAt: null,
          }),
        )
        const ol = await em.getRepository(OpsLicense).save(
          em.getRepository(OpsLicense).create({
            slug: nextSampleSlug(rng, 'ol', practiceSeq * 10),
            orgId: portOrg.id,
            scope: OPS_SCOPE_BY_KEY.get('network')!.code,
            locationId: null,
            licenseType: LICENSE_TYPE_BY_KEY.get('business_operating')!.code,
            issuingAuthority: 'Multi-state',
            licenseNumber: rng.faker.string.alphanumeric(12).toUpperCase(),
            issuedDate: isoDateUtc(addUtcMonths(asOf, -24)),
            expirationDate: isoDateUtc(addUtcMonths(asOf, 12)),
            renewalDate: isoDateUtc(addUtcMonths(asOf, 10)),
            status: LICENSE_STATUS_BY_KEY.get('active')!.code,
            contactId: null,
            portalUrl: null,
            notes: 'Network-scoped sample license',
            deactivatedAt: null,
          }),
        )
        for (const practiceOrgId of memberPracticeIds) {
          await em.getRepository(VendorContractPractice).save(
            em.getRepository(VendorContractPractice).create({
              vendorContractId: vc.id,
              practiceOrgId,
            }),
          )
          await em.getRepository(OpsLicensePractice).save(
            em.getRepository(OpsLicensePractice).create({
              opsLicenseId: ol.id,
              practiceOrgId,
            }),
          )
        }
      })
    }
  }

  // Standalone practices
  for (let i = 0; i < config.standalonePractices; i++) {
    if (summary.practices.length >= config.maxPractices) break
    await ds.transaction(async (em) => {
      const arch = pickArchetype(rng, config.archetypes)
      const metro = rng.pick([...US_METROS])
      console.log(
        `[sample-data] Seeding standalone practice ${practiceSeq} archetype=${arch.key} metro=${metro.city}`,
      )
      const bundle = await seedPractice(em, rng, config, arch, metro, practiceSeq, asOf)
      practiceSeq++
      summary.practices.push({
        id: bundle.org.id,
        slug: bundle.slug,
        name: bundle.org.name,
        archetype: arch.key,
        locations: bundle.locations.length,
        providers: bundle.providers.length,
        patients: bundle.patients.length,
        users: bundle.users.map((u) => u.email ?? ''),
      })
    })
  }

  return summary
}
