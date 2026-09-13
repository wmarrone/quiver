import type { DataSource } from 'typeorm'
import { In, MoreThanOrEqual } from 'typeorm'
import {
  SUNO_INBOUND_DROP_LIST_CAP,
  SUNO_INBOUND_LIST_DAYS,
  inboundListSince,
  requireSunoEhrSystem,
  type CdrInboundDropsResponse,
  type CdrInboundPracticeFileRow,
} from '@quiver/types'
import { CdrInboundDrop } from '../../entities/CdrInboundDrop'
import { Org } from '../../entities/Org'
import { computeMissingTypeWarnings, warningLookbackStartUtc } from './sunoSplit/missingTypeWarnings'
import type { PlatformSettingsService } from '../platformSettings/PlatformSettingsService'

const SUNO_EHR_CODE = requireSunoEhrSystem().code
export { SUNO_INBOUND_LIST_DAYS }

function iso(d: Date): string {
  return d.toISOString()
}

function isoOrNull(d: Date | null): string | null {
  return d != null ? d.toISOString() : null
}

function listSince(now: Date): Date {
  return inboundListSince(now)
}

export function createCdrInboundDropService(
  dataSource: DataSource,
  platformSettings: PlatformSettingsService,
) {
  return {
    async listDrops(now: Date = new Date()): Promise<CdrInboundDropsResponse> {
      const dropRepo = dataSource.getRepository(CdrInboundDrop)
      const since = listSince(now)
      const listedCount = await dropRepo.count({
        where: { receivedAt: MoreThanOrEqual(since) },
      })
      // `take` + `relations` is a LIMIT on the joined row set (TypeORM). `truncated`
      // is still from `count()`. If a night's file fan-out ever under-returns parent
      // drops, ID-select then hydrate — do not drop the cap.
      const drops = await dropRepo.find({
        relations: { files: true },
        where: { receivedAt: MoreThanOrEqual(since) },
        order: { receivedAt: 'DESC', id: 'DESC' },
        take: SUNO_INBOUND_DROP_LIST_CAP,
      })
      const truncated = listedCount > SUNO_INBOUND_DROP_LIST_CAP

      const warningDrops = await dropRepo.find({
        select: { deliveryId: true, receivedAt: true, kind: true },
        where: {
          receivedAt: MoreThanOrEqual(warningLookbackStartUtc(now)),
          status: In(['ok', 'parked']),
        },
      })

      const practiceIds = [
        ...new Set(drops.flatMap((d) => (d.files ?? []).map((f) => f.sunoPracticeId))),
      ]
      const orgs =
        practiceIds.length === 0
          ? []
          : await dataSource.getRepository(Org).find({
              where: { ehrSystem: SUNO_EHR_CODE, ehrPracticeId: In(practiceIds) },
            })
      const orgByPractice = new Map<string, Org>()
      for (const org of orgs) {
        if (org.ehrPracticeId == null) continue
        const existing = orgByPractice.get(org.ehrPracticeId)
        if (existing == null) {
          orgByPractice.set(org.ehrPracticeId, org)
          continue
        }
        if (existing.deactivatedAt != null && org.deactivatedAt == null) {
          orgByPractice.set(org.ehrPracticeId, org)
        }
      }

      const graceHours = await platformSettings.getFileFeedMissingTypeGraceHours()
      const missingTypeWarnings = computeMissingTypeWarnings({
        drops: warningDrops.map((d) => ({
          deliveryId: d.deliveryId,
          receivedAt: d.receivedAt,
          kind: d.kind,
        })),
        now,
        graceHours,
      })

      return {
        drops: drops.map((drop) => {
          const files = [...(drop.files ?? [])].sort((a, b) =>
            a.sunoPracticeId.localeCompare(b.sunoPracticeId),
          )
          const assigned = files.reduce((n, f) => n + f.rowCount, 0)
          const countMismatch =
            drop.rowCount !== assigned + drop.rowsUnassigned + drop.rowsMalformed
          return {
            slug: drop.slug,
            sourceKey: drop.sourceKey,
            sourceVersionId: drop.sourceVersionId,
            kind: drop.kind,
            deliveryId: drop.deliveryId,
            objectBytes: Number(drop.objectBytes),
            rowCount: drop.rowCount,
            rowsUnassigned: drop.rowsUnassigned,
            rowsMalformed: drop.rowsMalformed,
            practiceCount: drop.practiceCount,
            status: drop.status,
            failureReason: drop.failureReason ?? null,
            receivedAt: iso(drop.receivedAt),
            splitFinishedAt: isoOrNull(drop.splitFinishedAt),
            countMismatch,
            files: files.map((f): CdrInboundPracticeFileRow => {
              const org = orgByPractice.get(f.sunoPracticeId)
              return {
                slug: f.slug,
                sunoPracticeId: f.sunoPracticeId,
                kind: f.kind,
                splitS3Key: f.splitS3Key,
                rowCount: f.rowCount,
                minSourceUpdatedAt: isoOrNull(f.minSourceUpdatedAt),
                maxSourceUpdatedAt: isoOrNull(f.maxSourceUpdatedAt),
                status: f.status,
                orgSlug: org?.slug ?? null,
                orgName: org?.name ?? null,
              }
            }),
          }
        }),
        missingTypeWarnings,
        truncated,
        listedCount,
      }
    },
  }
}
