import { getApiBaseUrl } from '@/lib/env'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { useState } from 'react'

type Candidate = {
  id: number
  email: string
  firstName: string
  lastName: string
  isAdmin: boolean
  isProvider: boolean
}

export function ActAsPicker({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
}) {
  const qc = useQueryClient()
  const [orgSlug, setOrgSlug] = useState('')
  const [q, setQ] = useState('')
  const [users, setUsers] = useState<Candidate[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function search() {
    setError(null)
    if (!orgSlug.trim()) {
      setError('Organization slug is required')
      return
    }
    setLoading(true)
    try {
      const base = getApiBaseUrl()
      const u = new URLSearchParams({ orgSlug: orgSlug.trim() })
      if (q.trim()) u.set('q', q.trim())
      const res = await fetch(`${base}/api/me/impersonate/candidates?${u}`, {
        credentials: 'include',
      })
      if (!res.ok) {
        const t = await res.text()
        setError(t || res.statusText)
        setUsers([])
        return
      }
      const body = (await res.json()) as { users: Candidate[] }
      setUsers(body.users)
    } finally {
      setLoading(false)
    }
  }

  async function choose(userId: number) {
    const base = getApiBaseUrl()
    const res = await fetch(`${base}/api/me/impersonate`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    })
    if (!res.ok) {
      const t = await res.text()
      setError(t || res.statusText)
      return
    }
    onOpenChange(false)
    await qc.invalidateQueries({ queryKey: ['session'] })
    await qc.invalidateQueries({ queryKey: ['featureAccess'] })
    window.location.assign('/valuation')
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Act as user</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <div className="grid gap-2">
            <Label htmlFor="act-as-org">Organization slug</Label>
            <Input
              id="act-as-org"
              value={orgSlug}
              onChange={(e) => setOrgSlug(e.target.value)}
              placeholder="e.g. acme-audiology"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="act-as-q">Search email (optional)</Label>
            <Input
              id="act-as-q"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Filter"
            />
          </div>
          {error ? <p className="text-destructive text-sm">{error}</p> : null}
          <Button
            type="button"
            variant="secondary"
            onClick={() => void search()}
            disabled={loading}
          >
            {loading ? 'Loading…' : 'Search users'}
          </Button>
          <ul className="max-h-60 space-y-1 overflow-auto rounded-md border p-2 text-sm">
            {users.map((u) => (
              <li key={u.id} className="flex items-center justify-between gap-2 py-1">
                <span className="min-w-0 truncate">
                  {u.email}
                  <span className="text-muted-foreground">
                    {' '}
                    ({u.firstName} {u.lastName})
                  </span>
                </span>
                <Button type="button" size="sm" onClick={() => void choose(u.id)}>
                  Act as
                </Button>
              </li>
            ))}
          </ul>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
