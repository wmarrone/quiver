import type { OrgRelationshipsBundle } from '@/hooks/useOrgRelationships'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { OrgRelationshipResponse, OrgResponse } from '@quiver/types'
import { RELATIONSHIP_CONTEXT_BY_CODE } from '@quiver/types'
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
  direction: 'Incoming' | 'Outgoing'
  counterpart: OrgResponse | undefined
}

function toRows(org: OrgResponse, rels: OrgRelationshipResponse[]): RowModel[] {
  return rels.map((rel) => {
    const outgoing = rel.sourceOrgId === org.id
    return {
      rel,
      direction: outgoing ? 'Outgoing' : 'Incoming',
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

  const creationActions = useMemo(() => deriveRelationshipCreationActions(org.type), [org.type])

  const removeMut = useMutation({
    mutationFn: (slug: string) => client.orgRelationships.remove(slug),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['org-relationships'] })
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
            <AlertDialogDescription>This cannot be undone.</AlertDialogDescription>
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
                <TableHead>Counterpart</TableHead>
                <TableHead>Context</TableHead>
                <TableHead>Direction</TableHead>
                <TableHead>HIPAA BA</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(({ rel, direction, counterpart }) => {
                const ctxName =
                  RELATIONSHIP_CONTEXT_BY_CODE.get(rel.context)?.name ?? String(rel.context)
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
                    <TableCell>{direction}</TableCell>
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
