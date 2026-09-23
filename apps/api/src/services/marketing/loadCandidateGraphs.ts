import { In, IsNull } from 'typeorm'
import type { DataSource } from 'typeorm'
import { CdrLineItem } from '../../entities/CdrLineItem'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrPatientDevice } from '../../entities/CdrPatientDevice'
import { CdrVisit } from '../../entities/CdrVisit'
import { MarketingSupportListMembership } from '../../entities/MarketingSupportListMembership'
import type {
  CandidateDevice,
  CandidateGraph,
  CandidatePatient,
  CandidateVisit,
} from './candidateGraph.js'

/** Page size for org scans. Pages are discarded after matching. */
export const MARKETING_CANDIDATE_PAGE_SIZE = 500

/**
 * Hard stop so a preview or run cannot quietly evaluate a prefix of the org.
 * Above this, the call fails and a run writes no hits.
 */
export const MARKETING_CANDIDATE_SCAN_CEILING = 50_000

export class MarketingScanCeilingError extends Error {
  readonly code = 'scan_ceiling'
  constructor(
    readonly patientCount: number,
    readonly ceiling: number,
  ) {
    super('Marketing support list scan exceeded the patient ceiling')
    this.name = 'MarketingScanCeilingError'
  }
}

export type LoadCandidateGraphsResult = {
  graphs: CandidateGraph[]
}

function displayName(p: CdrPatient): string {
  if (p.displayFullName != null && p.displayFullName.trim().length > 0) return p.displayFullName
  return [p.givenName, p.familyName].filter(Boolean).join(' ').trim() || p.slug
}

function providerName(
  given: string | null | undefined,
  family: string | null | undefined,
): string | null {
  const n = [given, family].filter(Boolean).join(' ').trim()
  return n.length > 0 ? n : null
}

async function liveMemberPatientIds(
  dataSource: DataSource,
  orgId: number,
  listId: number | null,
): Promise<Set<number>> {
  const ids = new Set<number>()
  if (listId == null) return ids
  const members = await dataSource.getRepository(MarketingSupportListMembership).find({
    where: { orgId, listId, deactivatedAt: IsNull() },
    select: { patientId: true },
  })
  for (const m of members) ids.add(m.patientId)
  return ids
}

async function graphsForPatients(
  dataSource: DataSource,
  orgId: number,
  patients: CdrPatient[],
  memberIds: Set<number>,
): Promise<CandidateGraph[]> {
  if (patients.length === 0) return []
  const patientIds = patients.map((p) => p.id)
  const visits = await dataSource.getRepository(CdrVisit).find({
    where: { orgId, patientId: In(patientIds), deactivatedAt: IsNull() },
    relations: { appointmentType: true, location: true, providerEhrUser: true },
  })
  const devices = await dataSource.getRepository(CdrPatientDevice).find({
    where: { orgId, patientId: In(patientIds) },
  })
  const lineIds = [
    ...new Set(
      devices.map((d) => d.lineItemId).filter((id): id is string => id != null && id.length > 0),
    ),
  ]
  const lines =
    lineIds.length === 0
      ? []
      : await dataSource.getRepository(CdrLineItem).find({
          where: { orgId, id: In(lineIds) },
        })
  const lineById = new Map(lines.map((l) => [String(l.id), l]))

  const visitsByPatient = new Map<number, CandidateVisit[]>()
  for (const v of visits) {
    const row: CandidateVisit = {
      id: String(v.id),
      slug: v.slug,
      status: v.status,
      scheduledAt: v.scheduledAt,
      endedAt: v.endedAt,
      visitAnchorAt: v.visitAnchorAt,
      quiverAppointmentTypeKey: v.appointmentType?.quiverAppointmentTypeKey ?? null,
      typeName: v.appointmentType?.name ?? null,
      locationName: v.location?.name ?? null,
      providerName: providerName(v.providerEhrUser?.givenName, v.providerEhrUser?.familyName),
      deactivatedAt: v.deactivatedAt,
    }
    const list = visitsByPatient.get(v.patientId) ?? []
    list.push(row)
    visitsByPatient.set(v.patientId, list)
  }

  const devicesByPatient = new Map<number, CandidateDevice[]>()
  for (const d of devices) {
    const line = d.lineItemId != null ? lineById.get(String(d.lineItemId)) : undefined
    const row: CandidateDevice = {
      id: d.id,
      slug: d.slug,
      typeCode: d.typeCode ?? '',
      observedAt: d.observedAt,
      isInUse: d.isInUse === true,
      deactivatedAt: d.deactivatedAt,
      discardedAt: d.discardedAt,
      lineReturnedAt: line?.returnedAt ?? null,
      lineDeliveredAt: line?.deliveredAt ?? null,
    }
    const list = devicesByPatient.get(d.patientId) ?? []
    list.push(row)
    devicesByPatient.set(d.patientId, list)
  }

  return patients.map((p) => {
    const candidate: CandidatePatient = {
      id: p.id,
      slug: p.slug,
      givenName: p.givenName,
      familyName: p.familyName,
      preferredName: p.preferredName,
      displayFullName: p.displayFullName ?? displayName(p),
      dateOfBirth: p.dateOfBirth,
      email: p.email,
      phone: p.phone,
      city: p.city,
      state: p.state,
      postalCode: p.postalCode,
      doNotEmail: p.doNotEmail === true,
      doNotMessage: p.doNotMessage === true,
      deactivatedAt: p.deactivatedAt,
    }
    return {
      patient: candidate,
      visits: visitsByPatient.get(p.id) ?? [],
      devices: devicesByPatient.get(p.id) ?? [],
      liveMembershipOnThisList: memberIds.has(p.id),
    }
  })
}

/**
 * Walk live patients in id order. Each page is handed to `visit` and not retained.
 * Throws before the first page when the org is over the ceiling.
 */
export async function forEachCandidatePage(
  dataSource: DataSource,
  orgId: number,
  listId: number | null,
  visit: (graphs: CandidateGraph[]) => Promise<void>,
): Promise<void> {
  const patients = dataSource.getRepository(CdrPatient)
  const total = await patients.count({ where: { orgId, deactivatedAt: IsNull() } })
  if (total > MARKETING_CANDIDATE_SCAN_CEILING) {
    throw new MarketingScanCeilingError(total, MARKETING_CANDIDATE_SCAN_CEILING)
  }
  const memberIds = await liveMemberPatientIds(dataSource, orgId, listId)
  for (let skip = 0; skip < total; skip += MARKETING_CANDIDATE_PAGE_SIZE) {
    const page = await patients.find({
      where: { orgId, deactivatedAt: IsNull() },
      order: { id: 'ASC' },
      skip,
      take: MARKETING_CANDIDATE_PAGE_SIZE,
    })
    const graphs = await graphsForPatients(dataSource, orgId, page, memberIds)
    await visit(graphs)
  }
}

export async function loadCandidateGraphs(
  dataSource: DataSource,
  orgId: number,
  listId: number | null,
): Promise<LoadCandidateGraphsResult> {
  const graphs: CandidateGraph[] = []
  await forEachCandidatePage(dataSource, orgId, listId, async (page) => {
    graphs.push(...page)
  })
  return { graphs }
}

/** Load graphs for a known patient id set (CSV / OTP snapshot). Does not scan the org. */
export async function loadCandidateGraphsForPatientIds(
  dataSource: DataSource,
  orgId: number,
  listId: number | null,
  patientIds: number[],
): Promise<CandidateGraph[]> {
  if (patientIds.length === 0) return []
  const memberIds = await liveMemberPatientIds(dataSource, orgId, listId)
  const graphs: CandidateGraph[] = []
  for (let i = 0; i < patientIds.length; i += MARKETING_CANDIDATE_PAGE_SIZE) {
    const slice = patientIds.slice(i, i + MARKETING_CANDIDATE_PAGE_SIZE)
    const patients = await dataSource.getRepository(CdrPatient).find({
      where: { orgId, id: In(slice), deactivatedAt: IsNull() },
    })
    graphs.push(...(await graphsForPatients(dataSource, orgId, patients, memberIds)))
  }
  return graphs
}
