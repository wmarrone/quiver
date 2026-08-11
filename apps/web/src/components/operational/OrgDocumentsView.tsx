import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { RemoveDocumentDialog } from '@/components/operational/RemoveDocumentDialog'
import { UploadDocumentDialog } from '@/components/operational/UploadDocumentDialog'
import { useDownloadDocument, useOrgDocuments } from '@/hooks/useDocuments'
import { formatDate } from '@/lib/format'
import type { DocumentResponse } from '@quiver/types'
import { DOCUMENT_HOST_TYPE_BY_KEY, DOCUMENT_TYPE_BY_KEY } from '@quiver/types'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from '@quiver/core-ui/components/data-table'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import { FolderOpen } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

function formatBytes(n: number | null): string {
  if (n == null) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

export function OrgDocumentsView() {
  const [showDeactivated, setShowDeactivated] = useState(false)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [pendingRemove, setPendingRemove] = useState<DocumentResponse | null>(null)
  const listQuery = useOrgDocuments(showDeactivated)
  const download = useDownloadDocument()

  const rows = useMemo(() => listQuery.data ?? [], [listQuery.data])

  const columns = useMemo((): ColumnDef<DocumentResponse>[] => {
    return [
      {
        id: 'title',
        accessorFn: (d) => `${d.title} ${d.fileName}`,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Title" />,
        cell: ({ row }) => {
          const d = row.original
          return (
            <div>
              <div className="font-medium">{d.title}</div>
              <div className="text-muted-foreground text-xs">{d.fileName}</div>
            </div>
          )
        },
        meta: { label: 'Title' },
      },
      {
        id: 'type',
        accessorFn: (d) => DOCUMENT_TYPE_BY_KEY.get(d.documentType)?.name ?? d.documentType,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Type" />,
        cell: ({ row }) => (
          <Badge variant="secondary">
            {DOCUMENT_TYPE_BY_KEY.get(row.original.documentType)?.name ??
              row.original.documentType}
          </Badge>
        ),
        meta: { label: 'Type' },
      },
      {
        id: 'host',
        accessorFn: (d) =>
          `${d.hostLabel} ${DOCUMENT_HOST_TYPE_BY_KEY.get(d.hostType)?.name ?? d.hostType}`,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Associated with" />
        ),
        cell: ({ row }) => {
          const d = row.original
          return (
            <div>
              <div className="text-sm">{d.hostLabel}</div>
              <div className="text-muted-foreground text-xs">
                {DOCUMENT_HOST_TYPE_BY_KEY.get(d.hostType)?.name ?? d.hostType}
              </div>
            </div>
          )
        },
        meta: { label: 'Associated with' },
      },
      {
        id: 'uploaded',
        accessorKey: 'createdAt',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Uploaded" />,
        cell: ({ row }) => (
          <span className="text-muted-foreground text-sm">
            {formatDate(row.original.createdAt)}
          </span>
        ),
        meta: { label: 'Uploaded' },
      },
      {
        id: 'size',
        accessorFn: (d) => d.byteSize ?? 0,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Size" />,
        cell: ({ row }) => {
          const d = row.original
          return (
            <span className="text-muted-foreground text-sm">
              {formatBytes(d.byteSize)}
              {d.deactivatedAt != null ? (
                <Badge variant="outline" className="ml-2">
                  Deactivated
                </Badge>
              ) : null}
            </span>
          )
        },
        meta: { label: 'Size' },
      },
      {
        id: 'actions',
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const d = row.original
          return (
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={d.status !== 'stored' || d.deactivatedAt != null}
                onClick={() => {
                  void (async () => {
                    try {
                      await download(d)
                    } catch {
                      toast.error('Could not download document.')
                    }
                  })()
                }}
              >
                Download
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={d.deactivatedAt != null}
                onClick={() => setPendingRemove(d)}
              >
                Remove
              </Button>
            </div>
          )
        },
        meta: { label: 'Actions' },
      },
    ]
  }, [download])

  if (listQuery.isError) {
    return (
      <QueryError message="Failed to load documents." onRetry={() => void listQuery.refetch()} />
    )
  }

  const toolbar = (
    <div className="flex items-center gap-2">
      <Switch
        id="show-deactivated-docs"
        checked={showDeactivated}
        onCheckedChange={setShowDeactivated}
      />
      <Label htmlFor="show-deactivated-docs" className="cursor-pointer text-sm font-normal">
        Load deactivated
      </Label>
    </div>
  )

  const toolbarEnd = (
    <Button type="button" onClick={() => setUploadOpen(true)}>
      Add document
    </Button>
  )

  return (
    <div className="flex flex-col gap-4">
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => r.slug}
        accessibleName="Documents"
        toolbar={toolbar}
        toolbarEnd={toolbarEnd}
        isLoading={listQuery.isLoading}
        searchPlaceholder="Search documents…"
        initialSorting={[{ id: 'uploaded', desc: true }]}
        emptyState={
          <EmptyState
            icon={FolderOpen}
            title={showDeactivated ? 'No documents match' : 'No documents yet'}
            description={
              showDeactivated
                ? 'Try turning off “Load deactivated” or add a document.'
                : 'Add reference documents and associate them with a practice, location, equipment, contract, or license.'
            }
            noFilterMatches={showDeactivated}
          />
        }
      />

      <UploadDocumentDialog open={uploadOpen} onOpenChange={setUploadOpen} />

      <RemoveDocumentDialog
        document={pendingRemove}
        open={pendingRemove != null}
        onOpenChange={(open) => {
          if (!open) setPendingRemove(null)
        }}
      />
    </div>
  )
}
