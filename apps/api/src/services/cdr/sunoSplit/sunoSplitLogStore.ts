import type { DataSource } from 'typeorm'
import { In, LessThanOrEqual, MoreThanOrEqual } from 'typeorm'
import type { SunoInboundDropKind } from '@quiver/types'
import { CdrInboundDrop } from '../../../entities/CdrInboundDrop'
import { CdrInboundFile } from '../../../entities/CdrInboundFile'
import type { SunoSplitDropInsert, SunoSplitFileInsert, SunoSplitLogStore } from './sunoSplitPorts'

function dropFields(row: SunoSplitDropInsert) {
  return {
    sourceBucket: row.sourceBucket,
    sourceKey: row.sourceKey,
    sourceVersionId: row.sourceVersionId,
    sourceFingerprint: row.sourceFingerprint,
    kind: row.kind,
    deliveryId: row.deliveryId,
    objectBytes: row.objectBytes,
    rowCount: row.rowCount,
    rowsUnassigned: row.rowsUnassigned,
    rowsMalformed: row.rowsMalformed,
    practiceCount: row.practiceCount,
    status: row.status,
    failureReason: row.failureReason,
    headerLine: row.headerLine,
    headerNewline: row.headerNewline,
    receivedAt: row.receivedAt,
    splitFinishedAt: row.splitFinishedAt,
  }
}

export function createSunoSplitLogStore(dataSource: DataSource): SunoSplitLogStore {
  return {
    async findByFingerprint(fingerprint) {
      const row = await dataSource.getRepository(CdrInboundDrop).findOne({
        where: { sourceFingerprint: fingerprint },
        select: { id: true, slug: true, status: true, failureReason: true },
      })
      return row == null
        ? null
        : {
            id: row.id,
            slug: row.slug,
            status: row.status,
            failureReason: row.failureReason,
          }
    },

    async commitDrop(existingId, drop, fileRows) {
      return dataSource.transaction(async (em) => {
        const dropRepo = em.getRepository(CdrInboundDrop)
        const fileRepo = em.getRepository(CdrInboundFile)
        let saved: CdrInboundDrop
        if (existingId == null) {
          saved = await dropRepo.save(dropRepo.create(dropFields(drop)))
        } else {
          const existing = await dropRepo.findOneByOrFail({ id: existingId })
          Object.assign(existing, dropFields(drop))
          saved = await dropRepo.save(existing)
          await fileRepo.delete({ dropId: existingId })
        }
        if (fileRows.length > 0) {
          await fileRepo.save(
            fileRows.map((row: SunoSplitFileInsert) =>
              fileRepo.create({
                dropId: saved.id,
                sunoPracticeId: row.sunoPracticeId,
                kind: row.kind,
                splitS3Key: row.splitS3Key,
                rowCount: row.rowCount,
                minSourceUpdatedAt: row.minSourceUpdatedAt,
                maxSourceUpdatedAt: row.maxSourceUpdatedAt,
                status: row.status,
              }),
            ),
          )
        }
        return { id: saved.id, slug: saved.slug }
      })
    },

    async listDropsForWarnings(receivedSince: Date) {
      const rows = await dataSource.getRepository(CdrInboundDrop).find({
        select: { deliveryId: true, receivedAt: true, kind: true },
        where: {
          receivedAt: MoreThanOrEqual(receivedSince),
          status: In(['ok', 'parked']),
        },
      })
      return rows.map((r) => ({
        deliveryId: r.deliveryId,
        receivedAt: r.receivedAt,
        kind: r.kind as SunoInboundDropKind,
      }))
    },

    async listStaleIncompleteDrops(receivedBefore: Date) {
      const rows = await dataSource.getRepository(CdrInboundDrop).find({
        select: { sourceKey: true, receivedAt: true },
        where: {
          receivedAt: LessThanOrEqual(receivedBefore),
          status: 'failed',
          failureReason: 'incomplete',
        },
      })
      return rows.map((r) => ({
        sourceKey: r.sourceKey,
        receivedAt: r.receivedAt,
      }))
    },
  }
}
