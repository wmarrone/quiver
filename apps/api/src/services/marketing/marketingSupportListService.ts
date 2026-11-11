import { Brackets, IsNull, MoreThan } from 'typeorm'
import type { DataSource } from 'typeorm'
import {
  MARKETING_SUPPORT_LIST_COLUMNS,
  MARKETING_SUPPORT_LIST_DEFAULT_COLUMN_KEYS,
  type MarketingSupportListColumnKey,
  generateSlug,
  listFilename,
  marketingListCopyName,
  marketingListNameField,
  marketingSupportListCriteriaSchema,
  type CreateMarketingSupportListRequest,
  type MarketingSupportListActivationChannel,
  type MarketingSupportListCriteria,
  type MarketingSupportListDetail,
  type MarketingSupportListListResponse,
  type MarketingSupportListMembershipListResponse,
  type MarketingSupportListPreviewResponse,
  type MarketingSupportListPreviewSample,
  type MarketingSupportListRunItem,
  type MarketingSupportListRunListResponse,
  type MarketingSupportListSummary,
  type PatchMarketingSupportListRequest,
  summarizeCriteria,
} from '@quiver/types'
import type { EncryptedFieldService } from '../crypto/EncryptedFieldService'
import { createMarketingHandoff } from './marketingHandoff.js'
import { MarketingSupportList } from '../../entities/MarketingSupportList'
import { MarketingSupportListDownloadGrant } from '../../entities/MarketingSupportListDownloadGrant'
import { MarketingSupportListMembership } from '../../entities/MarketingSupportListMembership'
import { MarketingSupportListRun } from '../../entities/MarketingSupportListRun'
import {
  CriteriaNotImplementedError,
  type CandidateGraph,
  type MatchTrigger,
} from './candidateGraph.js'
import { buildCsv, columnCell, patientDisplayName } from './columnValues.js'
import { collectUnimplementedEvents, evaluateMatch } from './evaluateMatch.js'
import {
  assertMarketingScanCeiling,
  forEachCandidatePage,
  loadCandidateGraphsForPatientIds,
  MarketingPreviewClosedError,
} from './loadCandidateGraphs.js'
const PREVIEW_DEFAULT_SAMPLE = 10
const PREVIEW_MAX_SAMPLE = 25

export class MarketingListNotFoundError extends Error {
  readonly code = 'not_found'
  constructor() {
    super('Marketing support list not found')
    this.name = 'MarketingListNotFoundError'
  }
}

export class MarketingListNotRunnableError extends Error {
  readonly code = 'not_runnable'
  constructor() {
    super('Only active lists may run')
    this.name = 'MarketingListNotRunnableError'
  }
}

export class MembershipNotFoundError extends Error {
  readonly code = 'not_found'
  constructor() {
    super('Membership not found')
    this.name = 'MembershipNotFoundError'
  }
}

function parseStoredCriteria(raw: unknown): MarketingSupportListCriteria {
  const stripped =
    raw != null && typeof raw === 'object' && !Array.isArray(raw)
      ? Object.fromEntries(Object.entries(raw).filter(([key]) => key !== 'fitSignalAny'))
      : raw
  const parsed = marketingSupportListCriteriaSchema.safeParse(stripped)
  if (!parsed.success) {
    throw new Error('Stored criteria_json failed Zod parse')
  }
  return parsed.data
}

function parseColumnKeys(raw: unknown): MarketingSupportListColumnKey[] {
  if (!Array.isArray(raw)) return [...MARKETING_SUPPORT_LIST_DEFAULT_COLUMN_KEYS]
  const allow = new Set<string>(MARKETING_SUPPORT_LIST_DEFAULT_COLUMN_KEYS)
  for (const col of MARKETING_SUPPORT_LIST_COLUMNS) allow.add(col.key)
  return raw.filter(
    (k): k is MarketingSupportListColumnKey => typeof k === 'string' && allow.has(k),
  )
}

function iso(d: Date): string {
  return d.toISOString()
}

function headerNames(raw: string | null): string[] {
  if (raw == null || raw.length === 0) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .map((row) =>
        row != null && typeof row === 'object' && 'name' in row
          ? (row as { name: unknown }).name
          : null,
      )
      .filter((name): name is string => typeof name === 'string')
  } catch {
    return []
  }
}

function toSummary(
  list: MarketingSupportList,
  counts: { memberCount: number; hitCount: number; activatedCount: number },
  lastRun: MarketingSupportListRun | null,
  openDownloadGrantCount: number,
): MarketingSupportListSummary {
  return {
    slug: list.slug,
    name: list.name,
    description: list.description,
    status: list.status,
    streamDedupe: list.streamDedupe,
    memberCount: counts.memberCount,
    hitCount: counts.hitCount,
    activatedCount: counts.activatedCount,
    lastRunAt:
      lastRun?.finishedAt != null
        ? iso(lastRun.finishedAt)
        : lastRun != null
          ? iso(lastRun.startedAt)
          : null,
    lastRunSlug: lastRun?.slug ?? null,
    webhookConfigured: list.webhookUrl != null && list.webhookUrl.length > 0,
    openDownloadGrantCount,
    updatedAt: iso(list.updatedAt),
  }
}

function toDetail(
  list: MarketingSupportList,
  counts: { memberCount: number; hitCount: number; activatedCount: number },
  lastRun: MarketingSupportListRun | null,
  openDownloadGrantCount: number,
): MarketingSupportListDetail {
  const criteria = parseStoredCriteria(list.criteriaJson)
  return {
    ...toSummary(list, counts, lastRun, openDownloadGrantCount),
    criteria,
    columnKeys: parseColumnKeys(list.columnSelectionJson),
    plainEnglish: list.plainEnglishCache ?? summarizeCriteria(criteria, list.streamDedupe),
    webhookUrl: list.webhookUrl,
    webhookMethod: list.webhookMethod,
    webhookTemplate: list.webhookTemplate,
    webhookHeaderNames: headerNames(list.webhookHeadersJson),
    createdAt: iso(list.createdAt),
  }
}

function sampleFromMatch(
  graph: CandidateGraph,
  trigger: MatchTrigger,
  columnKeys: readonly MarketingSupportListColumnKey[],
): MarketingSupportListPreviewSample {
  const visit =
    trigger.arm === 'visit' ? graph.visits.find((v) => v.id === trigger.visitId) : undefined
  const device =
    trigger.arm === 'device' ? graph.devices.find((d) => d.id === trigger.deviceId) : undefined
  return {
    patientSlug: graph.patient.slug,
    displayName: patientDisplayName(graph),
    dateOfBirth: graph.patient.dateOfBirth,
    triggerKey: trigger.triggerKey,
    visitSlug: visit?.slug ?? null,
    visitTypeName: visit?.typeName ?? null,
    visitScheduledAt: visit?.scheduledAt != null ? iso(visit.scheduledAt) : null,
    deviceTypeCode: device?.typeCode ?? null,
    cells: Object.fromEntries(columnKeys.map((key) => [key, columnCell(key, graph, trigger)])),
  }
}

export function createMarketingSupportListService(
  dataSource: DataSource,
  encryptedFields: EncryptedFieldService,
) {
  const handoff = createMarketingHandoff(dataSource, encryptedFields)
  const lists = dataSource.getRepository(MarketingSupportList)
  const memberships = dataSource.getRepository(MarketingSupportListMembership)
  const runs = dataSource.getRepository(MarketingSupportListRun)
  const grants = dataSource.getRepository(MarketingSupportListDownloadGrant)

  async function openGrantCount(orgId: number, listId: number): Promise<number> {
    return grants.count({
      where: {
        orgId,
        listId,
        revokedAt: IsNull(),
        expiresAt: MoreThan(new Date()),
      },
    })
  }

  async function requireList(orgId: number, slug: string): Promise<MarketingSupportList> {
    const list = await lists.findOne({ where: { orgId, slug, deactivatedAt: IsNull() } })
    if (list == null) throw new MarketingListNotFoundError()
    return list
  }

  async function countsFor(orgId: number, listId: number) {
    const live = await memberships.find({ where: { orgId, listId, deactivatedAt: IsNull() } })
    return {
      memberCount: live.length,
      hitCount: live.length,
      activatedCount: live.filter((m) => m.activatedAt != null).length,
    }
  }

  async function lastRunFor(
    orgId: number,
    listId: number,
  ): Promise<MarketingSupportListRun | null> {
    return runs.findOne({
      where: { orgId, listId },
      order: { startedAt: 'DESC' },
    })
  }

  function criteriaCanTrigger(criteria: MarketingSupportListCriteria): boolean {
    return criteria.all.some(
      (predicate) =>
        predicate.type === 'appointment_status' ||
        predicate.type === 'appointment_types' ||
        predicate.type === 'has_hearing_aid_fit' ||
        (predicate.type === 'event_delay' &&
          (predicate.event === 'appointment_completed' ||
            predicate.event === 'fitting_completed' ||
            predicate.event === 'ha_fit')),
    )
  }

  async function evaluateList(
    orgId: number,
    listId: number | null,
    criteria: MarketingSupportListCriteria,
    streamDedupe: boolean,
    evaluationAt: Date,
    onMatch: (graph: CandidateGraph, trigger: MatchTrigger) => Promise<void | false>,
    stop?: () => boolean,
  ): Promise<void> {
    const unimplemented = collectUnimplementedEvents(criteria)
    if (unimplemented.length > 0) {
      throw new CriteriaNotImplementedError(unimplemented[0]!)
    }
    if (stop?.() === true) throw new MarketingPreviewClosedError()
    if (!criteriaCanTrigger(criteria)) {
      await assertMarketingScanCeiling(dataSource, orgId)
      return
    }
    await forEachCandidatePage(
      dataSource,
      orgId,
      listId,
      async (graphs) => {
        for (const graph of graphs) {
          if (stop?.() === true) throw new MarketingPreviewClosedError()
          const result = evaluateMatch(graph, criteria, evaluationAt, { streamDedupe })
          if (result.matched && result.trigger != null) {
            const keepGoing = await onMatch(graph, result.trigger)
            if (keepGoing === false) return false
          }
        }
      },
      stop,
    )
  }

  return {
    async list(orgId: number): Promise<MarketingSupportListListResponse> {
      const rows = await lists.find({
        where: { orgId, deactivatedAt: IsNull() },
        order: { updatedAt: 'DESC' },
      })
      const items: MarketingSupportListSummary[] = []
      for (const row of rows) {
        items.push(
          toSummary(
            row,
            await countsFor(orgId, row.id),
            await lastRunFor(orgId, row.id),
            await openGrantCount(orgId, row.id),
          ),
        )
      }
      return { items }
    },

    async get(orgId: number, slug: string): Promise<MarketingSupportListDetail> {
      const list = await requireList(orgId, slug)
      return toDetail(
        list,
        await countsFor(orgId, list.id),
        await lastRunFor(orgId, list.id),
        await openGrantCount(orgId, list.id),
      )
    },

    async create(
      orgId: number,
      userId: number,
      body: CreateMarketingSupportListRequest,
    ): Promise<MarketingSupportListDetail> {
      const columnKeys = body.columnKeys ?? [...MARKETING_SUPPORT_LIST_DEFAULT_COLUMN_KEYS]
      const streamDedupe = body.streamDedupe ?? true
      const row = lists.create({
        slug: generateSlug(),
        orgId,
        name: body.name,
        description: body.description ?? null,
        status: body.status ?? 'draft',
        streamDedupe,
        criteriaJson: body.criteria,
        columnSelectionJson: columnKeys,
        plainEnglishCache: summarizeCriteria(body.criteria, streamDedupe),
        createdByUserId: userId,
      })
      if (body.webhook !== undefined) {
        await handoff.saveWebhook(row, body.webhook)
      }
      const saved = await lists.save(row)
      return toDetail(saved, { memberCount: 0, hitCount: 0, activatedCount: 0 }, null, 0)
    },

    async update(
      orgId: number,
      slug: string,
      body: PatchMarketingSupportListRequest,
    ): Promise<MarketingSupportListDetail> {
      const list = await requireList(orgId, slug)
      if (body.name != null) list.name = body.name
      if (body.description !== undefined) list.description = body.description
      if (body.status != null) list.status = body.status
      if (body.streamDedupe != null) list.streamDedupe = body.streamDedupe
      if (body.criteria != null) list.criteriaJson = body.criteria
      if (body.columnKeys != null) list.columnSelectionJson = body.columnKeys
      if (body.webhook !== undefined) await handoff.saveWebhook(list, body.webhook)
      const criteria = parseStoredCriteria(list.criteriaJson)
      list.plainEnglishCache = summarizeCriteria(criteria, list.streamDedupe)
      const saved = await lists.save(list)
      return toDetail(
        saved,
        await countsFor(orgId, saved.id),
        await lastRunFor(orgId, saved.id),
        await openGrantCount(orgId, saved.id),
      )
    },

    async duplicate(
      orgId: number,
      slug: string,
      userId: number,
    ): Promise<MarketingSupportListDetail> {
      const list = await requireList(orgId, slug)
      const nextSlug = generateSlug()
      const headers = await handoff.reencryptHeaders(list, nextSlug)
      const row = lists.create({
        slug: nextSlug,
        orgId,
        name: marketingListNameField.parse(marketingListCopyName(list.name)),
        description: list.description,
        status: 'draft',
        streamDedupe: list.streamDedupe,
        criteriaJson: list.criteriaJson,
        columnSelectionJson: list.columnSelectionJson,
        plainEnglishCache: list.plainEnglishCache,
        webhookUrl: list.webhookUrl,
        webhookMethod: list.webhookMethod,
        webhookTemplate: list.webhookTemplate,
        webhookHeadersJson: headers,
        createdByUserId: userId,
      })
      const saved = await lists.save(row)
      return toDetail(saved, { memberCount: 0, hitCount: 0, activatedCount: 0 }, null, 0)
    },

    async preview(args: {
      orgId: number
      listSlug?: string
      criteria: MarketingSupportListCriteria
      streamDedupe: boolean
      sampleSize?: number
      columnKeys?: MarketingSupportListColumnKey[]
      evaluationAt?: Date
      stop?: () => boolean
    }): Promise<MarketingSupportListPreviewResponse> {
      const evaluationAt = args.evaluationAt ?? new Date()
      let listId: number | null = null
      let columnKeys = args.columnKeys ?? [...MARKETING_SUPPORT_LIST_DEFAULT_COLUMN_KEYS]
      if (args.listSlug != null) {
        const list = await requireList(args.orgId, args.listSlug)
        listId = list.id
        if (args.columnKeys == null) columnKeys = parseColumnKeys(list.columnSelectionJson)
      }
      const size =
        args.sampleSize != null
          ? Math.min(args.sampleSize, PREVIEW_MAX_SAMPLE)
          : PREVIEW_DEFAULT_SAMPLE
      let count = 0
      const sample: MarketingSupportListPreviewResponse['sample'] = []
      await evaluateList(
        args.orgId,
        listId,
        args.criteria,
        args.streamDedupe,
        evaluationAt,
        async (graph, trigger) => {
          count += 1
          if (sample.length < size) sample.push(sampleFromMatch(graph, trigger, columnKeys))
        },
        args.stop,
      )
      return {
        count,
        sample,
        evaluationAt: iso(evaluationAt),
      }
    },

    async run(
      orgId: number,
      slug: string,
      userId: number,
      evaluationAt?: Date,
    ): Promise<{
      run: MarketingSupportListRunItem
      preview: MarketingSupportListPreviewResponse
    }> {
      const list = await requireList(orgId, slug)
      if (list.status !== 'active') {
        throw new MarketingListNotRunnableError()
      }
      const clock = evaluationAt ?? new Date()
      const criteria = parseStoredCriteria(list.criteriaJson)
      await assertMarketingScanCeiling(dataSource, orgId)
      const started = new Date()
      const written = await dataSource.transaction(async (manager) => {
        const runRepo = manager.getRepository(MarketingSupportListRun)
        const memberRepo = manager.getRepository(MarketingSupportListMembership)
        const savedRun = await runRepo.save(
          runRepo.create({
            slug: generateSlug(),
            orgId,
            listId: list.id,
            startedAt: started,
            actorUserId: userId,
            evaluationAt: clock,
            matchCount: 0,
            newHitCount: 0,
            status: 'completed',
          }),
        )
        let matchCount = 0
        let newHitCount = 0
        const sample: MarketingSupportListPreviewResponse['sample'] = []
        await evaluateList(
          orgId,
          list.id,
          criteria,
          list.streamDedupe,
          clock,
          async (graph, trigger) => {
            matchCount += 1
            if (sample.length < PREVIEW_DEFAULT_SAMPLE) {
              sample.push(
                sampleFromMatch(graph, trigger, parseColumnKeys(list.columnSelectionJson)),
              )
            }
            const existing = await memberRepo.findOne({
              where: {
                orgId,
                listId: list.id,
                patientId: graph.patient.id,
                triggerKey: trigger.triggerKey,
              },
            })
            if (existing != null) {
              if (existing.deactivatedAt == null) {
                existing.lastRunId = savedRun.id
                await memberRepo.save(existing)
              }
              return
            }
            if (trigger.arm !== 'visit' && trigger.arm !== 'device') return
            await memberRepo.save(
              memberRepo.create({
                slug: generateSlug(),
                orgId,
                listId: list.id,
                patientId: graph.patient.id,
                triggeringVisitId: trigger.arm === 'visit' ? trigger.visitId : null,
                triggeringDeviceId: trigger.arm === 'device' ? trigger.deviceId : null,
                triggerKey: trigger.triggerKey,
                hitAt: clock,
                lastRunId: savedRun.id,
                firstAddedRunId: savedRun.id,
              }),
            )
            newHitCount += 1
          },
        )
        savedRun.matchCount = matchCount
        savedRun.newHitCount = newHitCount
        savedRun.finishedAt = new Date()
        savedRun.status = 'completed'
        await runRepo.save(savedRun)
        return { savedRun, sample, matchCount }
      })
      return {
        run: {
          slug: written.savedRun.slug,
          startedAt: iso(written.savedRun.startedAt),
          finishedAt: written.savedRun.finishedAt != null ? iso(written.savedRun.finishedAt) : null,
          evaluationAt: iso(written.savedRun.evaluationAt),
          matchCount: written.savedRun.matchCount,
          newHitCount: written.savedRun.newHitCount,
          status: written.savedRun.status,
          errorCode: written.savedRun.errorCode,
          actorSlug: null,
        },
        preview: {
          count: written.matchCount,
          sample: written.sample,
          evaluationAt: iso(clock),
        },
      }
    },

    async listMemberships(
      orgId: number,
      slug: string,
      page: number,
      pageSize: number,
      q?: string,
    ): Promise<MarketingSupportListMembershipListResponse> {
      const list = await requireList(orgId, slug)
      const qb = memberships
        .createQueryBuilder('m')
        .leftJoinAndSelect('m.patient', 'patient')
        .leftJoinAndSelect('m.triggeringVisit', 'visit')
        .leftJoinAndSelect('visit.appointmentType', 'appointmentType')
        .where('m.org_id = :orgId', { orgId })
        .andWhere('m.list_id = :listId', { listId: list.id })
        .andWhere('m.deactivated_at IS NULL')
      if (q != null && q.length >= 2) {
        const escaped = q.replace(/[\\%_]/g, (ch) => `\\${ch}`)
        qb.andWhere(
          new Brackets((where) => {
            where
              .where('patient.displayFullName LIKE :q', { q: `%${escaped}%` })
              .orWhere('patient.givenName LIKE :q', { q: `%${escaped}%` })
              .orWhere('patient.familyName LIKE :q', { q: `%${escaped}%` })
              .orWhere('patient.slug = :exact', { exact: q })
          }),
        )
      }
      qb.orderBy('m.hitAt', 'DESC')
        .skip((page - 1) * pageSize)
        .take(pageSize)
      const [rows, total] = await qb.getManyAndCount()
      return {
        page,
        pageSize,
        total,
        items: rows.map((m) => ({
          slug: m.slug,
          patientSlug: m.patient.slug,
          displayName:
            (m.patient.displayFullName != null && m.patient.displayFullName.trim().length > 0
              ? m.patient.displayFullName
              : [m.patient.givenName, m.patient.familyName].filter(Boolean).join(' ').trim()) ||
            m.patient.slug,
          triggerKey: m.triggerKey,
          hitAt: iso(m.hitAt),
          activatedAt: m.activatedAt != null ? iso(m.activatedAt) : null,
          activationChannel: m.activationChannel,
          visitSlug: m.triggeringVisit?.slug ?? null,
          visitTypeName: m.triggeringVisit?.appointmentType?.name ?? null,
          visitScheduledAt:
            m.triggeringVisit?.scheduledAt != null ? iso(m.triggeringVisit.scheduledAt) : null,
        })),
      }
    },

    async buildMembershipCsv(
      orgId: number,
      slug: string,
      now = new Date(),
    ): Promise<{
      filename: string
      body: string
      rowCount: number
      columnKeys: MarketingSupportListColumnKey[]
    }> {
      const list = await requireList(orgId, slug)
      const columnKeys = parseColumnKeys(list.columnSelectionJson)
      const live = await memberships.find({
        where: { orgId, listId: list.id, deactivatedAt: IsNull() },
      })
      const loaded = await loadCandidateGraphsForPatientIds(
        dataSource,
        orgId,
        list.id,
        live.map((m) => m.patientId),
      )
      const byPatient = new Map(loaded.map((g) => [g.patient.id, g]))
      const csvRows: Array<{ graph: CandidateGraph; trigger: MatchTrigger }> = []
      for (const m of live) {
        const graph = byPatient.get(m.patientId)
        if (graph == null) continue
        const trigger: MatchTrigger =
          m.triggeringVisitId != null
            ? { arm: 'visit', visitId: String(m.triggeringVisitId), triggerKey: m.triggerKey }
            : {
                arm: 'device',
                deviceId: m.triggeringDeviceId ?? 0,
                triggerKey: m.triggerKey,
              }
        csvRows.push({ graph, trigger })
      }
      return {
        filename: listFilename(list.name, now),
        body: buildCsv(columnKeys, csvRows),
        rowCount: csvRows.length,
        columnKeys,
      }
    },

    async activate(
      orgId: number,
      listSlug: string,
      memberSlug: string,
      channel: Extract<MarketingSupportListActivationChannel, 'manual' | 'csv_manual'>,
    ) {
      const list = await requireList(orgId, listSlug)
      const row = await memberships.findOne({
        where: { orgId, listId: list.id, slug: memberSlug, deactivatedAt: IsNull() },
      })
      if (row == null) throw new MembershipNotFoundError()
      if (row.activatedAt == null) {
        row.activatedAt = new Date()
        row.activationChannel = channel
        await memberships.save(row)
      }
      return {
        slug: row.slug,
        activatedAt: iso(row.activatedAt),
        activationChannel: row.activationChannel,
      }
    },

    async bulkActivate(
      orgId: number,
      listSlug: string,
      memberSlugs: string[],
      channel: 'manual' | 'csv_manual',
    ): Promise<{ updated: number }> {
      const list = await requireList(orgId, listSlug)
      let updated = 0
      for (const memberSlug of memberSlugs) {
        const row = await memberships.findOne({
          where: { orgId, listId: list.id, slug: memberSlug, deactivatedAt: IsNull() },
        })
        if (row == null || row.activatedAt != null) continue
        row.activatedAt = new Date()
        row.activationChannel = channel
        await memberships.save(row)
        updated += 1
      }
      return { updated }
    },

    handoff,

    async firstMatch(
      orgId: number,
      criteria: MarketingSupportListCriteria,
      streamDedupe: boolean,
      listSlug?: string,
      stop?: () => boolean,
    ) {
      let listId: number | null = null
      if (listSlug != null) {
        listId = (await requireList(orgId, listSlug)).id
      }
      const found: { current: { graph: CandidateGraph; trigger: MatchTrigger } | null } = {
        current: null,
      }
      await evaluateList(
        orgId,
        listId,
        criteria,
        streamDedupe,
        new Date(),
        async (graph, trigger) => {
          found.current = { graph, trigger }
          return false
        },
        stop,
      )
      return found.current
    },

    async listRuns(orgId: number, slug: string): Promise<MarketingSupportListRunListResponse> {
      const list = await requireList(orgId, slug)
      const rows = await runs.find({
        where: { orgId, listId: list.id },
        relations: { actorUser: true },
        order: { startedAt: 'DESC' },
        take: 50,
      })
      return {
        items: rows.map((r) => ({
          slug: r.slug,
          startedAt: iso(r.startedAt),
          finishedAt: r.finishedAt != null ? iso(r.finishedAt) : null,
          evaluationAt: iso(r.evaluationAt),
          matchCount: r.matchCount,
          newHitCount: r.newHitCount,
          status: r.status,
          errorCode: r.errorCode,
          actorSlug: r.actorUser?.slug ?? null,
        })),
      }
    },

    columns() {
      return {
        columns: MARKETING_SUPPORT_LIST_COLUMNS.map((c) => ({
          key: c.key,
          token: c.token,
          header: c.header,
          source: c.source,
          phiClass: c.phiClass,
        })),
        defaultKeys: [...MARKETING_SUPPORT_LIST_DEFAULT_COLUMN_KEYS],
      }
    },
  }
}

export type MarketingSupportListService = ReturnType<typeof createMarketingSupportListService>
