import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Field, FieldLabel } from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import type {
  IssueGrantResponse,
  KioskGrantResponse,
  WorkflowAssignmentItemResponse,
} from '@quiver/types'
import { useApiClient } from '@/providers/ApiClientProvider'
import { formatDateTime } from '@/lib/format'
import { useSessionQuery } from '@/hooks/useSession'
import { sessionCanAccessPhi } from '@/lib/phiAccess'
import {
  policyNeedsSubjectPatient,
  WorkflowSubjectPatientField,
} from '@/components/workflows/WorkflowSubjectPatientField'
import { selectStaffPickerDefinitions } from '@/lib/workflows/staffPickerDefinitions'
import { JsonCodeBlock } from '@quiver/core-ui/components/json-code-block'
import { useEffect, useMemo, useState } from 'react'

function toDatetimeLocalValue(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export default function WorkflowAssignmentDetailRoute() {
  const { slug } = useParams<{ slug: string }>()
  const client = useApiClient()
  const qc = useQueryClient()
  const [addDefinitionSlug, setAddDefinitionSlug] = useState('')
  const [editName, setEditName] = useState('')
  const [editEmail, setEditEmail] = useState('')
  const [editExpiresLocal, setEditExpiresLocal] = useState('')
  const [subjectPatientSlug, setSubjectPatientSlug] = useState<string | null>(null)
  const [viewingItemId, setViewingItemId] = useState<number | null>(null)
  const { data: session } = useSessionQuery()
  const canAccessPhi = sessionCanAccessPhi(session?.principal)

  const detail = useQuery({
    queryKey: ['workflows', 'assignment', slug],
    queryFn: () => client.workflows.getAssignment(slug!),
    enabled: slug != null,
  })

  const definitions = useQuery({
    queryKey: ['workflows', 'definitions'],
    queryFn: () => client.workflows.listDefinitions(),
  })

  useEffect(() => {
    const a = detail.data
    if (a == null) return
    setEditName(a.recipientName)
    setEditEmail(a.recipientEmail ?? '')
    setEditExpiresLocal(toDatetimeLocalValue(a.expiresAt))
    setSubjectPatientSlug(a.subjectPatientSlug)
  }, [detail.data])

  const addableDefinitions = useMemo(() => {
    const existing = new Set((detail.data?.items ?? []).map((i) => i.definitionSlug))
    return selectStaffPickerDefinitions(definitions.data?.definitions ?? [], {
      includeStubFallbacks: false,
      excludeSlugs: existing,
    })
  }, [definitions.data?.definitions, detail.data?.items])

  const invalidate = () =>
    void qc.invalidateQueries({ queryKey: ['workflows', 'assignment', slug] })
  const issueGrant = useMutation({
    mutationFn: (reissue: boolean) =>
      client.workflows.issueGrant(slug!, { reissue, sendEmail: true }),
    onSuccess: (data: IssueGrantResponse) => {
      toast.success('Magic link issued')
      if (data.devLinkUrl) {
        toast.message('Dev link', { description: data.devLinkUrl })
      }
      invalidate()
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
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const kiosk = useMutation({
    mutationFn: () => client.workflows.kioskGrant(slug!),
    onSuccess: (data: KioskGrantResponse) => {
      toast.success('Kiosk handoff ready')
      toast.message('Handoff URL', { description: data.handoffUrl })
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const revokeGrant = useMutation({
    mutationFn: (grantId: number) => client.workflows.revokeGrant(slug!, grantId),
    onSuccess: () => {
      toast.success('Grant revoked')
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const addItem = useMutation({
    mutationFn: (definitionSlug: string) =>
      client.workflows.addAssignmentItem(slug!, { definitionSlug }),
    onSuccess: () => {
      toast.success('Item added')
      setAddDefinitionSlug('')
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const removeItem = useMutation({
    mutationFn: (itemId: number) => client.workflows.removeAssignmentItem(slug!, itemId),
    onSuccess: () => {
      toast.success('Item removed')
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const patchAssignment = useMutation({
    mutationFn: () => {
      const needsPatient = policyNeedsSubjectPatient(detail.data!.verificationPolicy)
      return client.workflows.patchAssignment(slug!, {
        recipientName: editName.trim(),
        recipientEmail: editEmail.trim() || null,
        expiresAt: new Date(editExpiresLocal).toISOString(),
        ...(detail.data?.status === 'draft' && needsPatient ? { subjectPatientSlug } : {}),
      })
    },
    onSuccess: () => {
      toast.success('Assignment updated')
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const itemResponse = useQuery({
    queryKey: ['workflows', 'assignment', slug, 'item-response', viewingItemId],
    queryFn: () => client.workflows.getAssignmentItemResponse(slug!, viewingItemId!),
    enabled: slug != null && viewingItemId != null,
  })

  if (detail.isLoading || detail.data == null) {
    return <p className="p-6 text-sm">Loading…</p>
  }

  const a = detail.data
  const isDraft = a.status === 'draft'
  const canEdit = a.status !== 'completed' && a.status !== 'revoked'
  const needsPatient = policyNeedsSubjectPatient(a.verificationPolicy)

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
        {a.subjectPatientSlug != null || needsPatient ? (
          <>
            <dt className="text-muted-foreground">Subject patient</dt>
            <dd>{a.subjectPatientSlug ?? '—'}</dd>
          </>
        ) : null}
      </dl>

      {canEdit ? (
        <section className="flex flex-col gap-3 rounded-lg border p-4">
          <h2 className="font-medium">Edit assignment</h2>
          <Field>
            <FieldLabel htmlFor="edit-recipient-name">Recipient name</FieldLabel>
            <Input
              id="edit-recipient-name"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="edit-recipient-email">Recipient email</FieldLabel>
            <Input
              id="edit-recipient-email"
              type="email"
              value={editEmail}
              onChange={(e) => setEditEmail(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="edit-expires">Deadline</FieldLabel>
            <Input
              id="edit-expires"
              type="datetime-local"
              value={editExpiresLocal}
              onChange={(e) => setEditExpiresLocal(e.target.value)}
            />
          </Field>
          {isDraft && needsPatient ? (
            <WorkflowSubjectPatientField
              patientSlug={subjectPatientSlug}
              onPatientSlugChange={setSubjectPatientSlug}
            />
          ) : null}
          <Button
            disabled={
              editName.trim().length === 0 ||
              editExpiresLocal.length === 0 ||
              (isDraft && needsPatient && subjectPatientSlug == null) ||
              patchAssignment.isPending
            }
            onClick={() => patchAssignment.mutate()}
          >
            Save changes
          </Button>
        </section>
      ) : null}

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
        <h2 className="mb-2 font-medium">Active grants</h2>
        {(a.grants?.length ?? 0) === 0 ? (
          <p className="text-muted-foreground text-sm">No active grants.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {a.grants.map((g) => (
              <li key={g.id} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
                <span>
                  #{g.id} · {g.grantType} · expires {formatDateTime(g.expiresAt)} · uses{' '}
                  {g.useCount}/{g.maxUses}
                </span>
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={revokeGrant.isPending}
                  onClick={() => revokeGrant.mutate(g.id)}
                >
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-2 font-medium">Items</h2>
        <ul className="divide-y rounded-lg border">
          {a.items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
              <span>
                {item.title} {item.isRequired ? '(required)' : '(optional)'}
              </span>
              <span className="flex items-center gap-2">
                <span className="text-muted-foreground">{item.status}</span>
                {item.isPhi && !canAccessPhi ? null : (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setViewingItemId((current) => (current === item.id ? null : item.id))
                    }
                  >
                    {viewingItemId === item.id ? 'Hide responses' : 'View responses'}
                  </Button>
                )}
                {isDraft ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={removeItem.isPending}
                    onClick={() => removeItem.mutate(item.id)}
                  >
                    Remove
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
        {viewingItemId != null ? (
          <div className="mt-3 rounded-lg border p-4">
            <h3 className="mb-2 text-sm font-medium">Item responses</h3>
            {itemResponse.isLoading ? (
              <p className="text-muted-foreground text-sm">Loading…</p>
            ) : itemResponse.isError ? (
              <p className="text-destructive text-sm">Unable to load responses.</p>
            ) : itemResponse.data != null ? (
              <JsonCodeBlock
                value={
                  {
                    answers: itemResponse.data.answers,
                    submittedAt: itemResponse.data.submittedAt,
                  } satisfies Pick<WorkflowAssignmentItemResponse, 'answers' | 'submittedAt'>
                }
              />
            ) : null}
          </div>
        ) : null}
        {isDraft ? (
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <Field className="min-w-[16rem] flex-1">
              <FieldLabel htmlFor="add-item-def">Add questionnaire</FieldLabel>
              <select
                id="add-item-def"
                className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm"
                value={addDefinitionSlug}
                onChange={(e) => setAddDefinitionSlug(e.target.value)}
              >
                <option value="">Select definition…</option>
                {addableDefinitions.map((d) => (
                  <option key={`${d.slug}@${d.version}`} value={d.slug}>
                    {d.title}
                    {d.isPhi ? ', PHI' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Button
              disabled={addDefinitionSlug.length === 0 || addItem.isPending}
              onClick={() => addItem.mutate(addDefinitionSlug)}
            >
              Add item
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  )
}
