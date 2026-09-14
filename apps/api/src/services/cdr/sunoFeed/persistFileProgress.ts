import type { EntityManager } from 'typeorm'
import type { SunoFeedImportStatus } from '@quiver/types'
import { CdrInboundFile } from '../../../entities/CdrInboundFile'

export async function persistFileProgress(
  manager: EntityManager,
  fileId: number,
  patch: {
    importStatus: SunoFeedImportStatus
    importCursorRow: number | null
    appliedRowCount: number
    deferredRowCount: number
    rowErrorCount: number
    unattachedRowCount: number
    importedAt?: Date | null
  },
): Promise<void> {
  await manager.getRepository(CdrInboundFile).update(fileId, {
    importStatus: patch.importStatus,
    importCursorRow: patch.importCursorRow,
    appliedRowCount: patch.appliedRowCount,
    deferredRowCount: patch.deferredRowCount,
    rowErrorCount: patch.rowErrorCount,
    unattachedRowCount: patch.unattachedRowCount,
    ...(patch.importedAt !== undefined ? { importedAt: patch.importedAt } : {}),
    ...(patch.importStatus === 'consumed' ? { reprocessRequestedAt: null } : {}),
  })
}
