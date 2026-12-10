import { CopyableField } from '@/components/common/CopyableField'
import { ExternalCredentialForm } from '@/components/operational/ExternalCredentialForm'
import {
  useDeactivateExternalCredentialMutation,
  useExternalCredentialRotations,
  useRevealExternalCredentialMutation,
  useRotateExternalCredentialMutation,
} from '@/hooks/useExternalCredentials'
import type { ExternalCredentialResponse } from '@quiver/types'
import { ApiError } from '@quiver/api-client'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Eye, History, KeyRound, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

function formatWhen(iso: string | null): string {
  if (iso == null) return '—'
  try {
    return new Date(iso).toLocaleString()
  } catch {
    return iso
  }
}

function apiErrorMessage(e: unknown, fallback: string): string {
  return e instanceof ApiError ? (e.detail ?? e.title) : fallback
}

type ExternalCredentialRowActionsProps = {
  credential: ExternalCredentialResponse
}

/**
 * Per-row manage actions + dialogs for an external credential (edit / reveal / rotate /
 * history / deactivate). Used by the host panel and the Directory registry.
 */
export function ExternalCredentialRowActions({ credential }: ExternalCredentialRowActionsProps) {
  const deactivated = credential.deactivatedAt != null
  // Missing flags (older API during deploy) default to show; the server remains the authority.
  const showReveal = credential.canReveal !== false
  // Non-vendor Edit/Rotate/Deactivate stay visible per QVR-203 scope (OQ-R2-1); only vendor rows
  // hide write actions when the server marks canWrite === false.
  const showWriteActions = credential.hostType !== 'vendor' || credential.canWrite !== false
  const rotateMut = useRotateExternalCredentialMutation()
  const revealMut = useRevealExternalCredentialMutation()
  const deactivateMut = useDeactivateExternalCredentialMutation()

  const [editOpen, setEditOpen] = useState(false)
  const [rotateOpen, setRotateOpen] = useState(false)
  const [rotatePassword, setRotatePassword] = useState('')
  const [rotateUsername, setRotateUsername] = useState('')
  const [rotateNote, setRotateNote] = useState('')

  const [revealOpen, setRevealOpen] = useState(false)
  const [revealedPassword, setRevealedPassword] = useState<string | null>(null)
  const [revealedUsername, setRevealedUsername] = useState<string | null>(null)

  const [historyOpen, setHistoryOpen] = useState(false)
  const [pendingRemove, setPendingRemove] = useState(false)

  const rotationsQuery = useExternalCredentialRotations(historyOpen ? credential.slug : undefined)

  useEffect(() => {
    if (!revealOpen) {
      setRevealedPassword(null)
      setRevealedUsername(null)
    }
  }, [revealOpen])

  async function onRotate() {
    if (rotatePassword.length < 8) {
      toast.error('Password must be at least 8 characters.')
      return
    }
    try {
      await rotateMut.mutateAsync({
        slug: credential.slug,
        body: {
          password: rotatePassword,
          username: rotateUsername.trim().length > 0 ? rotateUsername.trim() : null,
          note: rotateNote.trim().length > 0 ? rotateNote.trim() : null,
        },
      })
      toast.success('Password rotated.')
      setRotateOpen(false)
      setRotatePassword('')
      setRotateUsername('')
      setRotateNote('')
    } catch (e) {
      toast.error(apiErrorMessage(e, 'Could not rotate password.'))
    }
  }

  async function onRevealConfirm() {
    try {
      const secret = await revealMut.mutateAsync(credential.slug)
      setRevealedPassword(secret.password)
      setRevealedUsername(secret.username)
    } catch (e) {
      toast.error(apiErrorMessage(e, 'Could not reveal password.'))
    }
  }

  async function onDeactivate() {
    try {
      await deactivateMut.mutateAsync(credential.slug)
      toast.success('Credential deactivated.')
      setPendingRemove(false)
    } catch (e) {
      toast.error(apiErrorMessage(e, 'Could not deactivate credential.'))
    }
  }

  return (
    <>
      {deactivated ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={`History ${credential.label}`}
          onClick={() => setHistoryOpen(true)}
        >
          <History className="size-4" />
        </Button>
      ) : (
        <div className="flex justify-end gap-1">
          {showWriteActions ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={`Edit ${credential.label}`}
              onClick={() => setEditOpen(true)}
            >
              <Pencil className="size-4" />
            </Button>
          ) : null}
          {showReveal ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={`Reveal ${credential.label}`}
              onClick={() => setRevealOpen(true)}
            >
              <Eye className="size-4" />
            </Button>
          ) : null}
          {showWriteActions ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={`Rotate ${credential.label}`}
              onClick={() => {
                setRotateUsername(credential.username ?? '')
                setRotatePassword('')
                setRotateNote('')
                setRotateOpen(true)
              }}
            >
              <KeyRound className="size-4" />
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={`History ${credential.label}`}
            onClick={() => setHistoryOpen(true)}
          >
            <History className="size-4" />
          </Button>
          {showWriteActions ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={`Deactivate ${credential.label}`}
              onClick={() => setPendingRemove(true)}
            >
              <Trash2 className="size-4" />
            </Button>
          ) : null}
        </div>
      )}

      <ExternalCredentialForm
        open={editOpen}
        onOpenChange={setEditOpen}
        hostType={credential.hostType}
        hostSlug={credential.hostSlug}
        credential={credential}
      />

      <Dialog
        open={rotateOpen}
        onOpenChange={(open) => {
          if (!open) setRotateOpen(false)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rotate password</DialogTitle>
            <DialogDescription>
              Replace the stored password for {credential.label}. Prior passwords are not kept.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="grid gap-2">
              <Label htmlFor={`ec-rotate-user-${credential.slug}`}>Username</Label>
              <Input
                id={`ec-rotate-user-${credential.slug}`}
                value={rotateUsername}
                onChange={(e) => setRotateUsername(e.target.value)}
                autoComplete="off"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`ec-rotate-pass-${credential.slug}`}>New password</Label>
              <Input
                id={`ec-rotate-pass-${credential.slug}`}
                type="password"
                value={rotatePassword}
                onChange={(e) => setRotatePassword(e.target.value)}
                autoComplete="new-password"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`ec-rotate-note-${credential.slug}`}>Rotation note</Label>
              <Input
                id={`ec-rotate-note-${credential.slug}`}
                value={rotateNote}
                onChange={(e) => setRotateNote(e.target.value)}
                placeholder="Optional reason"
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRotateOpen(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={rotateMut.isPending} onClick={() => void onRotate()}>
              {rotateMut.isPending ? 'Saving…' : 'Rotate'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={revealOpen}
        onOpenChange={(open) => {
          if (!open) {
            setRevealOpen(false)
            setRevealedPassword(null)
            setRevealedUsername(null)
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reveal password</DialogTitle>
            <DialogDescription>
              Revealing is audited. Copy what you need, then close this dialog.
            </DialogDescription>
          </DialogHeader>
          {revealedPassword == null ? (
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRevealOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={revealMut.isPending}
                onClick={() => void onRevealConfirm()}
              >
                {revealMut.isPending ? 'Loading…' : 'Reveal'}
              </Button>
            </DialogFooter>
          ) : (
            <div className="grid gap-4 py-2">
              <CopyableField
                id={`ec-reveal-user-${credential.slug}`}
                label="Username"
                value={revealedUsername ?? '—'}
              />
              <CopyableField
                id={`ec-reveal-pass-${credential.slug}`}
                label="Password"
                value={revealedPassword}
              />
              <DialogFooter>
                <Button
                  type="button"
                  onClick={() => {
                    setRevealOpen(false)
                    setRevealedPassword(null)
                    setRevealedUsername(null)
                  }}
                >
                  Done
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={historyOpen}
        onOpenChange={(open) => {
          if (!open) setHistoryOpen(false)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Rotation history</DialogTitle>
            <DialogDescription>
              Who rotated {credential.label} and when. Prior password values are not stored.
            </DialogDescription>
          </DialogHeader>
          {rotationsQuery.isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : rotationsQuery.isError ? (
            <p className="text-destructive text-sm">Failed to load history.</p>
          ) : (rotationsQuery.data ?? []).length === 0 ? (
            <p className="text-muted-foreground text-sm">No rotations recorded.</p>
          ) : (
            <ul className="max-h-72 space-y-3 overflow-y-auto text-sm">
              {(rotationsQuery.data ?? []).map((r) => (
                <li key={r.id} className="border-b pb-2 last:border-0">
                  <div className="font-medium">{formatWhen(r.rotatedAt)}</div>
                  <div className="text-muted-foreground">
                    By {r.rotatedByUserSlug ?? 'unknown'} · preview{' '}
                    <span className="font-mono">{r.passwordPreview}</span>
                  </div>
                  {r.note != null && r.note.length > 0 ? (
                    <div className="mt-1">{r.note}</div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={pendingRemove}
        onOpenChange={(open) => {
          if (!open) setPendingRemove(false)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Deactivate credential</DialogTitle>
            <DialogDescription>
              Erases the stored encrypted password. Rotation history is kept. This cannot be undone
              without creating a new credential.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPendingRemove(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deactivateMut.isPending}
              onClick={() => void onDeactivate()}
            >
              {deactivateMut.isPending ? 'Deactivating…' : 'Deactivate'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

export { formatWhen }
