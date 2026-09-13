import { IsNull } from 'typeorm'
import type { DataSource } from 'typeorm'
import {
  requireSunoEhrSystem,
  type SageExportAllowlistEntry as SageExportAllowlistEntryDto,
  type SageExportAllowlistResponse,
  type SageExportPublishListResponse,
} from '@quiver/types'
import { Org } from '../../../entities/Org'
import { SageExportAllowlistEntry } from '../../../entities/SageExportAllowlistEntry'
import { SageExportPublish } from '../../../entities/SageExportPublish'

const SUNO_EHR_CODE = requireSunoEhrSystem().code

export function publishableForOrg(
  org: Pick<Org, 'ehrSystem' | 'ehrPracticeId'>,
  practiceClaimCounts: ReadonlyMap<string, number>,
): { ehrPracticeId: string | null; publishable: boolean } {
  if (org.ehrSystem !== SUNO_EHR_CODE || org.ehrPracticeId == null || org.ehrPracticeId.length === 0) {
    return { ehrPracticeId: org.ehrPracticeId, publishable: false }
  }
  const claims = practiceClaimCounts.get(org.ehrPracticeId) ?? 0
  return { ehrPracticeId: org.ehrPracticeId, publishable: claims === 1 }
}

async function sunoPracticeClaimCounts(dataSource: DataSource): Promise<Map<string, number>> {
  const orgs = await dataSource.getRepository(Org).find({
    where: { ehrSystem: SUNO_EHR_CODE },
    select: { id: true, ehrPracticeId: true },
  })
  const counts = new Map<string, number>()
  for (const org of orgs) {
    if (org.ehrPracticeId == null || org.ehrPracticeId.length === 0) continue
    counts.set(org.ehrPracticeId, (counts.get(org.ehrPracticeId) ?? 0) + 1)
  }
  return counts
}

export function allowlistEntriesForOrgs(
  orgs: Array<Pick<Org, 'slug' | 'name' | 'ehrSystem' | 'ehrPracticeId'>>,
  claims: ReadonlyMap<string, number>,
): SageExportAllowlistEntryDto[] {
  const entries: SageExportAllowlistEntryDto[] = orgs.map((org) => {
    const { ehrPracticeId, publishable } = publishableForOrg(org, claims)
    return {
      orgSlug: org.slug,
      orgName: org.name,
      ehrPracticeId,
      publishable,
    }
  })
  entries.sort((a, b) => a.orgSlug.localeCompare(b.orgSlug))
  return entries
}

async function toResponse(
  dataSource: DataSource,
  rows: SageExportAllowlistEntry[],
): Promise<SageExportAllowlistResponse> {
  const orgIds = rows.map((r) => r.orgId)
  const orgs =
    orgIds.length === 0
      ? []
      : await dataSource.getRepository(Org).find({
          where: orgIds.map((id) => ({ id })),
        })
  const orgById = new Map(orgs.map((o) => [o.id, o]))
  const claims = await sunoPracticeClaimCounts(dataSource)
  const ordered: Org[] = []
  for (const row of rows) {
    const org = orgById.get(row.orgId)
    if (org == null) continue
    ordered.push(org)
  }
  return { entries: allowlistEntriesForOrgs(ordered, claims) }
}

export function createSageExportAllowlistService(dataSource: DataSource) {
  const entryRepo = dataSource.getRepository(SageExportAllowlistEntry)
  const publishRepo = dataSource.getRepository(SageExportPublish)

  return {
    async list(): Promise<SageExportAllowlistResponse> {
      const rows = await entryRepo.find({
        where: { deletedAt: IsNull() },
        order: { id: 'ASC' },
      })
      return toResponse(dataSource, rows)
    },

    async replace(orgSlugs: string[], createdByUserId: number): Promise<SageExportAllowlistResponse> {
      const uniqueSlugs = [...new Set(orgSlugs.map((s) => s.trim()).filter((s) => s.length > 0))]
      const orgs =
        uniqueSlugs.length === 0
          ? []
          : await dataSource.getRepository(Org).find({
              where: uniqueSlugs.map((slug) => ({ slug })),
            })
      const found = new Set(orgs.map((o) => o.slug))
      const missing = uniqueSlugs.filter((s) => !found.has(s))
      if (missing.length > 0) {
        const err = new Error(`unknown org slugs: ${missing.join(', ')}`)
        err.name = 'SageAllowlistUnknownSlug'
        throw err
      }

      await dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(SageExportAllowlistEntry)
        const existing = await repo.find()
        const wantedIds = new Set(orgs.map((o) => o.id))
        const now = new Date()
        for (const row of existing) {
          if (wantedIds.has(row.orgId)) {
            if (row.deletedAt != null) {
              row.deletedAt = null
              await repo.save(row)
            }
            continue
          }
          if (row.deletedAt == null) {
            row.deletedAt = now
            await repo.save(row)
          }
        }
        const existingOrgIds = new Set(existing.map((r) => r.orgId))
        for (const org of orgs) {
          if (existingOrgIds.has(org.id)) continue
          await repo.save(
            repo.create({
              orgId: org.id,
              createdByUserId,
              deletedAt: null,
            }),
          )
        }
      })

      const claims = await sunoPracticeClaimCounts(dataSource)
      return { entries: allowlistEntriesForOrgs(orgs, claims) }
    },

    async listPublishes(limit = 40): Promise<SageExportPublishListResponse> {
      const rows = await publishRepo.find({
        order: { publishedAt: 'DESC', id: 'DESC' },
        take: limit,
      })
      return {
        publishes: rows.map((r) => ({
          slug: r.slug,
          nightKey: r.nightKey,
          kind: r.kind,
          outboundKey: r.outboundKey,
          sourceFingerprint: r.sourceFingerprint,
          rowCount: r.rowCount,
          publishedAt: r.publishedAt.toISOString(),
          status: r.status,
        })),
      }
    },
  }
}
