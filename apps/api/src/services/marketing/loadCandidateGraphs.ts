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

export const MARKETING_CANDIDATE_SCAN_CAP = 2500

export type LoadCandidateGraphsResult = {
  graphs: CandidateGraph[]
  partial: boolean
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

export async function loadCandidateGraphs(
  dataSource: DataSource,
  orgId: number,
  listId: number | null,
): Promise<LoadCandidateGraphsResult> {
  const patients = await dataSource.getRepository(CdrPatient).find({
    where: { orgId, deactivatedAt: IsNull() },
    take: MARKETING_CANDIDATE_SCAN_CAP + 1,
    order: { id: 'ASC' },
  })
  const partial = patients.length > MARKETING_CANDIDATE_SCAN_CAP
  const slice = patients.slice(0, MARKETING_CANDIDATE_SCAN_CAP)
  if (slice.length === 0) {
    return { graphs: [], partial }
  }

  const patientIds = slice.map((p) => p.id)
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

  const liveMemberPatientIds = new Set<number>()
  if (listId != null) {
    const members = await dataSource.getRepository(MarketingSupportListMembership).find({
      where: { orgId, listId, deactivatedAt: IsNull() },
      select: { patientId: true },
    })
    for (const m of members) liveMemberPatientIds.add(m.patientId)
  }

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

  const graphs: CandidateGraph[] = slice.map((p) => {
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
      liveMembershipOnThisList: liveMemberPatientIds.has(p.id),
    }
  })

  return { graphs, partial }
}
