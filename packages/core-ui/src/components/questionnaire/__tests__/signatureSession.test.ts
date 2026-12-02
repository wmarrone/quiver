import { renderHook, act } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  kioskSessionEnded,
  markKioskSessionEnded,
  resetKioskSessionEnded,
} from '../kioskSession.js'
import { answersAfterDocumentChange, signatureSeen } from '../signatureSession.js'
import { useKioskHistoryGuard, useKioskIdle } from '../useKioskIdle.js'

describe('signature and kiosk session helpers', () => {
  afterEach(() => {
    vi.useRealTimers()
    resetKioskSessionEnded()
  })

  it('clears the signature answer and leaves other answers intact on document change', () => {
    const next = answersAfterDocumentChange(
      { legal_name: 'Ada', sign: { accepted: true, typedName: 'Ada' } },
      ['sign'],
    )
    expect(next.sign).toBeUndefined()
    expect(next.legal_name).toBe('Ada')
  })

  it('builds signatureSeen from the reloaded documents', () => {
    expect(
      signatureSeen({
        sign: { treatment: { versionNumber: 2, contentHash: 'abc' } },
      }),
    ).toEqual({ treatment: { version: 2, contentHash: 'abc' } })
  })

  it('fires onIdle after the timeout and resets on user input', () => {
    vi.useFakeTimers()
    const onIdle = vi.fn()
    renderHook(() => useKioskIdle(true, onIdle, 1_000))

    act(() => {
      vi.advanceTimersByTime(800)
    })
    expect(onIdle).not.toHaveBeenCalled()

    act(() => {
      window.dispatchEvent(new Event('keydown'))
      vi.advanceTimersByTime(800)
    })
    expect(onIdle).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(250)
    })
    expect(onIdle).toHaveBeenCalledTimes(1)
  })

  it('redirects popstate back to ended once the kiosk session ends', () => {
    const onStayEnded = vi.fn()
    window.history.replaceState({}, '', '/g/demo-slug/items/1')
    renderHook(() => useKioskHistoryGuard(onStayEnded))

    markKioskSessionEnded()
    expect(kioskSessionEnded()).toBe(true)
    window.dispatchEvent(new Event('popstate'))
    expect(onStayEnded).toHaveBeenCalledWith('demo-slug')
  })
})
