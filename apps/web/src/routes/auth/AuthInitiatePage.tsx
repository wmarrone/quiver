import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useApiClient } from '@/providers/ApiClientProvider'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { toast } from 'sonner'

export function AuthInitiatePage() {
  const [email, setEmail] = useState('')
  const [pending, setPending] = useState(false)
  const client = useApiClient()
  const navigate = useNavigate()
  const location = useLocation()
  const from =
    (location.state as { from?: { pathname: string } } | null)?.from?.pathname ?? '/admin/orgs'

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setPending(true)
    try {
      const { redirectUrl } = await client.auth.initiate({ email: email.trim(), next: from })
      if (redirectUrl == null || redirectUrl.length === 0) {
        toast.error('No identity route found for that email domain.')
        return
      }
      window.location.href = redirectUrl
    } catch {
      toast.error('Sign-in request failed.')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 p-8">
      <div className="w-full max-w-sm space-y-2 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
        <p className="text-muted-foreground text-sm">
          Enter your work email to continue to Quiver.
        </p>
      </div>
      <form onSubmit={onSubmit} className="flex w-full max-w-sm flex-col gap-4">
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
