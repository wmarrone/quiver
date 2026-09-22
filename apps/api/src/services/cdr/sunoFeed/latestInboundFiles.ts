import type { DataSource } from 'typeorm'
import {
  nightKeyFromDeliveryId,
  requireSunoEhrSystem,
  SUNO_FEED_KINDS,
  type OrgEhrPipelineFile,
  type OrgEhrPipelineFileWait,
  type OrgEhrPipelineResponse,
  type SunoFeedKind,
} from '@quiver/types'
import { CdrInboundFile } from '../../../entities/CdrInboundFile'
import { shouldSkipSaleItemHarvest } from '../billingRemapGate'
import { parentFileWait } from '../ingestGraph'
import { parentKindFor } from './feedParentKind'
import { importStatusToSynthetic } from './importStatusMap'

const SUNO_CODE = requireSunoEhrSystem().code
const FEED_KIND_SET = new Set<string>(SUNO_FEED_KINDS)

export type LatestInboundFileRow = {
  file: CdrInboundFile
  nightKey: string | null
}

/**
 * Latest inbound file per SUNO_FEED_KIND for this practice. One query that
 * returns at most one row per kind (MAX(created_at), then MAX(id) on a tie).
 * Uses IX_cdr_inbound_file_practice_kind — do not getMany() the 90-day history.
 */
export async function listLatestInboundFilesByKind(
  dataSource: DataSource,
  sunoPracticeId: string,
): Promise<LatestInboundFileRow[]> {
  const repo = dataSource.getRepository(CdrInboundFile)
  const kinds = [...SUNO_FEED_KINDS]
  const newestCreated = repo
    .createQueryBuilder('grouped')
    .select('grouped.kind', 'kind')
    .addSelect('MAX(grouped.created_at)', 'max_created')
    .where('grouped.suno_practice_id = :practiceId')
    .andWhere('grouped.kind IN (:...kinds)')
    .groupBy('grouped.kind')
  const latestIds = repo
    .createQueryBuilder('picked')
    .select('MAX(picked.id)')
    .innerJoin(
      `(${newestCreated.getQuery()})`,
      'latest',
      'latest.kind = picked.kind AND latest.max_created = picked.created_at',
    )
    .where('picked.suno_practice_id = :practiceId')
    .groupBy('picked.kind')

  const files = await repo
    .createQueryBuilder('f')
    .innerJoinAndSelect('f.drop', 'd')
    .where(`f.id IN (${latestIds.getQuery()})`)
    .setParameters({ practiceId: sunoPracticeId, kinds })
    .getMany()

  const byKind = new Map<string, CdrInboundFile>()
  for (const file of files) {
    if (FEED_KIND_SET.has(file.kind)) byKind.set(file.kind, file)
  }

  const rows: LatestInboundFileRow[] = []
  for (const kind of SUNO_FEED_KINDS) {
    const file = byKind.get(kind)
    if (file == null) continue
    const nightKey =
      file.drop?.deliveryId != null ? nightKeyFromDeliveryId(file.drop.deliveryId) : null
    rows.push({ file, nightKey })
  }
  return rows
}

export type PipelineWaitContext = {
  patientCsvImportedAt?: Date | null
  billingIdsRemappedAt?: Date | null
  hasBillingFacts?: boolean
  importStatus?: string | null
}

export function pipelineWaitFromLatestRows(
  kind: string,
  nightKey: string | null,
  latestByKind: ReadonlyMap<string, LatestInboundFileRow>,
  ctx?: PipelineWaitContext,
): OrgEhrPipelineFileWait | null {
  if (kind === 'hearing_aid' && ctx != null) {
    if (ctx.importStatus === 'consumed' || ctx.importStatus === 'gap') return null
    if (ctx.patientCsvImportedAt == null) return 'patient_gate_closed'
    if (
      shouldSkipSaleItemHarvest({
        billingIdsRemappedAt: ctx.billingIdsRemappedAt,
        hasBillingFacts: ctx.hasBillingFacts === true,
      })
    ) {
      return 'billing_remap_pending'
    }
    return null
  }
  const parentKind = parentKindFor(kind)
  if (parentKind == null || nightKey == null) return null
  const parent = latestByKind.get(parentKind)
  if (parent == null || parent.nightKey !== nightKey) return null
  const parentStatus = importStatusToSynthetic(parent.file.importStatus)
  return parentFileWait(parentStatus) === 'wait' ? 'parent_not_consumed' : null
}

function toPipelineFile(
  row: LatestInboundFileRow,
  latestByKind: ReadonlyMap<string, LatestInboundFileRow>,
  ctx: PipelineWaitContext,
): OrgEhrPipelineFile {
  const { file, nightKey } = row
  return {
    slug: file.slug,
    kind: file.kind as SunoFeedKind,
    status: file.status,
    dropStatus: file.drop?.status ?? null,
    importStatus: file.importStatus,
    rowCount: file.rowCount,
    appliedRowCount: file.appliedRowCount,
    deferredRowCount: file.deferredRowCount,
    rowErrorCount: file.rowErrorCount,
    unattachedRowCount: file.unattachedRowCount ?? null,
    importCursorRow: file.importCursorRow ?? null,
    minSourceUpdatedAt: file.minSourceUpdatedAt?.toISOString() ?? null,
    maxSourceUpdatedAt: file.maxSourceUpdatedAt?.toISOString() ?? null,
    importedAt: file.importedAt?.toISOString() ?? null,
    wait: pipelineWaitFromLatestRows(file.kind, nightKey, latestByKind, {
      ...ctx,
      importStatus: file.importStatus,
    }),
  }
}

export async function loadOrgEhrPipeline(
  dataSource: DataSource,
  org: { ehrPracticeId: string | null; ehrSystem: number | null } | undefined,
  ctx: PipelineWaitContext = {},
): Promise<OrgEhrPipelineResponse> {
  if (org == null || org.ehrPracticeId == null || org.ehrSystem !== SUNO_CODE) {
    return { files: [] }
  }
  try {
    const rows = await listLatestInboundFilesByKind(dataSource, org.ehrPracticeId)
    const latestByKind = new Map(rows.map((row) => [row.file.kind, row]))
    return { files: rows.map((row) => toPipelineFile(row, latestByKind, ctx)) }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'inbound file read failed'
    console.error('[org-ehr-pipeline] inbound file read failed', message)
    return { files: [], error: 'Could not load practice files' }
  }
}
