import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useApiClient } from '@/providers/ApiClientProvider'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { toast } from 'sonner'

type Step = 'email' | 'choose' | 'otp'

export function AuthInitiatePage() {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [pending, setPending] = useState(false)
  const [step, setStep] = useState<Step>('email')
  const [redirectUrl, setRedirectUrl] = useState<string | null>(null)
  const [otpAttemptId, setOtpAttemptId] = useState<string | null>(null)
  const client = useApiClient()
  const navigate = useNavigate()
  const location = useLocation()
  const from =
    (location.state as { from?: { pathname: string } } | null)?.from?.pathname ?? '/admin/orgs'

  async function onSubmitEmail(e: React.FormEvent) {
    e.preventDefault()
    setPending(true)
    try {
      const res = await client.auth.initiate({ email: email.trim(), next: from })
      if (res.redirectUrl == null || res.redirectUrl.length === 0) {
        toast.error('No identity route found for that email domain.')
        return
      }
      setRedirectUrl(res.redirectUrl)
      if (res.signInOptions?.emailOtp === true) {
        setStep('choose')
        return
      }
      window.location.href = res.redirectUrl
    } catch {
      toast.error('Sign-in request failed.')
    } finally {
      setPending(false)
    }
  }

  async function onRequestOtp() {
    if (redirectUrl == null) return
    setPending(true)
    try {
      const { otpAttemptId: id } = await client.auth.otpStart({ email: email.trim() })
      if (id == null || id.length === 0) {
        toast.error('Could not send a sign-in code. Try again later or use password sign-in.')
        return
      }
      setOtpAttemptId(id)
      setStep('otp')
      toast.success('Check your email for a sign-in code.')
    } catch {
      toast.error('Could not send a sign-in code.')
    } finally {
      setPending(false)
    }
  }

  async function onSubmitOtp(e: React.FormEvent) {
    e.preventDefault()
    if (otpAttemptId == null) return
    setPending(true)
    try {
      const res = await client.auth.otpVerify({
        otpAttemptId,
        email: email.trim(),
        code: code.trim(),
        next: from,
      })
      if (res.ok) {
        window.location.assign(res.next)
      }
    } catch {
      toast.error('Invalid or expired code.')
    } finally {
      setPending(false)
    }
  }

  function onUsePassword() {
    if (redirectUrl != null) {
      window.location.href = redirectUrl
    }
  }

  if (step === 'choose' && redirectUrl != null) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-6 p-8">
        <div className="w-full max-w-sm space-y-2 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">How would you like to sign in?</h1>
          <p className="text-muted-foreground text-sm">{email.trim()}</p>
        </div>
        <div className="flex w-full max-w-sm flex-col gap-3">
          <Button type="button" onClick={onUsePassword} disabled={pending}>
            Continue with password
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void onRequestOtp()}
            disabled={pending}
          >
            {pending ? 'Sending…' : 'Email me a code'}
          </Button>
          <Button type="button" variant="ghost" onClick={() => navigate('/')}>
            Cancel
          </Button>
        </div>
      </div>
    )
  }

  if (step === 'otp') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-6 p-8">
        <div className="w-full max-w-sm space-y-2 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">Enter your code</h1>
          <p className="text-muted-foreground text-sm">
            We sent a one-time code to {email.trim()}. Codes expire in about 10 minutes.
          </p>
        </div>
        <form className="flex w-full max-w-sm flex-col gap-4" onSubmit={(e) => void onSubmitOtp(e)}>
          <div className="space-y-2">
            <Label htmlFor="code">One-time code</Label>
            <Input
              id="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={8}
              value={code}
              onChange={(ev) => setCode(ev.target.value)}
              required
            />
          </div>
          <Button type="submit" disabled={pending}>
            {pending ? 'Signing in…' : 'Sign in'}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setStep('choose')}>
            Back
          </Button>
        </form>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 p-8">
      <div className="w-full max-w-sm space-y-2 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
        <p className="text-muted-foreground text-sm">
          Enter your work email to continue to Quiver.
        </p>
      </div>
      <form className="flex w-full max-w-sm flex-col gap-4" onSubmit={(e) => void onSubmitEmail(e)}>
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(ev) => setEmail(ev.target.value)}
            required
          />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? 'Continuing…' : 'Continue'}
        </Button>
        <Button type="button" variant="ghost" onClick={() => navigate('/')}>
          Cancel
        </Button>
      </form>
    </div>
  )
}
