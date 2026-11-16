import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@quiver/api-client'
import { CONSENT_TYPES } from '@quiver/types'
import { FileText } from 'lucide-react'
import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { FieldInput, FieldSelectTrigger, FieldTextarea } from '@/components/forms/fieldControls'
import { PENDING_ACTION } from '@/lib/actionVerbs'
import { canAccessFeature } from '@/lib/featureAccess'
import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { useApiClient } from '@/providers/ApiClientProvider'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@quiver/core-ui/components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { toast } from 'sonner'

type ConsentDraftSource = {
  slug: string
  documentKey: string
  consentType: string
  title: string
  summary: string
  body: string
}

const QUERY_KEY = ['consent-documents'] as const

const emptyDraft = {
  documentKey: '',
  consentType: 'informational',
  title: '',
  summary: '',
  body: '',
}

const CONSENT_TYPE_LABELS: Record<string, string> = {
  npp_receipt: 'Notice of privacy practices',
  marketing: 'Marketing',
  photo_video: 'Photo and video',
  informational: 'Informational',
  treatment: 'Treatment',
  financial_agreement: 'Financial agreement',
  roi_hipaa: 'Release of information',
  assignment_of_benefits: 'Assignment of benefits',
}

function consentTypeLabel(type: string): string {
  return CONSENT_TYPE_LABELS[type] ?? type
}

function draftStateLabel(state: string, publishedVersion: number | null): string {
  if (state === 'published' && publishedVersion != null) return `Published v${publishedVersion}`
  if (state === 'unpublished_changes') return 'Draft has unpublished changes'
  if (state === 'ready_to_publish') return 'Approved, ready to publish'
  return 'Draft'
}

function actionMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.detail ?? error.title
  return fallback
}

export default function AdminConsentDocumentsRoute() {
  const client = useApiClient()
  const features = useFeatureAccessQuery()
  const canAuthor = canAccessFeature(features.data, 'consent.author')
  const canApprove = canAccessFeature(features.data, 'consent.approve')
  const queryClient = useQueryClient()
  const [formOpen, setFormOpen] = useState(false)
  const [editingSlug, setEditingSlug] = useState<string | null>(null)
  const list = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => client.consentDocuments.list(),
  })
  const detail = useQuery({
    queryKey: [...QUERY_KEY, editingSlug],
    queryFn: () => client.consentDocuments.get(editingSlug!),
    enabled: formOpen && editingSlug != null,
  })

  function closeForm() {
    setFormOpen(false)
    setEditingSlug(null)
  }

  async function refreshList() {
    await queryClient.invalidateQueries({ queryKey: QUERY_KEY })
  }

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Consent documents</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Draft the text, have a different person approve it, then publish a version.
          </p>
        </div>
        {canAuthor && (
          <Button
            type="button"
            onClick={() => {
              setEditingSlug(null)
              setFormOpen(true)
            }}
          >
            Add document
          </Button>
        )}
      </div>

      {list.isLoading && <p className="text-muted-foreground text-sm">Loading…</p>}
      {list.error != null && (
        <QueryError
          message={actionMessage(list.error, 'Unable to load consent documents.')}
          onRetry={() => void list.refetch()}
        />
      )}
      {list.data != null && list.data.items.length === 0 && (
        <EmptyState
          icon={FileText}
          title="No consent documents yet"
          description="Add a document to start a draft. Publishing waits for someone else to approve it."
        />
      )}
      {list.data != null && list.data.items.length > 0 && (
        <Table accessibleName="Consent documents">
          <TableHeader>
            <TableRow>
              <TableHead>Title</TableHead>
              <TableHead>Key</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Scope</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.data.items.map((item) => (
              <TableRow key={item.slug}>
                <TableCell className="font-medium">{item.title}</TableCell>
                <TableCell className="font-mono text-xs">{item.documentKey}</TableCell>
                <TableCell>
                  <Badge variant="secondary">{consentTypeLabel(item.consentType)}</Badge>
                </TableCell>
                <TableCell>{draftStateLabel(item.draftState, item.publishedVersion)}</TableCell>
                <TableCell>
                  <Badge variant="outline">
                    {item.platform ? 'Platform' : 'This organization'}
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                  {(canAuthor || canApprove) && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setEditingSlug(item.slug)
                        setFormOpen(true)
                      }}
                    >
                      {canAuthor ? 'Edit' : 'Review'}
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          if (!open) closeForm()
          else setFormOpen(true)
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          {editingSlug != null && detail.isLoading && (
            <>
              <DialogHeader>
                <DialogTitle>Edit draft</DialogTitle>
              </DialogHeader>
              <p className="text-muted-foreground text-sm">Loading document…</p>
            </>
          )}
          {editingSlug != null && detail.error != null && (
            <>
              <DialogHeader>
                <DialogTitle>Edit draft</DialogTitle>
              </DialogHeader>
              <QueryError
                message={actionMessage(detail.error, 'Unable to load this document.')}
                onRetry={() => void detail.refetch()}
              />
            </>
          )}
          {formOpen && (editingSlug == null || detail.data != null) && (
            <ConsentDraftForm
              key={detail.data?.slug ?? 'new'}
              existing={editingSlug == null ? null : (detail.data ?? null)}
              canAuthor={canAuthor}
              canApprove={canApprove}
              onClose={closeForm}
              onSaved={async () => {
                await refreshList()
                closeForm()
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function ConsentDraftForm({
  existing,
  canAuthor,
  canApprove,
  onClose,
  onSaved,
}: {
  existing: ConsentDraftSource | null
  canAuthor: boolean
  canApprove: boolean
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const client = useApiClient()
  const [draft, setDraft] = useState(
    existing == null
      ? emptyDraft
      : {
          documentKey: existing.documentKey,
          consentType: existing.consentType,
          title: existing.title,
          summary: existing.summary,
          body: existing.body,
        },
  )
  const editing = existing != null

  const create = useMutation({
    mutationFn: () => client.consentDocuments.create({ ...draft, scope: 'platform' }),
    onSuccess: async () => {
      toast.success('Draft saved')
      await onSaved()
    },
    onError: (error) => toast.error(actionMessage(error, 'Unable to save the draft.')),
  })
  const update = useMutation({
    mutationFn: () =>
      client.consentDocuments.update(existing!.slug, {
        title: draft.title,
        summary: draft.summary,
        body: draft.body,
        scope: 'platform',
      }),
    onSuccess: async () => {
      toast.success('Draft saved')
      await onSaved()
    },
    onError: (error) => toast.error(actionMessage(error, 'Unable to save the draft.')),
  })
  const approve = useMutation({
    mutationFn: () => client.consentDocuments.approve(existing!.slug, { scope: 'platform' }),
    onSuccess: () => toast.success('Approval recorded'),
    onError: (error) => toast.error(actionMessage(error, 'Unable to approve this document.')),
  })
  const publish = useMutation({
    mutationFn: () => client.consentDocuments.publish(existing!.slug, { scope: 'platform' }),
    onSuccess: (row) => toast.success(`Published version ${row.versionNumber}`),
    onError: (error) => toast.error(actionMessage(error, 'Unable to publish this document.')),
  })
  const saving = create.isPending || update.isPending

  return (
    <>
      <DialogHeader>
        <DialogTitle>{editing ? 'Edit draft' : 'Add document'}</DialogTitle>
        <DialogDescription>
          {editing
            ? 'The key and type stay with this document. Saving changes the draft, not a published version.'
            : 'The key and type are fixed once the draft is saved.'}
        </DialogDescription>
      </DialogHeader>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (!canAuthor) return
          if (editing) update.mutate()
          else create.mutate()
        }}
      >
        <FieldGroup>
          <Field>
            <FieldLabel>Document key</FieldLabel>
            <FieldInput
              value={draft.documentKey}
              disabled={editing}
              onChange={(event) => setDraft({ ...draft, documentKey: event.target.value })}
            />
            <FieldDescription>
              The key a questionnaire consent item uses to find this text.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel>Consent type</FieldLabel>
            <Select
              value={draft.consentType}
              disabled={editing}
              onValueChange={(value) => setDraft({ ...draft, consentType: value })}
            >
              <FieldSelectTrigger className="w-full">
                <SelectValue />
              </FieldSelectTrigger>
              <SelectContent>
                {CONSENT_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {consentTypeLabel(type)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>Title</FieldLabel>
            <FieldInput
              value={draft.title}
              disabled={!canAuthor}
              onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            />
          </Field>
          <Field>
            <FieldLabel>Summary</FieldLabel>
            <FieldTextarea
              value={draft.summary}
              disabled={!canAuthor}
              onChange={(event) => setDraft({ ...draft, summary: event.target.value })}
            />
            <FieldDescription>Shown with the question before the full text.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel>Full text</FieldLabel>
            <FieldTextarea
              className="min-h-40"
              value={draft.body}
              disabled={!canAuthor}
              onChange={(event) => setDraft({ ...draft, body: event.target.value })}
            />
          </Field>
        </FieldGroup>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          {editing && canApprove && (
            <Button
              type="button"
              variant="outline"
              disabled={approve.isPending}
              onClick={() => approve.mutate()}
            >
              {approve.isPending ? 'Approving…' : 'Approve'}
            </Button>
          )}
          {editing && canAuthor && (
            <Button
              type="button"
              variant="outline"
              disabled={publish.isPending}
              onClick={() => publish.mutate()}
            >
              {publish.isPending ? 'Publishing…' : 'Publish'}
            </Button>
          )}
          {canAuthor && (
            <Button type="submit" disabled={saving}>
              {saving ? PENDING_ACTION.save : 'Save draft'}
            </Button>
          )}
        </DialogFooter>
      </form>
    </>
  )
}
