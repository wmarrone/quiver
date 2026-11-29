import {
  CDR_PATIENT_LIST_SORT_KEYS,
  requireNoahEsEhrSystem,
  type CdrPatientListSortKey,
  type ListSortOrder,
  type NoahActionReadableResponse,
  type NoahActionTreeResponse,
  type NoahClinicalReviewAction,
  type NoahClinicalReviewDetailResponse,
  type NoahClinicalReviewListResponse,
  type NoahClinicalReviewPatient,
  type NoahClinicalReviewSession,
  type NoahReadableOutcome,
} from '@quiver/types'
import { In, IsNull, type DataSource, type SelectQueryBuilder } from 'typeorm'
import {
  NOAH_ES_DISPLAY_PARSE_CAP_BYTES,
  NOAH_ES_REVIEW_PARSE_BUDGET_BYTES,
} from '../../cdr/adapters/noahEs/noahEsLimits'
import {
  buildNoahEsActionDisplay,
  expandNoahRecordTree,
  minDecodedBytesFromBase64Chars,
} from '../../cdr/adapters/noahEs/noahEsActionDisplay'
import {
  NOAH_PATIENT_CHART_SELECT_SQL,
  buildNoahPatientRecord,
  readNoahPatientChartRow,
  type NoahPatientChartRead,
} from '../../cdr/adapters/noahEs/noahPatientRecordView'
import {
  buildNoahReadableView,
  noahDataTypeDecision,
  noahReadableRegistryOutcome,
  readNoahActionForest,
} from '../../cdr/adapters/noahEs/noahReadableView'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrSourceCapture } from '../../entities/CdrSourceCapture'
import { NoahEsActionLocator } from '../../entities/NoahEsActionLocator'
import { offsetSkip, parseOffsetListQuery } from '../../util/offsetListQuery'
import { parseBoolQuery } from '../../util/requestQuery'
import { noahLinkActiveSql } from './activePatient'
import {
  ACTION_DATE_SQL,
  ACTION_DESCRIPTION_SQL,
  ENCODED_PUBLIC_XML_CHARS_SQL,
} from './noahEsActionSizeSql'

type CaptureSize = {
  encodedChars: number | null
  description: string | null
  actionDate: string | null
}

/** The stored rejection list already says this action's XML was never parsed. */
function hasStoredSkip(capture: CdrSourceCapture): boolean {
  return (capture.parseRejectionsJson ?? []).some(
    (rejection) => rejection.reason === 'over_parse_cap' || rejection.reason === 'base64_over_cap',
  )
}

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
    const chart = await this.loadPatientChart(input.orgId, noahEs, patient.noahPatientGuid)
    const locators = await this.dataSource.getRepository(NoahEsActionLocator).find({
      where: { orgId: input.orgId, patientId: patient.id, removedAt: IsNull() },
    })
    const actionIds = locators.map((row) => row.actionId)
    const { captures, sizes } = await this.loadCaptureSummaries(input.orgId, noahEs, actionIds)
    const captureByAction = new Map<string, CdrSourceCapture>()
    for (const capture of captures) {
      if (capture.ehrRecordId == null) continue
      const current = captureByAction.get(capture.ehrRecordId)
      if (current == null || capture.lastSeenAt > current.lastSeenAt) {
        captureByAction.set(capture.ehrRecordId, capture)
      }
    }
    // Decide from the database-measured size which payloads are worth loading.
    // An action already over the display cap or the request budget is stubbed
    // from its summary and its payload is never read or decoded.
    const toLoad: string[] = []
    let plannedBytes = NOAH_ES_REVIEW_PARSE_BUDGET_BYTES
    for (const locator of locators) {
      const capture = captureByAction.get(locator.actionId)
      if (capture == null) continue
      const chars = sizes.get(capture.id)?.encodedChars ?? null
      if (hasStoredSkip(capture)) continue
      if (chars == null) {
        toLoad.push(capture.id)
        continue
      }
      const floorBytes = minDecodedBytesFromBase64Chars(chars)
      if (floorBytes > NOAH_ES_DISPLAY_PARSE_CAP_BYTES || floorBytes > plannedBytes) continue
      plannedBytes -= floorBytes
      toLoad.push(capture.id)
    }
    const payloads = await this.loadPayloads(toLoad)
    const actions: NoahClinicalReviewAction[] = []
    const reviewBudget = { remainingBytes: NOAH_ES_REVIEW_PARSE_BUDGET_BYTES }
    for (const locator of locators) {
      const capture = captureByAction.get(locator.actionId)
      if (capture == null) continue
      const loaded = payloads.has(capture.id)
      const size = sizes.get(capture.id)
      actions.push(
        buildNoahEsActionDisplay({
          captureSlug: capture.slug,
          rawPayload: loaded ? payloads.get(capture.id) : null,
          sessionId: locator.sessionId,
          dataType: locator.dataType,
          omittedField: capture.omittedPathsJson != null && capture.omittedPathsJson.length > 0,
          parseRejections: capture.parseRejectionsJson ?? undefined,
          reviewBudget,
          ...(loaded
            ? {}
            : {
                unloaded: {
                  encodedChars: size?.encodedChars ?? null,
                  description: size?.description ?? null,
                  actionDate: size?.actionDate ?? null,
                },
              }),
        }),
      )
    }
    const dataTypes = [
      ...new Set(actions.flatMap((action) => (action.dataType == null ? [] : [action.dataType]))),
    ].sort((left, right) => left - right)
    const patientDto: NoahClinicalReviewPatient = {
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
    }
    return {
      ok: true,
      dataTypes,
      patientId: patient.id,
      body: {
        patient: patientDto,
        record: buildNoahPatientRecord(patientDto, chart),
        sessions: groupNoahEsActions(actions),
      },
    }
  }

  async expand(input: {
    orgId: number
    slug: string
    captureSlug: string
    cursor: string | null
  }): Promise<
    | {
        ok: true
        body: NoahActionTreeResponse
        patientId: number
        patientSlug: string
        cutoff: boolean
      }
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
    const locatorByAction = new Map(locators.map((row) => [row.actionId, row]))
    const { captures, sizes } = await this.loadCaptureSummaries(input.orgId, noahEs, [
      ...locatorByAction.keys(),
    ])
    const capture = captures.find((row) => row.slug === input.captureSlug)
    if (capture?.ehrRecordId == null || !locatorByAction.has(capture.ehrRecordId)) {
      return { ok: false, status: 404, message: 'Patient not found' }
    }
    const size = sizes.get(capture.id)
    const chars = size?.encodedChars ?? null
    const floor = chars == null ? null : minDecodedBytesFromBase64Chars(chars)
    const overDisplay = floor != null && floor > NOAH_ES_DISPLAY_PARSE_CAP_BYTES
    const skip = hasStoredSkip(capture) || overDisplay
    const payloads = skip
      ? new Map<string, Record<string, unknown> | null>()
      : await this.loadPayloads([capture.id])
    const loaded = payloads.has(capture.id)
    const locator = locatorByAction.get(capture.ehrRecordId)
    const expanded = expandNoahRecordTree({
      captureSlug: capture.slug,
      rawPayload: loaded ? payloads.get(capture.id) : null,
      sessionId: locator?.sessionId ?? null,
      dataType: locator?.dataType ?? null,
      omittedField: capture.omittedPathsJson != null && capture.omittedPathsJson.length > 0,
      parseRejections: capture.parseRejectionsJson ?? undefined,
      cursor: input.cursor,
      ...(loaded
        ? {}
        : {
            unloaded: {
              encodedChars: chars,
              description: size?.description ?? null,
              actionDate: size?.actionDate ?? null,
            },
          }),
    })
    if (!expanded.ok) return { ok: false, status: 400, message: 'Tree cursor is not valid.' }
    return {
      ok: true,
      body: expanded.body,
      patientId: patient.id,
      patientSlug: patient.slug,
      cutoff: expanded.body.cutoff != null,
    }
  }

  /**
   * The readable view of one action. The capture must be the current capture
   * of a live locator on this patient in this org.
   */
  async readable(input: { orgId: number; slug: string; captureSlug: string }): Promise<
    | {
        ok: true
        body: NoahActionReadableResponse
        patientId: number
        patientSlug: string
      }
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
    const locatorByAction = new Map(locators.map((row) => [row.actionId, row]))
    const { captures, sizes } = await this.loadCaptureSummaries(input.orgId, noahEs, [
      ...locatorByAction.keys(),
    ])
    const capture = captures.find((row) => row.slug === input.captureSlug)
    if (capture?.ehrRecordId == null || !locatorByAction.has(capture.ehrRecordId)) {
      return { ok: false, status: 404, message: 'Patient not found' }
    }
    const locator = locatorByAction.get(capture.ehrRecordId)
    const dataType = locator?.dataType ?? null
    const done = (outcome: NoahReadableOutcome) => ({
      ok: true as const,
      body: { captureSlug: capture.slug, outcome },
      patientId: patient.id,
      patientSlug: patient.slug,
    })
    // Only a code with a family view reads its payload.
    if (noahDataTypeDecision(dataType)?.kind !== 'family') {
      return done(noahReadableRegistryOutcome(dataType))
    }
    const size = sizes.get(capture.id)
    const chars = size?.encodedChars ?? null
    const floor = chars == null ? null : minDecodedBytesFromBase64Chars(chars)
    const overDisplay = floor != null && floor > NOAH_ES_DISPLAY_PARSE_CAP_BYTES
    const payloads =
      hasStoredSkip(capture) || overDisplay
        ? new Map<string, Record<string, unknown> | null>()
        : await this.loadPayloads([capture.id])
    const loaded = payloads.has(capture.id)
    const read = readNoahActionForest({
      captureSlug: capture.slug,
      rawPayload: loaded ? payloads.get(capture.id) : null,
      sessionId: locator?.sessionId ?? null,
      dataType,
      omittedField: capture.omittedPathsJson != null && capture.omittedPathsJson.length > 0,
      parseRejections: capture.parseRejectionsJson ?? undefined,
      ...(loaded
        ? {}
        : {
            unloaded: {
              encodedChars: chars,
              description: size?.description ?? null,
              actionDate: size?.actionDate ?? null,
            },
          }),
    })
    if (read.kind === 'not_displayed') return done(read)
    return done(
      buildNoahReadableView({ forest: read.forest, dataType, privateSlot: read.privateSlot }),
    )
  }

  /**
   * Key-restricted SQL read of the current patient chart. Only the registered
   * stored keys leave the database; identity and unregistered keys do not.
   */
  async queryPatientChartRow(
    orgId: number,
    noahEs: number,
    noahPatientGuid: string,
  ): Promise<{ refused: unknown; omittedPaths: unknown; chart: unknown } | undefined> {
    return this.dataSource
      .getRepository(CdrSourceCapture)
      .createQueryBuilder('cap')
      .select('cap.raw_payload IS NULL', 'refused')
      .addSelect('cap.omitted_paths_json', 'omittedPaths')
      .addSelect(NOAH_PATIENT_CHART_SELECT_SQL, 'chart')
      .where('cap.orgId = :orgId', { orgId })
      .andWhere('cap.ehrSystem = :noahEs', { noahEs })
      .andWhere("cap.ehrRecordKind = 'patient'")
      .andWhere('cap.ehrRecordId = :noahPatientGuid', { noahPatientGuid })
      .andWhere('cap.supersededAt IS NULL')
      .orderBy('cap.lastSeenAt', 'DESC')
      .addOrderBy('cap.id', 'DESC')
      .limit(1)
      .getRawOne<{ refused: unknown; omittedPaths: unknown; chart: unknown }>()
  }

  private async loadPatientChart(
    orgId: number,
    noahEs: number,
    noahPatientGuid: string,
  ): Promise<NoahPatientChartRead> {
    const row = await this.queryPatientChartRow(orgId, noahEs, noahPatientGuid)
    return readNoahPatientChartRow(row)
  }

  /** Current capture rows without their payloads, plus the size of each encoded public XML. */
  private async loadCaptureSummaries(
    orgId: number,
    noahEs: number,
    actionIds: string[],
  ): Promise<{ captures: CdrSourceCapture[]; sizes: Map<string, CaptureSize> }> {
    if (actionIds.length === 0) return { captures: [], sizes: new Map() }
    const { entities, raw } = await this.dataSource
      .getRepository(CdrSourceCapture)
      .createQueryBuilder('cap')
      .select([
        'cap.id',
        'cap.slug',
        'cap.ehrRecordId',
        'cap.lastSeenAt',
        'cap.omittedPathsJson',
        'cap.parseRejectionsJson',
      ])
      .addSelect(ENCODED_PUBLIC_XML_CHARS_SQL, 'encodedChars')
      .addSelect(ACTION_DESCRIPTION_SQL, 'actionDescription')
      .addSelect(ACTION_DATE_SQL, 'actionDate')
      .where('cap.orgId = :orgId', { orgId })
      .andWhere('cap.ehrSystem = :noahEs', { noahEs })
      .andWhere("cap.ehrRecordKind = 'patient_action'")
      .andWhere('cap.ehrRecordId IN (:...actionIds)', { actionIds })
      .andWhere('cap.supersededAt IS NULL')
      .getRawAndEntities<{
        encodedChars: string | number | null
        actionDescription: string | null
        actionDate: string | null
      }>()
    const sizes = new Map<string, CaptureSize>()
    entities.forEach((entity, index) => {
      const row = raw[index]
      const chars = row?.encodedChars
      sizes.set(entity.id, {
        encodedChars: chars == null ? null : Number(chars),
        description: row?.actionDescription?.trim() || null,
        actionDate: row?.actionDate?.trim() || null,
      })
    })
    return { captures: entities, sizes }
  }

  private async loadPayloads(ids: string[]): Promise<Map<string, Record<string, unknown> | null>> {
    if (ids.length === 0) return new Map()
    const rows = await this.dataSource
      .getRepository(CdrSourceCapture)
      .find({ select: ['id', 'rawPayload'], where: { id: In(ids) } })
    return new Map(rows.map((row) => [row.id, row.rawPayload]))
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
