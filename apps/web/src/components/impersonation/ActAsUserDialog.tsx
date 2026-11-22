import { endPresenterSessionNow } from '@/features/presenter/presenterRuntime'
import { ApiError } from '@quiver/api-client'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useApiClient } from '@/providers/ApiClientProvider'

type ActAsUserDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Prefill org slug when opened from an org detail page. */
  initialOrgSlug?: string
}

export function ActAsUserDialog({ open, onOpenChange, initialOrgSlug }: ActAsUserDialogProps) {
  const client = useApiClient()
  const qc = useQueryClient()
  const [orgSlug, setOrgSlug] = useState(initialOrgSlug ?? '')
  const [q, setQ] = useState('')
  const [pendingId, setPendingId] = useState<number | null>(null)

  useEffect(() => {
    if (open) {
      setOrgSlug(initialOrgSlug ?? '')
      setQ('')
      setPendingId(null)
    }
  }, [open, initialOrgSlug])

  const orgsQuery = useQuery({
    queryKey: ['orgs', 'act-as-directory'],
    enabled: open,
    queryFn: () => client.orgs.list({}),
  })

  const orgsByName = useMemo(() => {
    return [...(orgsQuery.data ?? [])].sort((a, b) => a.name.localeCompare(b.name))
  }, [orgsQuery.data])

  const slug = orgSlug.trim()
  const candidatesQuery = useQuery({
    queryKey: ['impersonation-candidates', slug, q.trim()],
    enabled: open && slug.length > 0,
    queryFn: () =>
      client.me.listImpersonationCandidates({
        orgSlug: slug,
        ...(q.trim().length > 0 ? { q: q.trim() } : {}),
      }),
  })

  async function start(userId: number) {
    setPendingId(userId)
    try {
      // A display session must not carry over into someone else's view of the data (AC-78).
      await endPresenterSessionNow('acting_as_change')
      await client.me.startImpersonation(userId)
      await qc.invalidateQueries({ queryKey: ['session'] })
      await qc.invalidateQueries({ queryKey: ['featureAccess'] })
      onOpenChange(false)
      window.location.assign('/')
    } catch (e) {
      const msg = e instanceof ApiError ? (e.detail ?? e.title) : 'Could not start impersonation.'
      toast.error(msg)
    } finally {
      setPendingId(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Impersonate user</DialogTitle>
          <DialogDescription>
            Choose an organization, search for a user, and experience Quiver as that account.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="space-y-2">
            <Label htmlFor="impersonate-org">Organization</Label>
            <Select
              value={slug.length > 0 ? slug : undefined}
              onValueChange={setOrgSlug}
              disabled={orgsQuery.isLoading}
            >
              <SelectTrigger id="impersonate-org" className="w-full">
                <SelectValue
                  placeholder={orgsQuery.isLoading ? 'Loading…' : 'Select organization'}
                />
              </SelectTrigger>
              <SelectContent>
                {orgsByName.map((o) => (
                  <SelectItem key={o.id} value={o.slug}>
                    {o.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="impersonate-q">Filter by email</Label>
            <Input
              id="impersonate-q"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="name@"
              autoComplete="off"
              disabled={slug.length === 0}
            />
          </div>
          <div className="max-h-[min(50vh,28rem)] space-y-1 overflow-y-auto rounded-md border p-2">
            {slug.length === 0 ? (
              <p className="text-muted-foreground p-2 text-sm">
                Select an organization to load users.
              </p>
            ) : candidatesQuery.isLoading ? (
              <p className="text-muted-foreground p-2 text-sm">Loading…</p>
            ) : candidatesQuery.isError ? (
              <p className="text-destructive p-2 text-sm">Could not load candidates.</p>
            ) : (candidatesQuery.data?.users.length ?? 0) === 0 ? (
              <p className="text-muted-foreground p-2 text-sm">No active users match.</p>
            ) : (
              candidatesQuery.data!.users.map((u) => (
                <div
                  key={u.id}
                  className="hover:bg-muted/50 flex items-center justify-between gap-2 rounded px-2 py-1.5 text-sm"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{u.email}</div>
                    <div className="text-muted-foreground truncate text-xs">
                      {[u.firstName, u.lastName].filter(Boolean).join(' ') || '—'}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pendingId != null}
                    onClick={() => void start(u.id)}
                  >
                    {pendingId === u.id ? 'Starting…' : 'Impersonate'}
                  </Button>
                </div>
              ))
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
