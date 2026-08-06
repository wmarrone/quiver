import { describe, expect, it } from 'vitest'
import { canSubmitGuestVerify } from '../guestVerifySubmit.js'

describe('canSubmitGuestVerify', () => {
  it('requires an OTP attempt before email_otp submit', () => {
    expect(
      canSubmitGuestVerify({
        policy: 'email_otp',
        otpAttemptId: null,
        otpCode: '123456',
        dob: '',
        phoneLastFour: '',
      }),
    ).toBe(false)
    expect(
      canSubmitGuestVerify({
        policy: 'email_otp',
        otpAttemptId: 'att-1',
        otpCode: '123456',
        dob: '',
        phoneLastFour: '',
      }),
    ).toBe(true)
  })

  it('requires dob and 4-digit phone for knowledge', () => {
    expect(
      canSubmitGuestVerify({
        policy: 'knowledge',
        otpAttemptId: null,
        otpCode: '',
        dob: '1990-01-01',
        phoneLastFour: '12',
      }),
    ).toBe(false)
    expect(
      canSubmitGuestVerify({
        policy: 'knowledge',
        otpAttemptId: null,
        otpCode: '',
        dob: '1990-01-01',
        phoneLastFour: '1234',
      }),
    ).toBe(true)
  })
})
