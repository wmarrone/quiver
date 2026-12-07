import { QueryError } from '@/components/common/QueryError'
import { PracticeScopePicker } from '@/components/users/PracticeScopePicker'
import {
  useCreateFeatureAssignmentMutation,
  useMembershipFeatureAssignments,
  usePatchFeatureAssignmentMutation,
  useRevokeFeatureAssignmentMutation,
} from '@/hooks/useFeatureAssignments'
import { useSessionQuery } from '@/hooks/useSession'
import { ApiError } from '@quiver/api-client'
import {
  FEATURES,
  FEATURE_ASSIGNMENT_REASON_CODES,
  type CreateFeatureAssignmentRequest,
  type FeatureAssignmentReasonCode,
  type FeatureAssignmentResponse,
  type FeatureKey,
} from '@quiver/types'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@quiver/core-ui/components/ui/alert-dialog'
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
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Textarea } from '@quiver/core-ui/components/ui/textarea'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@quiver/core-ui/components/ui/tooltip'
import { useState } from 'react'
import { toast } from 'sonner'

const REASON_LABELS: Record<FeatureAssignmentReasonCode, string> = {
  role_responsibility: 'Role responsibility',
  project_support: 'Project support',
  temporary_coverage: 'Temporary coverage',
  onboarding: 'Onboarding',
  delegated_admin: 'Delegated admin',
  other: 'Other',
}

const FEATURE_LABEL_BY_KEY = new Map(FEATURES.map((f) => [f.key, f.label]))

function featureLabel(key: FeatureKey): string {
  return FEATURE_LABEL_BY_KEY.get(key) ?? key
}

function formatShortDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

function errorDetail(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.detail != null && err.detail.length > 0) {
    return err.detail
  }
  return fallback
}

export function PersonFeatureAssignmentsSection({
  userSlug,
  orgSlug,
  orgName,
}: {
  userSlug: string
  orgSlug: string
  orgName: string
}) {
  const { data: session } = useSessionQuery()
  const query = useMembershipFeatureAssignments(userSlug, orgSlug)
  const createMut = useCreateFeatureAssignmentMutation(userSlug, orgSlug)
  const patchMut = usePatchFeatureAssignmentMutation(userSlug, orgSlug)
  const revokeMut = useRevokeFeatureAssignmentMutation(userSlug, orgSlug)

  const [assignOpen, setAssignOpen] = useState(false)
  const [featureKey, setFeatureKey] = useState<FeatureKey | ''>('')
  const [allPractices, setAllPractices] = useState(false)
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>([])
  const [reasonCode, setReasonCode] = useState<FeatureAssignmentReasonCode>('role_responsibility')
  const [note, setNote] = useState('')

  const [editTarget, setEditTarget] = useState<FeatureAssignmentResponse | null>(null)
  const [editAllPractices, setEditAllPractices] = useState(false)
  const [editSelectedSlugs, setEditSelectedSlugs] = useState<string[]>([])

  const [revokeTarget, setRevokeTarget] = useState<FeatureAssignmentResponse | null>(null)

  const isSelf = session?.principal.slug === userSlug
  const data = query.data
  const assignments = data?.assignments ?? []
  const networkPractices = data?.networkPractices ?? []
  const eligibleFeatureKeys = data?.eligibleFeatureKeys ?? []
  const assignedKeys = new Set(assignments.map((a) => a.featureKey))
  const assignableKeys = eligibleFeatureKeys.filter((k) => !assignedKeys.has(k))
  const practiceList = data?.assignmentScope === 'practice-list'
  const wholeOrg = !practiceList

  if (query.isSuccess && eligibleFeatureKeys.length === 0 && assignments.length === 0) {
    return null
  }

  function openAssign() {
    setFeatureKey(assignableKeys[0] ?? '')
    setAllPractices(!practiceList)
    setSelectedSlugs([])
    setReasonCode('role_responsibility')
    setNote('')
    setAssignOpen(true)
  }

  function openEdit(a: FeatureAssignmentResponse) {
    setEditTarget(a)
    setEditAllPractices(a.allPractices)
    setEditSelectedSlugs(a.practices.map((p) => p.slug))
  }

  async function submitCreate() {
    if (featureKey === '') return
    const practices: CreateFeatureAssignmentRequest['practices'] = allPractices
      ? 'all'
      : selectedSlugs
    if (practices !== 'all' && practices.length === 0) {
      toast.error('Select at least one practice or choose Entire network.')
      return
    }
    try {
      await createMut.mutateAsync({
        featureKey,
        practices,
        reasonCode,
        note: note.trim().length > 0 ? note.trim() : null,
      })
      toast.success(`Assigned ${featureLabel(featureKey)}.`)
      setAssignOpen(false)
    } catch (err) {
      toast.error(errorDetail(err, 'Could not assign feature.'))
    }
  }

  async function submitEdit() {
    if (editTarget == null) return
    const practices: CreateFeatureAssignmentRequest['practices'] = editAllPractices
      ? 'all'
      : editSelectedSlugs
    if (practices !== 'all' && practices.length === 0) {
      toast.error('Select at least one practice or choose Entire network.')
      return
    }
    try {
      await patchMut.mutateAsync({
        slug: editTarget.slug,
        body: { practices },
      })
      toast.success(`Updated practice scope for ${featureLabel(editTarget.featureKey)}.`)
      setEditTarget(null)
    } catch (err) {
      toast.error(errorDetail(err, 'Could not update practice scope.'))
    }
  }

  async function confirmRevoke() {
    if (revokeTarget == null) return
    try {
      await revokeMut.mutateAsync(revokeTarget.slug)
      toast.success(`Revoked ${featureLabel(revokeTarget.featureKey)}.`)
      setRevokeTarget(null)
    } catch (err) {
      toast.error(errorDetail(err, 'Could not revoke assignment.'))
    }
  }

  const assignDisabledReason = isSelf
    ? 'You cannot assign network features to yourself.'
    : assignableKeys.length === 0
      ? eligibleFeatureKeys.length === 0
        ? 'This user’s network role is not eligible for any per-person features.'
        : 'All eligible per-person features are already assigned.'
      : null

  const assignButton = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={assignDisabledReason != null || query.isLoading || query.isError}
      onClick={openAssign}
    >
      Assign feature
    </Button>
  )

  return (
    <div className="mt-2 rounded-md border p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium">Assigned features</p>
          <p className="text-muted-foreground text-xs">
            {wholeOrg
              ? `Per-person grants on ${orgName}.`
              : `Per-person grants scoped to practices in ${orgName}.`}
          </p>
        </div>
        {assignDisabledReason != null ? (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <span tabIndex={0}>{assignButton}</span>
              </TooltipTrigger>
              <TooltipContent>{assignDisabledReason}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        ) : (
          assignButton
        )}
      </div>

      {query.isLoading ? (
        <p className="text-muted-foreground text-xs">Loading assigned features…</p>
      ) : query.isError ? (
        <QueryError
          message="Could not load assigned features."
          onRetry={() => void query.refetch()}
        />
      ) : assignments.length === 0 ? (
        <p className="text-muted-foreground text-xs">No features assigned yet.</p>
      ) : (
        <ul className="space-y-2">
          {assignments.map((a) => (
            <li
              key={a.slug}
              className="flex flex-wrap items-start justify-between gap-2 rounded border px-2.5 py-2 text-xs"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-medium">{featureLabel(a.featureKey)}</span>
                  <Badge variant="outline">{REASON_LABELS[a.reasonCode] ?? a.reasonCode}</Badge>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {a.allPractices ? (
                    <Badge variant="secondary">
                      {wholeOrg ? 'Entire organization' : 'Entire network'}
                    </Badge>
                  ) : (
                    a.practices.map((p) => (
                      <Badge key={p.slug} variant="secondary">
                        {p.name}
                      </Badge>
                    ))
                  )}
                </div>
                <p className="text-muted-foreground">
                  Assigned {formatShortDate(a.grantedAt)}
                  {a.grantedBy != null ? ` by ${a.grantedBy.name}` : ''} via {a.grantedVia}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {wholeOrg ? null : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isSelf || patchMut.isPending}
                    onClick={() => openEdit(a)}
                  >
                    Edit practices
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-destructive"
                  disabled={revokeMut.isPending}
                  onClick={() => setRevokeTarget(a)}
                >
                  Revoke
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Assign feature</DialogTitle>
            <DialogDescription>
              {wholeOrg
                ? `Grant a per-person feature on ${orgName}.`
                : `Grant a per-person feature on ${orgName} and choose which practices it covers.`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor={`assign-feature-${orgSlug}`}>Feature</Label>
              <Select value={featureKey} onValueChange={(v) => setFeatureKey(v as FeatureKey)}>
                <SelectTrigger id={`assign-feature-${orgSlug}`}>
                  <SelectValue placeholder="Select feature" />
                </SelectTrigger>
                <SelectContent>
                  {assignableKeys.map((k) => (
                    <SelectItem key={k} value={k}>
                      {featureLabel(k)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {wholeOrg ? null : (
              <PracticeScopePicker
                idPrefix={`assign-${orgSlug}`}
                allPractices={allPractices}
                selectedSlugs={selectedSlugs}
                networkPractices={networkPractices}
                disabled={createMut.isPending}
                onChange={(next) => {
                  setAllPractices(next.allPractices)
                  setSelectedSlugs(next.selectedSlugs)
                }}
              />
            )}

            <div className="space-y-1.5">
              <Label htmlFor={`assign-reason-${orgSlug}`}>Reason</Label>
              <Select
                value={reasonCode}
                onValueChange={(v) => setReasonCode(v as FeatureAssignmentReasonCode)}
              >
                <SelectTrigger id={`assign-reason-${orgSlug}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FEATURE_ASSIGNMENT_REASON_CODES.map((code) => (
                    <SelectItem key={code} value={code}>
                      {REASON_LABELS[code]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={`assign-note-${orgSlug}`}>Note (optional)</Label>
              <Textarea
                id={`assign-note-${orgSlug}`}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={500}
                rows={2}
                placeholder="Context for this grant (stored on the assignment, never copied into audit logs)."
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAssignOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={
                createMut.isPending ||
                featureKey === '' ||
                (!allPractices && selectedSlugs.length === 0)
              }
              onClick={() => void submitCreate()}
            >
              {createMut.isPending ? 'Assigning…' : 'Assign'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={editTarget != null}
        onOpenChange={(open) => {
          if (!open) setEditTarget(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit practice scope</DialogTitle>
            <DialogDescription>
              {editTarget != null
                ? `Choose which practices ${featureLabel(editTarget.featureKey)} covers on ${orgName}.`
                : null}
            </DialogDescription>
          </DialogHeader>
          <PracticeScopePicker
            idPrefix={`edit-${orgSlug}`}
            allPractices={editAllPractices}
            selectedSlugs={editSelectedSlugs}
            networkPractices={networkPractices}
            disabled={patchMut.isPending}
            onChange={(next) => {
              setEditAllPractices(next.allPractices)
              setEditSelectedSlugs(next.selectedSlugs)
            }}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={patchMut.isPending || (!editAllPractices && editSelectedSlugs.length === 0)}
              onClick={() => void submitEdit()}
            >
              {patchMut.isPending ? 'Saving…' : 'Save practices'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={revokeTarget != null}
        onOpenChange={(open) => {
          if (!open) setRevokeTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke feature assignment?</AlertDialogTitle>
            <AlertDialogDescription>
              {revokeTarget != null
                ? `This removes ${featureLabel(revokeTarget.featureKey)} from this user on ${orgName} immediately.`
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => void confirmRevoke()}
            >
              Revoke
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
