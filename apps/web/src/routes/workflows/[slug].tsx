import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@quiver/core-ui/components/ui/button'
import type { IssueGrantResponse, KioskGrantResponse } from '@quiver/types'
import { useApiClient } from '@/providers/ApiClientProvider'
import { formatDateTime } from '@/lib/format'

export default function WorkflowAssignmentDetailRoute() {
  const { slug } = useParams<{ slug: string }>()
  const client = useApiClient()
  const qc = useQueryClient()

  const detail = useQuery({
    queryKey: ['workflows', 'assignment', slug],
    queryFn: () => client.workflows.getAssignment(slug!),
    enabled: slug != null,
  })

  const issueGrant = useMutation({
    mutationFn: (reissue: boolean) =>
      client.workflows.issueGrant(slug!, { reissue, sendEmail: true }),
    onSuccess: (data: IssueGrantResponse) => {
      toast.success('Magic link issued')
      if (data.devLinkUrl) {
        toast.message('Dev link', { description: data.devLinkUrl })
      }
      void qc.invalidateQueries({ queryKey: ['workflows', 'assignment', slug] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const remind = useMutation({
    mutationFn: () => client.workflows.remind(slug!),
    onSuccess: () => {
      toast.success('Reminder sent')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const completeAssignment = useMutation({
    mutationFn: () => client.workflows.completeAssignment(slug!),
    onSuccess: () => {
      toast.success('Assignment marked complete')
      void qc.invalidateQueries({ queryKey: ['workflows', 'assignment', slug] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const kiosk = useMutation({
    mutationFn: () => client.workflows.kioskGrant(slug!),
    onSuccess: (data: KioskGrantResponse) => {
      toast.success('Kiosk handoff ready')
      toast.message('Handoff URL', { description: data.handoffUrl })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  if (detail.isLoading || detail.data == null) {
    return <p className="p-6 text-sm">Loading…</p>
  }

  const a = detail.data

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/workflows">← Back</Link>
        </Button>
        <h1 className="text-xl font-semibold">{a.recipientName}</h1>
      </div>

      <dl className="grid grid-cols-2 gap-2 text-sm">
        <dt className="text-muted-foreground">Status</dt>
        <dd>{a.status}</dd>
        <dt className="text-muted-foreground">Email</dt>
        <dd>{a.recipientEmail ?? '—'}</dd>
        <dt className="text-muted-foreground">Expires</dt>
        <dd>{formatDateTime(a.expiresAt)}</dd>
        <dt className="text-muted-foreground">Verification</dt>
        <dd>{a.verificationPolicy}</dd>
      </dl>

      <div className="flex flex-wrap gap-2">
        <Button onClick={() => issueGrant.mutate(false)} disabled={issueGrant.isPending}>
          Issue magic link
        </Button>
        <Button
          variant="secondary"
          onClick={() => issueGrant.mutate(true)}
          disabled={issueGrant.isPending}
        >
          Re-issue link
        </Button>
        <Button variant="outline" onClick={() => remind.mutate()} disabled={remind.isPending}>
          Send reminder
        </Button>
        <Button variant="outline" onClick={() => kiosk.mutate()} disabled={kiosk.isPending}>
          Start kiosk
        </Button>
        {a.status !== 'completed' ? (
          <Button
            variant="outline"
            onClick={() => completeAssignment.mutate()}
            disabled={completeAssignment.isPending}
          >
            Mark complete
          </Button>
        ) : null}
      </div>

      <section>
        <h2 className="mb-2 font-medium">Items</h2>
        <ul className="divide-y rounded-lg border">
          {a.items.map((item) => (
            <li key={item.id} className="flex justify-between px-4 py-2 text-sm">
              <span>
                {item.title} {item.isRequired ? '(required)' : '(optional)'}
              </span>
              <span className="text-muted-foreground">{item.status}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
