import { useState } from 'react'
import { canSubmitGuestVerify, type WorkflowVerificationPolicy } from '@quiver/types'
import { Alert, AlertDescription } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Field, FieldLabel } from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { guestApi } from './guestApi'

function needsEmailOtp(policy: WorkflowVerificationPolicy): boolean {
  return policy === 'email_otp' || policy === 'knowledge_and_otp'
}

function needsKnowledge(policy: WorkflowVerificationPolicy): boolean {
  return policy === 'knowledge' || policy === 'knowledge_and_otp'
}

export function GuestVerifyForm({
  policy,
  onVerified,
}: {
  policy: WorkflowVerificationPolicy
  onVerified: () => void
}) {
  const [otpAttemptId, setOtpAttemptId] = useState<string | null>(null)
  const [otpCode, setOtpCode] = useState('')
  const [devCode, setDevCode] = useState<string | null>(null)
  const [dob, setDob] = useState('')
  const [phoneLastFour, setPhoneLastFour] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const showOtp = needsEmailOtp(policy)
  const showKnowledge = needsKnowledge(policy)
  const canSubmit = canSubmitGuestVerify({
    policy,
    otpAttemptId,
    otpCode,
    dob,
    phoneLastFour,
  })

  async function sendOtp() {
    setPending(true)
    setError(null)
    try {
      const res = await guestApi.startEmailOtp()
      setOtpAttemptId(res.attemptId)
      setDevCode(res.devCode ?? null)
    } catch {
      setError('Could not send a verification code. Try again.')
    } finally {
      setPending(false)
    }
  }

  async function submit() {
    if (!canSubmit) return
    setPending(true)
    setError(null)
    try {
      await guestApi.verify({
        ...(showOtp && otpAttemptId != null
          ? { emailOtpAttemptId: otpAttemptId, emailOtpCode: otpCode.trim() }
          : {}),
        ...(showKnowledge ? { dateOfBirth: dob.trim(), phoneLastFour: phoneLastFour.trim() } : {}),
      })
      onVerified()
    } catch {
      setError('Verification failed. Check your details and try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="space-y-4 rounded-lg border p-4">
      <div>
        <h2 className="font-medium">Verify your identity</h2>
        <p className="text-muted-foreground text-sm">
          Complete verification before opening protected forms.
        </p>
      </div>
      {error != null ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {showOtp ? (
        <div className="space-y-2">
          <Button
            type="button"
            variant="secondary"
            disabled={pending}
            onClick={() => void sendOtp()}
          >
            {otpAttemptId != null ? 'Resend email code' : 'Send email code'}
          </Button>
          {devCode != null ? (
            <p className="text-muted-foreground text-xs">Dev code: {devCode}</p>
          ) : null}
          <Field>
            <FieldLabel htmlFor="guest-otp">Email code</FieldLabel>
            <Input
              id="guest-otp"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value)}
              disabled={otpAttemptId == null}
            />
          </Field>
        </div>
      ) : null}
      {showKnowledge ? (
        <div className="space-y-2">
          <Field>
            <FieldLabel htmlFor="guest-dob">Date of birth</FieldLabel>
            <Input
              id="guest-dob"
              type="date"
              value={dob}
              onChange={(e) => setDob(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="guest-phone4">Last 4 digits of phone</FieldLabel>
            <Input
              id="guest-phone4"
              inputMode="numeric"
              maxLength={4}
              pattern="[0-9]*"
              value={phoneLastFour}
              onChange={(e) => setPhoneLastFour(e.target.value)}
            />
          </Field>
        </div>
      ) : null}
      <Button type="button" disabled={pending || !canSubmit} onClick={() => void submit()}>
        {pending ? 'Verifying…' : 'Verify'}
      </Button>
    </div>
  )
}
