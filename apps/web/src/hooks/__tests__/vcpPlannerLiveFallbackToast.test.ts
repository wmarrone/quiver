import { describe, expect, it, vi, beforeEach } from 'vitest'
import {
  toastLiveFallbackIfNeeded,
  VCP_PLANNER_LIVE_FALLBACK_TOAST_ID,
} from '@/hooks/vcpPlannerLiveFallbackToast'

vi.mock('sonner', () => ({
  toast: {
    warning: vi.fn(),
  },
}))

import { toast } from 'sonner'

describe('toastLiveFallbackIfNeeded', () => {
  beforeEach(() => {
    vi.mocked(toast.warning).mockClear()
  })

  it('toasts once with a stable id when source is live', () => {
    toastLiveFallbackIfNeeded('live')
    toastLiveFallbackIfNeeded('live')

    expect(toast.warning).toHaveBeenCalledTimes(2)
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining('slower live calculation'), {
      id: VCP_PLANNER_LIVE_FALLBACK_TOAST_ID,
    })
  })

  it('does not toast for snapshot or absent source', () => {
    toastLiveFallbackIfNeeded('snapshot')
    toastLiveFallbackIfNeeded(undefined)
    expect(toast.warning).not.toHaveBeenCalled()
  })
})
