import type { OrgRelationshipsBundle } from '@/hooks/useOrgRelationships'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { OrgRelationshipResponse, OrgResponse } from '@quiver/types'
import {
  RELATIONSHIP_CONTEXT_BY_CODE,
  RELATIONSHIP_CONTEXT_BY_KEY,
  relationshipViewerRoleLabel,
} from '@quiver/types'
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { Link } from 'react-router-dom'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { AddRelationshipDialog } from './AddRelationshipDialog'
import { RelationshipTypesHelp } from './RelationshipTypesHelp'
import {
  deriveRelationshipCreationActions,
  type RelationshipCreationPreset,
} from './relationshipCreationActions'

const PORTFOLIO_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const HOLDING_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code

type RelationshipsPanelProps = {
  org: OrgResponse
  bundle: OrgRelationshipsBundle | undefined
  orgDirectory: OrgResponse[]
  isLoading: boolean
  /**
   * When true, omit the section title/description (parent supplies them in a `CardHeader`).
   */
  embedded?: boolean
  /**
   * When set with `onCreationPresetChange`, creation buttons live in the parent and preset state
   * is controlled (org detail card header).
   */
  creationPreset?: RelationshipCreationPreset | null
  onCreationPresetChange?: (preset: RelationshipCreationPreset | null) => void
}

type RowModel = {
  rel: OrgRelationshipResponse
  viewerIsSource: boolean
  counterpart: OrgResponse | undefined
}

function toRows(org: OrgResponse, rels: OrgRelationshipResponse[]): RowModel[] {
  return rels.map((rel) => {
    const viewerIsSource = rel.sourceOrgId === org.id
    return {
      rel,
      viewerIsSource,
      counterpart: undefined,
    }
  })
}

function attachCounterparts(
  rows: RowModel[],
  org: OrgResponse,
  byId: Map<number, OrgResponse>,
): RowModel[] {
  return rows.map((row) => {
    const cid = row.rel.sourceOrgId === org.id ? row.rel.targetOrgId : row.rel.sourceOrgId
    return { ...row, counterpart: byId.get(cid) }
  })
}

export function RelationshipsPanel({
  org,
  bundle,
  orgDirectory,
  isLoading,
  embedded = false,
  creationPreset: creationPresetProp,
  onCreationPresetChange,
}: RelationshipsPanelProps) {
  const controlled = onCreationPresetChange != null
  const [internalPreset, setInternalPreset] = useState<RelationshipCreationPreset | null>(null)
  const creationPreset = controlled ? (creationPresetProp ?? null) : internalPreset
  const setCreationPreset = controlled ? onCreationPresetChange : setInternalPreset
  const [removeSlug, setRemoveSlug] = useState<string | null>(null)
  const client = useApiClient()
  const qc = useQueryClient()

  const byId = useMemo(() => new Map(orgDirectory.map((o) => [o.id, o])), [orgDirectory])

  const rows = useMemo(() => {
    const rels = bundle?.relationships ?? []
    return attachCounterparts(toRows(org, rels), org, byId)
  }, [bundle?.relationships, org, byId])

  const removingRow =
    removeSlug != null ? rows.find((row) => row.rel.slug === removeSlug) : undefined
  const removingPortfolio = removingRow?.rel.context === PORTFOLIO_CONTEXT_CODE
  const removingHolding = removingRow?.rel.context === HOLDING_CONTEXT_CODE

  const creationActions = useMemo(() => deriveRelationshipCreationActions(org.type), [org.type])

  const removeMut = useMutation({
    mutationFn: (slug: string) => client.orgRelationships.remove(slug),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['org-relationships'] })
      await qc.invalidateQueries({ queryKey: ['orgNetwork'] })
      toast.success('Relationship removed.')
      setRemoveSlug(null)
    },
    onError: () => {
      toast.error('Could not remove relationship.')
    },
  })

  if (isLoading) {
    return <p className="text-muted-foreground text-sm">Loading relationships…</p>
  }

  return (
    <div className="flex flex-col gap-6">
      {!embedded ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-1.5">
            <h3 className="text-base font-medium">Relationships</h3>
            <RelationshipTypesHelp variant="icon" />
          </div>
          {!controlled && creationActions.length > 0 ? (
            <div className="flex max-w-full flex-wrap justify-end gap-2">
              {creationActions.map((action) => (
                <Button key={action.id} type="button" onClick={() => setCreationPreset(action)}>
                  {action.title}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      <RelationshipSection rows={rows} org={org} onRemove={setRemoveSlug} />

      <AddRelationshipDialog
        preset={creationPreset}
        onOpenChange={(o) => {
          if (!o) {
            setCreationPreset(null)
          }
        }}
        currentOrg={org}
        orgDirectory={orgDirectory}
      />

      <AlertDialog open={removeSlug != null} onOpenChange={(o) => !o && setRemoveSlug(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove relationship?</AlertDialogTitle>
            <AlertDialogDescription>
              {removingPortfolio
                ? 'This ends the active portfolio link. The record is kept for history; you can assign a new portfolio parent afterward.'
                : removingHolding
                  ? 'This detaches the network from its parent network. Descendant networks and practices remain, but the parent network loses cross-org access along this path.'
                  : 'This cannot be undone.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                if (removeSlug != null) {
                  removeMut.mutate(removeSlug)
                }
              }}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function RelationshipSection({
  rows,
  org,
  onRemove,
}: {
  rows: RowModel[]
  org: OrgResponse
  onRemove: (slug: string) => void
}) {
  return (
    <div className="space-y-2">
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">None yet.</p>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Organization</TableHead>
                <TableHead>Relationship type</TableHead>
                <TableHead>This org's role</TableHead>
                <TableHead>HIPAA BA</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(({ rel, viewerIsSource, counterpart }) => {
                const ctxDef = RELATIONSHIP_CONTEXT_BY_CODE.get(rel.context)
                const ctxName = ctxDef?.name ?? 'Unknown type'
                const roleLabel = relationshipViewerRoleLabel(rel.context, viewerIsSource)
                const slug =
                  counterpart?.slug ??
                  `id:${rel.sourceOrgId === org.id ? rel.targetOrgId : rel.sourceOrgId}`
                return (
                  <TableRow key={rel.id}>
                    <TableCell>
                      {counterpart != null ? (
                        <Link
                          className="text-primary font-medium underline-offset-4 hover:underline"
                          to={`/admin/orgs/${encodeURIComponent(counterpart.slug)}`}
                        >
                          {counterpart.name}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">Unknown org</span>
                      )}
                      <div className="text-muted-foreground font-mono text-xs">{slug}</div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{ctxName}</Badge>
                    </TableCell>
                    <TableCell>{roleLabel}</TableCell>
                    <TableCell>
                      {rel.isHipaaBa ? <Badge variant="secondary">Yes</Badge> : '—'}
                    </TableCell>
                    <TableCell className="text-muted-foreground whitespace-nowrap text-sm">
                      {new Date(rel.createdAt).toLocaleString()}
                    </TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onRemove(rel.slug)}
                      >
                        Remove
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
