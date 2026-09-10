import type { DataSource } from 'typeorm'
import { nightKeyFromDeliveryId, type SunoFeedKind } from '@quiver/types'
import { CdrInboundDrop } from '../../../entities/CdrInboundDrop'
import { CdrInboundFile } from '../../../entities/CdrInboundFile'
import { kindsCountedTowardInProgressFeed } from '../billingRemapGate'
import { FEED_DISPATCH_KINDS, type FeedDispatchKind } from './feedImportConstants'

export type FeedCandidate = {
  file: CdrInboundFile
  drop: CdrInboundDrop
  kind: FeedDispatchKind
  nightKey: string
  windowFrom: Date
}

/**
 * Any dispatched file still importing — lease class full until consumed/gap.
 * Billing kinds are excluded while `billingIdsRemappedAt` is null so ungated
 * billing windows cannot hold the heavy lease.
 */
export async function hasInProgressFeedImport(
  dataSource: DataSource,
  sunoPracticeId: string,
  billingIdsRemappedAt?: Date | null,
): Promise<boolean> {
  const kinds = kindsCountedTowardInProgressFeed(billingIdsRemappedAt ?? null)
  if (kinds.length === 0) return false
  const n = await dataSource
    .getRepository(CdrInboundFile)
    .createQueryBuilder('f')
    .innerJoin(CdrInboundDrop, 'd', 'd.id = f.drop_id')
    .where('f.suno_practice_id = :practiceId', { practiceId: sunoPracticeId })
    .andWhere('f.kind IN (:...kinds)', { kinds })
    .andWhere('f.status = :ok', { ok: 'ok' })
    .andWhere('d.status = :ok')
    .andWhere('f.row_count >= 1')
    .andWhere('(f.import_status IS NULL OR f.import_status NOT IN (:...done))', {
      done: ['consumed', 'gap'],
    })
    .getCount()
  return n >= 1
}

export async function listFeedImportCandidates(
  dataSource: DataSource,
  sunoPracticeId: string,
): Promise<FeedCandidate[]> {
  const files = await dataSource
    .getRepository(CdrInboundFile)
    .createQueryBuilder('f')
    .innerJoinAndSelect('f.drop', 'd')
    .where('f.suno_practice_id = :practiceId', { practiceId: sunoPracticeId })
    .andWhere('f.kind IN (:...kinds)', { kinds: [...FEED_DISPATCH_KINDS] })
    .andWhere('f.status = :ok', { ok: 'ok' })
    .andWhere('d.status = :ok')
    .andWhere('(f.import_status IS NULL OR f.import_status NOT IN (:...done))', {
      done: ['consumed', 'gap'],
    })
    .getMany()

  const out: FeedCandidate[] = []
  for (const file of files) {
    const drop = file.drop
    if (drop == null || drop.deliveryId == null) continue
    if (
      !isFeedImportCandidateRow({
        kind: file.kind,
        fileStatus: file.status,
        dropStatus: drop.status,
        importStatus: file.importStatus,
      })
    ) {
      continue
    }
    const nightKey = nightKeyFromDeliveryId(drop.deliveryId)
    if (nightKey == null) continue
    out.push({
      file,
      drop,
      kind: file.kind as FeedDispatchKind,
      nightKey,
      windowFrom: new Date(`${nightKey}T00:00:00.000Z`),
    })
  }
  return out
}

export function isDispatchKind(kind: SunoFeedKind | string): kind is FeedDispatchKind {
  return (FEED_DISPATCH_KINDS as readonly string[]).includes(kind)
}

/** Parent drop + file must both be `ok`; hearing_aid never dispatches. */
export function isFeedImportCandidateRow(input: {
  kind: string
  fileStatus: string
  dropStatus: string
  importStatus: string | null | undefined
}): boolean {
  if (input.fileStatus !== 'ok' || input.dropStatus !== 'ok') return false
  if (!isDispatchKind(input.kind)) return false
  if (input.importStatus === 'consumed' || input.importStatus === 'gap') return false
  return true
}

/** Tenancy is the unique `(ehr_system, ehr_practice_id)` claim — inbound_file has no org_id. */
export function orgClaimsSunoPractice(
  org: { ehrSystem: number | null; ehrPracticeId: string | null },
  sunoPracticeId: string,
  sunoEhrSystem: number,
): boolean {
  return org.ehrSystem === sunoEhrSystem && org.ehrPracticeId === sunoPracticeId
}
