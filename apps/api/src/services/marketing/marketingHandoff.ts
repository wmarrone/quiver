import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { IsNull } from 'typeorm'
import type { DataSource, EntityManager } from 'typeorm'
import {
  generateSlug,
  isMarketingSupportListColumnKey,
  type MarketingSupportListColumnKey,
  type MarketingSupportListDeliveryListResponse,
  type MarketingSupportListDownloadIssueResponse,
  type MarketingSupportListDownloadListResponse,
  type MarketingSupportListWebhookSendResponse,
} from '@quiver/types'
import { MarketingSupportList } from '../../entities/MarketingSupportList'
import { MarketingSupportListDelivery } from '../../entities/MarketingSupportListDelivery'
import { MarketingSupportListDownloadGrant } from '../../entities/MarketingSupportListDownloadGrant'
import { MarketingSupportListMembership } from '../../entities/MarketingSupportListMembership'
import type { EncryptedFieldService } from '../crypto/EncryptedFieldService'
import { isFeatureEnabledForOrg } from '../featureAccess/isFeatureEnabledForOrg'
import { buildCsv, hydrateTemplate, UnknownTemplateTokenError } from './columnValues.js'
import type { CandidateGraph, MatchTrigger } from './candidateGraph.js'
import { loadCandidateGraphsForPatientIds } from './loadCandidateGraphs.js'
import {
  assertHeaderName,
  assertPublicHttpsUrl,
  sendPartnerRequest,
  WEBHOOK_BATCH_BUDGET_MS,
  WEBHOOK_BATCH_MAX_CALLS,
  WEBHOOK_CALL_TIMEOUT_MS,
} from './webhookDestination.js'

const HEADER_PURPOSE = 'marketing_support_list.webhook_header' as const
const OTP_TTL_MS = 72 * 60 * 60 * 1000
const OTP_MAX_TTL_MS = 7 * 24 * 60 * 60 * 1000

export class MarketingHandoffError extends Error {
  readonly code: string
  constructor(code: string) {
    super(code)
    this.name = 'MarketingHandoffError'
    this.code = code
  }
}

type StoredHeader = { name: string; ciphertext: string }

function parseHeaders(raw: string | null): StoredHeader[] {
  if (raw == null || raw.length === 0) return []
  const parsed = JSON.parse(raw) as unknown
  if (!Array.isArray(parsed)) return []
  return parsed.filter(
    (row): row is StoredHeader =>
      row != null &&
      typeof row === 'object' &&
      typeof (row as StoredHeader).name === 'string' &&
      typeof (row as StoredHeader).ciphertext === 'string',
  )
}

function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

function tokensEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8')
  const right = Buffer.from(b, 'utf8')
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

async function requireList(
  dataSource: DataSource,
  orgId: number,
  slug: string,
): Promise<MarketingSupportList> {
  const list = await dataSource.getRepository(MarketingSupportList).findOne({
    where: { orgId, slug, deactivatedAt: IsNull() },
  })
  if (list == null) throw new MarketingHandoffError('not_found')
  return list
}

function triggerFor(membership: MarketingSupportListMembership): MatchTrigger {
  if (membership.triggeringVisitId != null) {
    return {
      arm: 'visit',
      visitId: String(membership.triggeringVisitId),
      triggerKey: membership.triggerKey,
    }
  }
  return {
    arm: 'device',
    deviceId: membership.triggeringDeviceId ?? 0,
    triggerKey: membership.triggerKey,
  }
}

export function createMarketingHandoff(
  dataSource: DataSource,
  encryptedFields: EncryptedFieldService,
) {
  const lists = dataSource.getRepository(MarketingSupportList)
  const memberships = dataSource.getRepository(MarketingSupportListMembership)
  const deliveries = dataSource.getRepository(MarketingSupportListDelivery)
  const grants = dataSource.getRepository(MarketingSupportListDownloadGrant)

  async function recordDelivery(
    orgId: number,
    listId: number,
    kind: 'csv' | 'webhook' | 'otp',
    status: 'completed' | 'failed' | 'issued',
    rowCount: number,
    errorCode: string | null,
  ): Promise<void> {
    await deliveries.save(
      deliveries.create({
        slug: generateSlug(),
        orgId,
        listId,
        kind,
        status,
        rowCount,
        errorCode,
      }),
    )
  }

  return {
    async saveWebhook(
      list: MarketingSupportList,
      body: {
        url: string
        method: 'GET' | 'POST'
        template: string
        headers: Array<{ name: string; value?: string }>
      } | null,
    ): Promise<void> {
      if (body == null) {
        list.webhookUrl = null
        list.webhookMethod = null
        list.webhookTemplate = null
        list.webhookHeadersJson = null
        return
      }
      await assertPublicHttpsUrl(body.url)
      const existing = parseHeaders(list.webhookHeadersJson)
      const next: StoredHeader[] = []
      for (const header of body.headers) {
        const name = header.name.trim()
        if (name.length === 0) continue
        assertHeaderName(name)
        const lower = name.toLowerCase()
        if (header.value != null && header.value.length > 0) {
          const ciphertext = await encryptedFields.encrypt(header.value, {
            purpose: HEADER_PURPOSE,
            subject: list.slug,
          })
          next.push({ name, ciphertext })
        } else {
          const kept = existing.find((row) => row.name.toLowerCase() === lower)
          if (kept != null) next.push({ name, ciphertext: kept.ciphertext })
        }
      }
      list.webhookUrl = body.url
      list.webhookMethod = body.method
      list.webhookTemplate = body.template
      list.webhookHeadersJson = JSON.stringify(next)
    },

    async reencryptHeaders(
      source: MarketingSupportList,
      targetSlug: string,
    ): Promise<string | null> {
      const rows = parseHeaders(source.webhookHeadersJson)
      if (rows.length === 0) return source.webhookHeadersJson
      const next: StoredHeader[] = []
      for (const row of rows) {
        const plain = await encryptedFields.decrypt(row.ciphertext, {
          purpose: HEADER_PURPOSE,
          subject: source.slug,
        })
        const ciphertext = await encryptedFields.encrypt(plain, {
          purpose: HEADER_PURPOSE,
          subject: targetSlug,
        })
        next.push({ name: row.name, ciphertext })
      }
      return JSON.stringify(next)
    },

    async sendWebhook(args: {
      orgId: number
      slug: string
      memberSlugs?: string[]
      partnerFetch?: typeof fetch
    }): Promise<
      MarketingSupportListWebhookSendResponse & {
        outcomes: Array<{ memberSlug: string; statusCode: number | null }>
      }
    > {
      const list = await requireList(dataSource, args.orgId, args.slug)
      if (list.status === 'paused') throw new MarketingHandoffError('paused')
      if (list.webhookUrl == null || list.webhookMethod == null) {
        throw new MarketingHandoffError('webhook_unconfigured')
      }
      const destination = await assertPublicHttpsUrl(list.webhookUrl)
      const columnKeys = (Array.isArray(list.columnSelectionJson) ? list.columnSelectionJson : [])
        .filter((key): key is MarketingSupportListColumnKey =>
          typeof key === 'string' && isMarketingSupportListColumnKey(key),
        )
      const live = await memberships.find({
        where: { orgId: args.orgId, listId: list.id, deactivatedAt: IsNull(), activatedAt: IsNull() },
      })
      const selected =
        args.memberSlugs != null
          ? live.filter((row) => args.memberSlugs!.includes(row.slug))
          : live
      const stored = parseHeaders(list.webhookHeadersJson)
      const headerPlain = new Map<string, string>()
      for (const row of stored) {
        headerPlain.set(
          row.name,
          await encryptedFields.decrypt(row.ciphertext, {
            purpose: HEADER_PURPOSE,
            subject: list.slug,
          }),
        )
      }

      let sent = 0
      let failed = 0
      const outcomes: Array<{ memberSlug: string; statusCode: number | null }> = []
      const started = Date.now()
      let index = 0
      const partnerCall = {
        pinnedAddress: destination.pinnedAddress,
        fetchImpl: args.partnerFetch,
      }
      while (index < selected.length) {
        const elapsed = Date.now() - started
        if (elapsed + WEBHOOK_CALL_TIMEOUT_MS > WEBHOOK_BATCH_BUDGET_MS) break
        const room = Math.min(
          WEBHOOK_BATCH_MAX_CALLS,
          Math.floor((WEBHOOK_BATCH_BUDGET_MS - elapsed) / WEBHOOK_CALL_TIMEOUT_MS),
        )
        if (room < 1) break
        const take = selected.slice(index, index + room)
        const graphs = await loadCandidateGraphsForPatientIds(
          dataSource,
          args.orgId,
          list.id,
          take.map((row) => row.patientId),
        )
        const byPatient = new Map(graphs.map((g) => [g.patient.id, g]))
        for (const member of take) {
          if (Date.now() - started + WEBHOOK_CALL_TIMEOUT_MS > WEBHOOK_BATCH_BUDGET_MS) break
          index += 1
          const graph = byPatient.get(member.patientId)
          if (graph == null) {
            failed += 1
            outcomes.push({ memberSlug: member.slug, statusCode: null })
            continue
          }
          const trigger = triggerFor(member)
          let body = ''
          let headers: Record<string, string> = {}
          try {
            const mapValue =
              list.webhookMethod === 'GET' ? encodeURIComponent : (value: string) => value
            body = hydrateTemplate(list.webhookTemplate ?? '', columnKeys, graph, trigger, mapValue)
            headers = {}
            for (const [name, value] of headerPlain) {
              headers[name] = hydrateTemplate(value, columnKeys, graph, trigger)
            }
          } catch (err) {
            failed += 1
            outcomes.push({ memberSlug: member.slug, statusCode: null })
            if (!(err instanceof UnknownTemplateTokenError)) throw err
            continue
          }
          const requestUrl =
            list.webhookMethod === 'GET'
              ? `${destination.origin}${destination.pathname}${destination.search}?${body}`
              : destination.toString()
          let status = 0
          try {
            const first = await sendPartnerRequest(
              requestUrl,
              { method: list.webhookMethod, headers, body },
              partnerCall,
            )
            status = first.status
            if (status === 429 || status >= 500) {
              const second = await sendPartnerRequest(
                requestUrl,
                { method: list.webhookMethod, headers, body },
                partnerCall,
              )
              status = second.status
            }
          } catch {
            status = 0
          }
          outcomes.push({ memberSlug: member.slug, statusCode: status > 0 ? status : null })
          if (status >= 200 && status < 300) {
            if (member.activatedAt == null) {
              member.activatedAt = new Date()
              member.activationChannel = 'webhook'
              await memberships.save(member)
            }
            sent += 1
          } else {
            failed += 1
          }
        }
      }
      const remaining = Math.max(0, selected.length - sent - failed)
      await recordDelivery(
        args.orgId,
        list.id,
        'webhook',
        failed > 0 && sent === 0 ? 'failed' : 'completed',
        sent,
        failed > 0 ? 'partial_or_failed' : null,
      )
      return { sent, failed, remaining, outcomes }
    },

    async previewPayload(args: {
      orgId: number
      template: string
      columnKeys: MarketingSupportListColumnKey[]
      graph: CandidateGraph
      trigger: MatchTrigger
    }): Promise<string> {
      return hydrateTemplate(args.template, args.columnKeys, args.graph, args.trigger)
    },

    async listDeliveries(
      orgId: number,
      slug: string,
    ): Promise<MarketingSupportListDeliveryListResponse> {
      const list = await requireList(dataSource, orgId, slug)
      const rows = await deliveries.find({
        where: { orgId, listId: list.id },
        order: { createdAt: 'DESC' },
        take: 50,
      })
      return {
        items: rows.map((row) => ({
          slug: row.slug,
          kind: row.kind,
          status: row.status,
          rowCount: row.rowCount,
          errorCode: row.errorCode,
          createdAt: row.createdAt.toISOString(),
        })),
      }
    },

    async recordCsvDownload(orgId: number, slug: string, rowCount: number): Promise<void> {
      const list = await requireList(dataSource, orgId, slug)
      await recordDelivery(orgId, list.id, 'csv', 'completed', rowCount, null)
    },

    async issueDownload(args: {
      orgId: number
      slug: string
      userId: number
    }): Promise<MarketingSupportListDownloadIssueResponse> {
      const list = await requireList(dataSource, args.orgId, args.slug)
      if (list.status === 'paused') throw new MarketingHandoffError('paused')
      const live = await memberships.find({
        where: {
          orgId: args.orgId,
          listId: list.id,
          deactivatedAt: IsNull(),
          activatedAt: IsNull(),
        },
      })
      if (live.length === 0) throw new MarketingHandoffError('nothing_to_issue')
      const token = randomBytes(32).toString('base64url')
      const expiresAt = new Date(Date.now() + Math.min(OTP_TTL_MS, OTP_MAX_TTL_MS))
      const columnKeys = (Array.isArray(list.columnSelectionJson) ? list.columnSelectionJson : [])
        .filter((key): key is string => typeof key === 'string')
      const saved = await grants.save(
        grants.create({
          slug: generateSlug(),
          orgId: args.orgId,
          listId: list.id,
          tokenHash: hashToken(token),
          expiresAt,
          redeemedAt: null,
          revokedAt: null,
          memberSlugsJson: live.map((row) => row.slug),
          columnKeysJson: columnKeys,
          createdByUserId: args.userId,
        }),
      )
      await recordDelivery(args.orgId, list.id, 'otp', 'issued', live.length, null)
      return { slug: saved.slug, expiresAt: expiresAt.toISOString(), token }
    },

    async listDownloads(
      orgId: number,
      slug: string,
    ): Promise<MarketingSupportListDownloadListResponse> {
      const list = await requireList(dataSource, orgId, slug)
      const rows = await grants.find({
        where: { orgId, listId: list.id },
        order: { createdAt: 'DESC' },
        take: 20,
      })
      return {
        items: rows.map((row) => ({
          slug: row.slug,
          expiresAt: row.expiresAt.toISOString(),
          redeemedAt: row.redeemedAt != null ? row.redeemedAt.toISOString() : null,
          revokedAt: row.revokedAt != null ? row.revokedAt.toISOString() : null,
          memberCount: row.memberSlugsJson.length,
        })),
      }
    },

    async revokeDownload(orgId: number, listSlug: string, grantSlug: string): Promise<void> {
      const list = await requireList(dataSource, orgId, listSlug)
      const grant = await grants.findOne({ where: { orgId, listId: list.id, slug: grantSlug } })
      if (grant == null) throw new MarketingHandoffError('not_found')
      if (grant.redeemedAt == null && grant.revokedAt == null) {
        grant.revokedAt = new Date()
        await grants.save(grant)
      }
    },

    async redeemDownload(token: string): Promise<{
      csv: string
      filename: string
      orgId: number
      grantId: number
      grantSlug: string
      rowCount: number
    }> {
      const tokenHash = hashToken(token)
      const grant = await grants.findOne({ where: { tokenHash } })
      if (grant == null || !tokensEqual(grant.tokenHash, tokenHash)) {
        throw new MarketingHandoffError('not_found')
      }
      const enabled = await isFeatureEnabledForOrg(
        dataSource,
        grant.orgId,
        'marketing.support_lists',
      )
      if (!enabled) throw new MarketingHandoffError('flag_off')
      const list = await lists.findOne({
        where: { id: grant.listId, orgId: grant.orgId, deactivatedAt: IsNull() },
      })
      if (list == null || list.status === 'paused') throw new MarketingHandoffError('paused')
      if (grant.revokedAt != null) throw new MarketingHandoffError('revoked')
      if (grant.redeemedAt != null) throw new MarketingHandoffError('replay')
      if (grant.expiresAt.getTime() <= Date.now()) throw new MarketingHandoffError('expired')

      return dataSource.transaction(async (manager: EntityManager) => {
        const locked = await manager.findOne(MarketingSupportListDownloadGrant, {
          where: { id: grant.id },
          lock: { mode: 'pessimistic_write' },
        })
        if (
          locked == null ||
          locked.redeemedAt != null ||
          locked.revokedAt != null ||
          locked.expiresAt.getTime() <= Date.now()
        ) {
          throw new MarketingHandoffError('replay')
        }
        const rows = await manager.find(MarketingSupportListMembership, {
          where: { orgId: locked.orgId, listId: locked.listId, deactivatedAt: IsNull() },
        })
        const wanted = new Set(locked.memberSlugsJson)
        const members = rows.filter((row) => wanted.has(row.slug))
        if (members.length !== wanted.size) {
          throw new MarketingHandoffError('incomplete')
        }
        const graphs = await loadCandidateGraphsForPatientIds(
          dataSource,
          locked.orgId,
          locked.listId,
          members.map((row) => row.patientId),
        )
        const byPatient = new Map(graphs.map((g) => [g.patient.id, g]))
        const columnKeys = locked.columnKeysJson.filter((key): key is MarketingSupportListColumnKey =>
          isMarketingSupportListColumnKey(key),
        )
        const csvRows: Array<{ graph: CandidateGraph; trigger: MatchTrigger }> = []
        for (const member of members) {
          const graph = byPatient.get(member.patientId)
          if (graph == null) throw new MarketingHandoffError('incomplete')
          csvRows.push({ graph, trigger: triggerFor(member) })
        }
        const now = new Date()
        for (const member of members) {
          if (member.activatedAt == null) {
            member.activatedAt = now
            member.activationChannel = 'otp'
            await manager.save(member)
          }
        }
        locked.redeemedAt = now
        await manager.save(locked)
        await manager.save(
          manager.create(MarketingSupportListDelivery, {
            slug: generateSlug(),
            orgId: locked.orgId,
            listId: locked.listId,
            kind: 'otp',
            status: 'completed',
            rowCount: csvRows.length,
            errorCode: null,
          }),
        )
        return {
          csv: buildCsv(columnKeys, csvRows),
          filename: `${list.slug}.download.csv`,
          orgId: locked.orgId,
          grantId: locked.id,
          grantSlug: locked.slug,
          rowCount: csvRows.length,
        }
      })
    },
  }
}

export type MarketingHandoff = ReturnType<typeof createMarketingHandoff>
