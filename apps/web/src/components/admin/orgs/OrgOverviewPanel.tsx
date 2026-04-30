import { OrgForm } from '@/components/admin/orgs/OrgForm'
import { HipaaBaBadge } from '@/components/common/HipaaBaBadge'
import { useApiClient } from '@/providers/ApiClientProvider'
import { PLATFORM_ORG_TYPE_CODE } from '@/lib/platformAdmin'
import type { OrgResponse } from '@quiver/types'
import { ORG_TYPE_BY_CODE } from '@quiver/types'
import { useMutation, useQueryClient } from '@tanstack/react-query'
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
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { useState } from 'react'
import { toast } from 'sonner'

type OrgOverviewPanelProps = {
  org: OrgResponse
  showHipaaBaBadge: boolean
}

export function OrgOverviewPanel({ org, showHipaaBaBadge }: OrgOverviewPanelProps) {
  const [editOpen, setEditOpen] = useState(false)
  const [deactivateOpen, setDeactivateOpen] = useState(false)
  const client = useApiClient()
  const qc = useQueryClient()

  const deactivateMut = useMutation({
    mutationFn: () => client.orgs.deactivate(org.slug),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['orgs'] })
      await qc.invalidateQueries({ queryKey: ['org', org.slug] })
      await qc.invalidateQueries({ queryKey: ['org-relationships'] })
      toast.success('Organization deactivated.')
      setDeactivateOpen(false)
    },
    onError: () => {
      toast.error('Could not deactivate organization.')
    },
  })

  const reactivateMut = useMutation({
    mutationFn: () => client.orgs.update(org.slug, { deactivatedAt: null }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['orgs'] })
      await qc.invalidateQueries({ queryKey: ['org', org.slug] })
      toast.success('Organization reactivated.')
    },
    onError: () => {
      toast.error('Could not reactivate organization.')
    },
  })

  const typeName = ORG_TYPE_BY_CODE.get(org.type)?.name ?? String(org.type)
  const deactivated = org.deactivatedAt != null
  const isPlatformOrg = org.type === PLATFORM_ORG_TYPE_CODE

  return (
    <>
      <Card id="org-overview" className="scroll-mt-4">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 space-y-0">
          <div className="space-y-1">
            <CardTitle className="flex flex-wrap items-center gap-2 text-xl">
              {org.name}
              {showHipaaBaBadge ? <HipaaBaBadge /> : null}
            </CardTitle>
            <p className="text-muted-foreground font-mono text-sm">{org.slug}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setEditOpen(true)}>
              Edit
            </Button>
            {deactivated ? (
              <Button
                type="button"
                size="sm"
                disabled={reactivateMut.isPending}
                onClick={() => reactivateMut.mutate()}
              >
                {reactivateMut.isPending ? 'Working…' : 'Reactivate'}
              </Button>
            ) : isPlatformOrg ? null : (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => setDeactivateOpen(true)}
              >
                Deactivate
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <div className="text-muted-foreground">Type</div>
            <div className="font-medium">{typeName}</div>
          </div>
          <div>
            <div className="text-muted-foreground">Status</div>
            <div>
              {deactivated ? (
                <Badge variant="outline">Deactivated</Badge>
              ) : (
                <Badge variant="secondary">Active</Badge>
              )}
            </div>
          </div>
          <div>
            <div className="text-muted-foreground">HIPAA covered entity</div>
            <div className="font-medium">{org.isHipaaCe ? 'Yes' : 'No'}</div>
          </div>
          <div>
            <div className="text-muted-foreground">Updated</div>
            <div className="font-medium">{new Date(org.updatedAt).toLocaleString()}</div>
          </div>
        </CardContent>
      </Card>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit organization</DialogTitle>
          </DialogHeader>
          <OrgForm
            mode="edit"
            org={org}
            onSuccess={() => setEditOpen(false)}
            onCancel={() => setEditOpen(false)}
          />
        </DialogContent>
      </Dialog>

      <AlertDialog open={deactivateOpen} onOpenChange={setDeactivateOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate this organization?</AlertDialogTitle>
            <AlertDialogDescription>
              Members may lose access until the organization is reactivated.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault()
                deactivateMut.mutate()
              }}
            >
              Deactivate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
