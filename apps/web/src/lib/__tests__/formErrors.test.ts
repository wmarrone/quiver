import { describe, expect, it, vi } from 'vitest'
import { createNotifyFormErrors, getFirstFormErrorPath } from '../formErrors'

vi.mock('sonner', () => ({
  toast: { error: vi.fn() },
}))

describe('getFirstFormErrorPath', () => {
  it('returns the first errored path in document order', () => {
    expect(
      getFirstFormErrorPath({
        email: { message: 'Required', type: 'required' },
        name: { message: 'Required', type: 'required' },
      }),
    ).toBe('email')
  })

  it('walks nested objects', () => {
    expect(
      getFirstFormErrorPath({
        address: {
          city: { message: 'Required', type: 'required' },
        },
      }),
    ).toBe('address.city')
  })
})

describe('createNotifyFormErrors', () => {
  it('focuses the first invalid field then toasts', async () => {
    const { toast } = await import('sonner')
    const setFocus = vi.fn()
    const onInvalid = createNotifyFormErrors({ setFocus })

    onInvalid({
      email: { message: 'Email is required', type: 'required' },
    })

    expect(setFocus).toHaveBeenCalledWith('email')
    expect(toast.error).toHaveBeenCalled()
  })
})
