import {
  CDR_PATIENT_LIST_SORT_KEYS,
  requireNoahEsEhrSystem,
  type CdrPatientListSortKey,
  type ListSortOrder,
  type NoahClinicalReviewAction,
  type NoahClinicalReviewDetailResponse,
  type NoahClinicalReviewListResponse,
  type NoahClinicalReviewSession,
} from '@quiver/types'
import { In, IsNull, type DataSource, type SelectQueryBuilder } from 'typeorm'
import { NOAH_ES_REVIEW_PARSE_BUDGET_BYTES } from '../../cdr/adapters/noahEs/noahEsLimits'
import { buildNoahEsActionDisplay } from '../../cdr/adapters/noahEs/noahEsActionDisplay'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrSourceCapture } from '../../entities/CdrSourceCapture'
import { NoahEsActionLocator } from '../../entities/NoahEsActionLocator'
import { offsetSkip, parseOffsetListQuery } from '../../util/offsetListQuery'
import { parseBoolQuery } from '../../util/requestQuery'
import { noahLinkActiveSql } from './activePatient'

/** Current NOAH ES chart capture for this patient. Database column names, query alias `patient`. */
export const NOAH_ES_CHART_PATIENT_EXISTS_SQL = `EXISTS (
  SELECT 1 FROM cdr_source_capture cap
  WHERE cap.org_id = patient.org_id
    AND cap.ehr_system = :noahEs
    AND cap.ehr_record_kind = 'patient'
    AND cap.ehr_record_id = patient.noah_patient_guid
    AND cap.superseded_at IS NULL
    AND patient.noah_patient_guid IS NOT NULL
)`

export type NoahClinicalReviewListInput = {
  orgId: number
  query: Record<string, unknown>
}

export type NoahClinicalReviewFailure = { ok: false; status: 400 | 404; message: string }

export function groupNoahEsActions(
  actions: NoahClinicalReviewAction[],
): NoahClinicalReviewSession[] {
  const groups = new Map<string, NoahClinicalReviewAction[]>()
  for (const action of actions) {
    const key = action.sessionId ?? ''
    const list = groups.get(key) ?? []
    list.push(action)
    groups.set(key, list)
  }
  const sessions = [...groups.entries()].map(([key, list]) => ({
    sessionId: key.length > 0 ? key : null,
    actions: [...list].sort(byActionDate),
  }))
  sessions.sort((left, right) => {
    if (left.sessionId == null) return 1
    if (right.sessionId == null) return -1
    return earliest(left) - earliest(right)
  })
  return sessions
}

export class NoahClinicalReviewService {
  constructor(private readonly dataSource: DataSource) {}

  async list(input: NoahClinicalReviewListInput): Promise<
    | {
        ok: true
        body: NoahClinicalReviewListResponse
        searched: boolean
        includeDeactivated: boolean
      }
    | NoahClinicalReviewFailure
  > {
    const includeDeactivated = parseBoolQuery(input.query.includeDeactivated)
    const q = typeof input.query.q === 'string' ? input.query.q.trim() : ''
    const paging = parseOffsetListQuery(input.query, CDR_PATIENT_LIST_SORT_KEYS, {
      sort: 'familyName',
      order: 'ASC',
    })
    if (!paging.ok) return { ok: false, status: 400, message: paging.message }
    const { page, pageSize, sort, order } = paging.value
    const qb = this.dataSource
      .getRepository(CdrPatient)
      .createQueryBuilder('patient')
      .where('patient.orgId = :orgId', { orgId: input.orgId })
      .andWhere(NOAH_ES_CHART_PATIENT_EXISTS_SQL, { noahEs: requireNoahEsEhrSystem().code })
      .andWhere(noahLinkActiveSql('patient'))
    if (!includeDeactivated) {
      qb.andWhere('patient.deactivatedAt IS NULL')
    }
    if (q.length > 0) {
      qb.andWhere(
        '(patient.givenName LIKE :q OR patient.familyName LIKE :q OR patient.displayFullName LIKE :q OR patient.middleName LIKE :q)',
        { q: `%${q}%` },
      )
    }
    const total = await qb.clone().getCount()
    orderPatients(qb, sort, order)
    const rows = await qb.skip(offsetSkip(page, pageSize)).take(pageSize).getMany()
    return {
      ok: true,
      searched: q.length > 0,
      includeDeactivated,
      body: {
        items: rows.map(listItem),
        page,
        pageSize,
        total,
      },
    }
  }

  async detail(input: {
    orgId: number
    slug: string
  }): Promise<
    | { ok: true; body: NoahClinicalReviewDetailResponse; dataTypes: number[]; patientId: number }
    | NoahClinicalReviewFailure
  > {
    const patient = await this.dataSource
      .getRepository(CdrPatient)
      .createQueryBuilder('patient')
      .where('patient.orgId = :orgId', { orgId: input.orgId })
      .andWhere('patient.slug = :slug', { slug: input.slug })
      .andWhere(noahLinkActiveSql('patient'))
      .getOne()
    if (patient?.noahPatientGuid == null)
      return { ok: false, status: 404, message: 'Patient not found' }
    const noahEs = requireNoahEsEhrSystem().code
    const hasChart = await this.dataSource.getRepository(CdrSourceCapture).exist({
      where: {
        orgId: input.orgId,
        ehrSystem: noahEs,
        ehrRecordKind: 'patient',
        ehrRecordId: patient.noahPatientGuid,
        supersededAt: IsNull(),
      },
    })
    if (!hasChart) return { ok: false, status: 404, message: 'Patient not found' }
    const locators = await this.dataSource.getRepository(NoahEsActionLocator).find({
      where: { orgId: input.orgId, patientId: patient.id, removedAt: IsNull() },
    })
    const actionIds = locators.map((row) => row.actionId)
    const captures =
      actionIds.length === 0
        ? []
        : await this.dataSource.getRepository(CdrSourceCapture).find({
            where: {
              orgId: input.orgId,
              ehrSystem: noahEs,
              ehrRecordKind: 'patient_action',
              ehrRecordId: In(actionIds),
              supersededAt: IsNull(),
            },
          })
    const captureByAction = new Map<string, CdrSourceCapture>()
    for (const capture of captures) {
      if (capture.ehrRecordId == null) continue
      const current = captureByAction.get(capture.ehrRecordId)
      if (current == null || capture.lastSeenAt > current.lastSeenAt) {
        captureByAction.set(capture.ehrRecordId, capture)
      }
    }
    const actions: NoahClinicalReviewAction[] = []
    const reviewBudget = { remainingBytes: NOAH_ES_REVIEW_PARSE_BUDGET_BYTES }
    for (const locator of locators) {
      const capture = captureByAction.get(locator.actionId)
      if (capture == null) continue
      actions.push(
        buildNoahEsActionDisplay({
          captureSlug: capture.slug,
          rawPayload: capture.rawPayload,
          sessionId: locator.sessionId,
          dataType: locator.dataType,
          omittedField: capture.omittedPathsJson != null && capture.omittedPathsJson.length > 0,
          parseRejections: capture.parseRejectionsJson ?? undefined,
          reviewBudget,
        }),
      )
    }
    const dataTypes = [
      ...new Set(actions.flatMap((action) => (action.dataType == null ? [] : [action.dataType]))),
    ].sort((left, right) => left - right)
    return {
      ok: true,
      dataTypes,
      patientId: patient.id,
      body: {
        patient: {
          slug: patient.slug,
          givenName: patient.givenName,
          familyName: patient.familyName,
          middleName: patient.middleName,
          displayFullName: patient.displayFullName,
          dateOfBirth: patient.dateOfBirth,
          email: patient.email,
          phone: patient.phone,
          addressLine1: patient.addressLine1,
          addressLine2: patient.addressLine2,
          city: patient.city,
          state: patient.state,
          country: patient.country,
          postalCode: patient.postalCode,
          deactivatedAt: patient.deactivatedAt != null ? patient.deactivatedAt.toISOString() : null,
        },
        sessions: groupNoahEsActions(actions),
      },
    }
  }
}

function listItem(patient: CdrPatient) {
  return {
    slug: patient.slug,
    givenName: patient.givenName,
    familyName: patient.familyName,
    displayFullName: patient.displayFullName,
    dateOfBirth: patient.dateOfBirth,
    ehrId: patient.ehrId,
    ehrUpdatedAt: patient.ehrUpdatedAt != null ? patient.ehrUpdatedAt.toISOString() : null,
    deactivatedAt: patient.deactivatedAt != null ? patient.deactivatedAt.toISOString() : null,
  }
}

function orderPatients(
  qb: SelectQueryBuilder<CdrPatient>,
  sort: CdrPatientListSortKey,
  order: ListSortOrder,
): void {
  if (sort === 'ehrId') {
    qb.orderBy('patient.ehrId', order).addOrderBy('patient.slug', order)
    return
  }
  qb.orderBy('patient.familyName', order)
    .addOrderBy('patient.givenName', order)
    .addOrderBy('patient.slug', order)
}

function byActionDate(left: NoahClinicalReviewAction, right: NoahClinicalReviewAction): number {
  if (left.actionDate == null) return 1
  if (right.actionDate == null) return -1
  return left.actionDate < right.actionDate ? -1 : left.actionDate > right.actionDate ? 1 : 0
}

function earliest(session: NoahClinicalReviewSession): number {
  const first = session.actions.find((action) => action.actionDate != null)
  return first?.actionDate != null ? Date.parse(first.actionDate) : Number.POSITIVE_INFINITY
}
