import { OrgForm } from '@/components/admin/orgs/OrgForm'
import { HipaaBaBadge } from '@/components/common/HipaaBaBadge'
import { useApiClient } from '@/providers/ApiClientProvider'
import { PLATFORM_ORG_TYPE_CODE } from '@/lib/platformAdmin'
import { formatDateTime } from '@/lib/format'
import {
  formatOrgTypeLabel,
  isPracticeOrgTypeCode,
  RELATIONSHIP_CONTEXT_BY_KEY,
  type OrgResponse,
} from '@quiver/types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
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
import { Stethoscope, ChevronRight } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'

const HOLDING_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code
const PORTFOLIO_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code

type OrgOverviewPanelProps = {
  org: OrgResponse
  showHipaaBaBadge: boolean
  /** Full org directory for resolving parent names in the lineage breadcrumb. */
  orgDirectory?: OrgResponse[]
  headerActions?: ReactNode
}

/** Hard ceiling for the lineage walk; matches CrossOrgAccessResolver.MAX_HIERARCHICAL_DEPTH. */
const LINEAGE_MAX_DEPTH = 5

export function OrgOverviewPanel({
  org,
  showHipaaBaBadge,
  orgDirectory,
  headerActions,
}: OrgOverviewPanelProps) {
  const [editOpen, setEditOpen] = useState(false)
  const [deactivateOpen, setDeactivateOpen] = useState(false)
  const client = useApiClient()
  const qc = useQueryClient()

  const byId = useMemo(() => {
    const m = new Map<number, OrgResponse>()
    for (const o of orgDirectory ?? []) {
      m.set(o.id, o)
    }
    return m
  }, [orgDirectory])

  /**
   * Map of childOrgId → first active hierarchical parent (holding or portfolio), built from a
   * global fetch so we can walk the lineage chain past the immediate parent. The fetch is shared
   * across panels via the `['org-relationships', 'hierarchical-parents']` cache key.
   */
  const parentMapQuery = useQuery({
    queryKey: ['org-relationships', 'hierarchical-parents'],
    staleTime: 30_000,
    queryFn: async (): Promise<Map<number, number>> => {
      const [holdingRows, portfolioRows] = await Promise.all([
        client.orgRelationships.list({ context: HOLDING_CONTEXT_CODE }),
        client.orgRelationships.list({ context: PORTFOLIO_CONTEXT_CODE }),
      ])
      const m = new Map<number, number>()
      for (const r of [...holdingRows, ...portfolioRows]) {
        if (r.deactivatedAt != null) continue
        if (!m.has(r.targetOrgId)) {
          m.set(r.targetOrgId, r.sourceOrgId)
        }
      }
      return m
    },
  })

  const ancestors = useMemo(() => {
    const parentMap = parentMapQuery.data
    if (parentMap == null) return [] as OrgResponse[]
    const result: OrgResponse[] = []
    const seen = new Set<number>([org.id])
    let currentId: number | undefined = parentMap.get(org.id)
    for (let depth = 0; depth < LINEAGE_MAX_DEPTH && currentId != null; depth++) {
      if (seen.has(currentId)) break
      seen.add(currentId)
      const parent = byId.get(currentId)
      if (parent == null) break
      result.unshift(parent)
      currentId = parentMap.get(currentId)
    }
    return result
  }, [parentMapQuery.data, org.id, byId])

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

  const typeName = formatOrgTypeLabel(org.type, org.isPracticeGroup)
  const deactivated = org.deactivatedAt != null
  const isPlatformOrg = org.type === PLATFORM_ORG_TYPE_CODE
  const isPractice = isPracticeOrgTypeCode(org.type)

  return (
    <>
      <Card id="org-overview" className="scroll-mt-4" data-slug={org.slug}>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 space-y-0">
          <div className="space-y-1">
            {ancestors.length > 0 ? (
              <div className="text-muted-foreground flex flex-wrap items-center gap-0.5 text-xs">
                {ancestors.map((ancestor, i) => (
                  <span key={ancestor.id} className="flex items-center gap-0.5">
                    {i > 0 ? <ChevronRight className="size-3" aria-hidden /> : null}
                    <Link
                      to={`/admin/orgs/${encodeURIComponent(ancestor.slug)}`}
                      className="hover:text-foreground underline-offset-2 hover:underline"
                      data-slug={ancestor.slug}
                    >
                      {ancestor.name}
                    </Link>
                  </span>
                ))}
                <ChevronRight className="size-3" aria-hidden />
              </div>
            ) : null}
            <CardTitle className="flex flex-wrap items-center gap-2 text-xl">
              {org.name}
              {org.isPracticeGroup ? (
                <Badge variant="secondary" className="gap-1 text-xs font-normal">
                  <Stethoscope className="size-3" aria-hidden />
                  Practice group
                </Badge>
              ) : null}
              {showHipaaBaBadge ? <HipaaBaBadge /> : null}
            </CardTitle>
          </div>
          <div className="flex flex-wrap gap-2">
            {headerActions}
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
            <div className="font-medium">{formatDateTime(org.updatedAt)}</div>
          </div>
          {isPractice || org.isPracticeGroup ? (
            <div>
              <div className="text-muted-foreground">Operating units</div>
              <Link
                to={`/admin/orgs/${encodeURIComponent(org.slug)}/operating-units`}
                className="font-medium underline-offset-2 hover:underline"
              >
                View and edit
              </Link>
            </div>
          ) : null}
          {isPractice ? (
            <div>
              <div className="text-muted-foreground">Location tags</div>
              <Link
                to={`/admin/orgs/${encodeURIComponent(org.slug)}/location-tags`}
                className="font-medium underline-offset-2 hover:underline"
              >
                View and edit
              </Link>
            </div>
          ) : null}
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
              Members lose access and all of this organization's relationships end. Reactivating it
              won't bring them back; an operator re-adds each one.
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
