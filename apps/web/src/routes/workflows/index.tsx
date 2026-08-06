import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { STUB_WORKFLOW_DEFINITION_SLUGS } from '@quiver/types'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Field, FieldLabel } from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useState } from 'react'
import { formatDate } from '@/lib/format'

export default function WorkflowsAssignmentsRoute() {
  const client = useApiClient()
  const qc = useQueryClient()
  const [recipientName, setRecipientName] = useState('')
  const [recipientEmail, setRecipientEmail] = useState('')

  const assignments = useQuery({
    queryKey: ['workflows', 'assignments'],
    queryFn: () => client.workflows.listAssignments(),
  })

  const createMutation = useMutation({
    mutationFn: () =>
      client.workflows.createAssignment({
        recipientName: recipientName.trim(),
        recipientEmail: recipientEmail.trim() || null,
        verificationPolicy: 'none',
        items: [{ definitionSlug: STUB_WORKFLOW_DEFINITION_SLUGS.consulting }],
      }),
    onSuccess: () => {
      toast.success('Assignment created')
      setRecipientName('')
      setRecipientEmail('')
      void qc.invalidateQueries({ queryKey: ['workflows', 'assignments'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 p-6">
      <div>
        <h1 className="text-2xl font-semibold">Guest workflows</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Create questionnaire packets and issue magic links for guest recipients.
        </p>
      </div>

      <section className="flex flex-col gap-3 rounded-lg border p-4">
        <h2 className="font-medium">New assignment</h2>
        <Field>
          <FieldLabel htmlFor="workflow-recipient-name">Recipient name</FieldLabel>
          <Input
            id="workflow-recipient-name"
            placeholder="Jane Doe"
            autoComplete="name"
            value={recipientName}
            onChange={(e) => setRecipientName(e.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="workflow-recipient-email">Recipient email (optional)</FieldLabel>
          <Input
            id="workflow-recipient-email"
            placeholder="jane@example.com"
            type="email"
            autoComplete="email"
            value={recipientEmail}
            onChange={(e) => setRecipientEmail(e.target.value)}
          />
        </Field>
        <Button
          disabled={recipientName.trim().length === 0 || createMutation.isPending}
          onClick={() => createMutation.mutate()}
        >
          Create draft assignment
        </Button>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-medium">Assignments</h2>
        {assignments.isLoading ? (
          <p className="text-muted-foreground text-sm">Loading…</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {(assignments.data?.assignments ?? []).map((a) => (
              <li key={a.slug} className="flex items-center justify-between px-4 py-3">
                <div>
                  <p className="font-medium">{a.recipientName}</p>
                  <p className="text-muted-foreground text-sm">
                    {a.status} · expires {formatDate(a.expiresAt)}
                  </p>
                </div>
                <Button variant="outline" size="sm" asChild>
                  <Link to={`/workflows/${a.slug}`}>Manage</Link>
                </Button>
              </li>
            ))}
            {(assignments.data?.assignments.length ?? 0) === 0 ? (
              <li className="text-muted-foreground px-4 py-6 text-sm">No assignments yet.</li>
            ) : null}
          </ul>
        )}
      </section>
    </div>
  )
}
