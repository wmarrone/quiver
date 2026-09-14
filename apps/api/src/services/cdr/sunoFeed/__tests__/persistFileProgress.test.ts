import { describe, expect, it, vi } from 'vitest'
import { persistFileProgress } from '../persistFileProgress'

describe('persistFileProgress', () => {
  it('clears reprocessRequestedAt when the file reaches consumed', async () => {
    const update = vi.fn(async () => ({ affected: 1 }))
    const manager = {
      getRepository: () => ({ update }),
    }
    await persistFileProgress(manager as never, 9, {
      importStatus: 'consumed',
      importCursorRow: null,
      appliedRowCount: 1,
      deferredRowCount: 0,
      rowErrorCount: 0,
      unattachedRowCount: 0,
    })
    expect(update).toHaveBeenCalledWith(
      9,
      expect.objectContaining({
        importStatus: 'consumed',
        reprocessRequestedAt: null,
      }),
    )
  })

  it('does not clear reprocessRequestedAt while still importing', async () => {
    const update = vi.fn(async () => ({ affected: 1 }))
    const manager = {
      getRepository: () => ({ update }),
    }
    await persistFileProgress(manager as never, 9, {
      importStatus: 'importing',
      importCursorRow: 4,
      appliedRowCount: 5,
      deferredRowCount: 0,
      rowErrorCount: 0,
      unattachedRowCount: 0,
    })
    expect(update).toHaveBeenCalledWith(
      9,
      expect.objectContaining({ importStatus: 'importing' }),
    )
    expect(update).not.toHaveBeenCalledWith(
      9,
      expect.objectContaining({ reprocessRequestedAt: expect.anything() }),
    )
  })
})
