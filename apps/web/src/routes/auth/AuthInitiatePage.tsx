import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  authErrorFromSearch,
  messageForAuthError,
  stripAuthErrorFromSearch,
} from '@/lib/authErrorMessages'
import { buildSignInNextFromLocation } from '@/lib/authNextUrl'
import { useApiClient } from '@/providers/ApiClientProvider'
import { AuthShell } from '@quiver/core-ui/layouts'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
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
  const location = useLocation()
  const navigate = useNavigate()
  const from = buildSignInNextFromLocation(
    (location.state as { from?: { pathname?: string; search?: string } } | null)?.from,
  )

  useEffect(() => {
    const code = authErrorFromSearch(location.search)
    if (code == null) return
    toast.error(messageForAuthError(code))
    const nextSearch = stripAuthErrorFromSearch(location.search)
    navigate(
      { pathname: location.pathname, search: nextSearch },
      { replace: true, state: location.state },
    )
  }, [location.pathname, location.search, location.state, navigate])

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
      <AuthShell tagline>
        <Card>
          <CardHeader className="text-center">
            <CardTitle asChild className="text-2xl">
              <h1>How would you like to sign in?</h1>
            </CardTitle>
            <CardDescription>{email.trim()}</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <Field>
                <Button type="button" onClick={onUsePassword} disabled={pending}>
                  Continue with password
                </Button>
              </Field>
              <Field>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void onRequestOtp()}
                  disabled={pending}
                >
                  {pending ? 'Sending…' : 'Email me a code'}
                </Button>
              </Field>
              <Field>
                <Button type="button" variant="ghost" onClick={() => setStep('email')}>
                  Back
                </Button>
              </Field>
            </FieldGroup>
          </CardContent>
        </Card>
      </AuthShell>
    )
  }

  if (step === 'otp') {
    return (
      <AuthShell tagline>
        <Card>
          <CardHeader className="text-center">
            <CardTitle asChild className="text-2xl">
              <h1>Enter your code</h1>
            </CardTitle>
            <CardDescription>
              We sent a one-time code to {email.trim()}. Codes expire in about 10 minutes.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void onSubmitOtp(e)}>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="code">One-time code</FieldLabel>
                  <Input
                    id="code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]*"
                    maxLength={8}
                    value={code}
                    onChange={(ev) => setCode(ev.target.value)}
                    required
                    className="bg-background"
                  />
                </Field>
                <Field>
                  <Button type="submit" disabled={pending}>
                    {pending ? 'Signing in…' : 'Sign in'}
                  </Button>
                </Field>
                <Field>
                  <Button type="button" variant="ghost" onClick={() => setStep('choose')}>
                    Back
                  </Button>
                </Field>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
      </AuthShell>
    )
  }

  return (
    <AuthShell tagline>
      <Card>
        <CardHeader className="text-center">
          <CardTitle asChild className="text-2xl">
            <h1>Sign in</h1>
          </CardTitle>
          <CardDescription>Enter your work email to continue</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void onSubmitEmail(e)}>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="email">Email</FieldLabel>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@arrowaudiology.com"
                  value={email}
                  onChange={(ev) => setEmail(ev.target.value)}
                  required
                  className="bg-background"
                />
              </Field>
              <Field>
                <Button type="submit" disabled={pending}>
                  {pending ? 'Continuing…' : 'Continue'}
                </Button>
                <FieldDescription className="text-center">
                  We&apos;ll check how your organization signs in, then send a code or ask for your
                  password.
                </FieldDescription>
              </Field>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </AuthShell>
  )
}
