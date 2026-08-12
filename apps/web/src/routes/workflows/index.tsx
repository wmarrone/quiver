import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  STUB_WORKFLOW_DEFINITION_SLUGS,
  WORKFLOW_VERIFICATION_POLICIES,
  type WorkflowVerificationPolicy,
} from '@quiver/types'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Field, FieldLabel } from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { useApiClient } from '@/providers/ApiClientProvider'
import {
  policyNeedsSubjectPatient,
  WorkflowSubjectPatientField,
} from '@/components/workflows/WorkflowSubjectPatientField'
import { useMemo, useState } from 'react'
import { formatDate } from '@/lib/format'

const POLICY_LABELS: Record<WorkflowVerificationPolicy, string> = {
  none: 'Link only (no extra verification)',
  email_otp: 'Email one-time code',
  knowledge: 'Knowledge factor (DOB + phone last 4)',
  knowledge_and_otp: 'Knowledge factor and email OTP',
}

export default function WorkflowsAssignmentsRoute() {
  const client = useApiClient()
  const qc = useQueryClient()
  const [recipientName, setRecipientName] = useState('')
  const [recipientEmail, setRecipientEmail] = useState('')
  const [definitionSlug, setDefinitionSlug] = useState<string>(
    STUB_WORKFLOW_DEFINITION_SLUGS.consulting,
  )
  const [verificationPolicy, setVerificationPolicy] = useState<WorkflowVerificationPolicy>('none')
  const [subjectPatientSlug, setSubjectPatientSlug] = useState<string | null>(null)

  const assignments = useQuery({
    queryKey: ['workflows', 'assignments'],
    queryFn: () => client.workflows.listAssignments(),
  })

  const definitions = useQuery({
    queryKey: ['workflows', 'definitions'],
    queryFn: () => client.workflows.listDefinitions(),
  })

  const definitionOptions = useMemo(() => {
    const fromApi = definitions.data?.definitions ?? []
    const seen = new Set(fromApi.map((d) => d.slug))
    const stubs = Object.values(STUB_WORKFLOW_DEFINITION_SLUGS)
      .filter((slug) => !seen.has(slug))
      .map((slug) => ({
        slug,
        version: 1,
        title: slug,
        isPhi: false,
      }))
    return [...fromApi, ...stubs]
  }, [definitions.data?.definitions])

  const needsPatient = policyNeedsSubjectPatient(verificationPolicy)

  const createMutation = useMutation({
    mutationFn: () =>
      client.workflows.createAssignment({
        recipientName: recipientName.trim(),
        recipientEmail: recipientEmail.trim() || null,
        verificationPolicy,
        ...(needsPatient && subjectPatientSlug != null ? { subjectPatientSlug } : {}),
        items: [{ definitionSlug }],
      }),
    onSuccess: () => {
      toast.success('Assignment created')
      setRecipientName('')
      setRecipientEmail('')
      setSubjectPatientSlug(null)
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
        <Field>
          <FieldLabel htmlFor="workflow-definition">Questionnaire definition</FieldLabel>
          <select
            id="workflow-definition"
            className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm"
            value={definitionSlug}
            onChange={(e) => setDefinitionSlug(e.target.value)}
          >
            {definitionOptions.map((d) => (
              <option key={`${d.slug}@${d.version}`} value={d.slug}>
                {d.title} ({d.slug}
                {d.isPhi ? ', PHI' : ''})
              </option>
            ))}
          </select>
        </Field>
        <Field>
          <FieldLabel htmlFor="workflow-policy">Verification policy</FieldLabel>
          <select
            id="workflow-policy"
            className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm"
            value={verificationPolicy}
            onChange={(e) => setVerificationPolicy(e.target.value as WorkflowVerificationPolicy)}
          >
            {WORKFLOW_VERIFICATION_POLICIES.map((p) => (
              <option key={p} value={p}>
                {POLICY_LABELS[p]}
              </option>
            ))}
          </select>
        </Field>
        {needsPatient ? (
          <WorkflowSubjectPatientField
            patientSlug={subjectPatientSlug}
            onPatientSlugChange={setSubjectPatientSlug}
          />
        ) : null}
        <Button
          disabled={
            recipientName.trim().length === 0 ||
            definitionSlug.length === 0 ||
            (needsPatient && subjectPatientSlug == null) ||
            createMutation.isPending
          }
          onClick={() => createMutation.mutate()}
        >
          Create draft assignment
        </Button>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-medium">Assignments</h2>
        {assignments.isLoading ? (
          <p className="text-muted-foreground text-sm">Loading…</p>
        ) : (assignments.data?.assignments.length ?? 0) === 0 ? (
          <p className="text-muted-foreground text-sm">No assignments yet.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {assignments.data!.assignments.map((a) => (
              <li key={a.slug} className="flex items-center justify-between px-4 py-3 text-sm">
                <div>
                  <Link
                    className="font-medium underline-offset-2 hover:underline"
                    to={`/workflows/${a.slug}`}
                  >
                    {a.recipientName}
                  </Link>
                  <div className="text-muted-foreground">
                    {a.status} · expires {formatDate(a.expiresAt)}
                  </div>
                </div>
                <Button variant="ghost" size="sm" asChild>
                  <Link to={`/workflows/${a.slug}`}>Open</Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
