import { EmptyState } from '@/components/common/EmptyState'
import { RemoveDocumentDialog } from '@/components/operational/RemoveDocumentDialog'
import { useDownloadDocument, useOrgDocuments } from '@/hooks/useDocuments'
import type { DocumentResponse } from '@quiver/types'
import { DOCUMENT_HOST_TYPE_BY_KEY, DOCUMENT_TYPE_BY_KEY } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { FolderOpen } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { formatDate } from '@/lib/format'

function formatBytes(n: number | null): string {
  if (n == null) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

export function OrgDocumentsView() {
  const [showDeactivated, setShowDeactivated] = useState(false)
  const [pendingRemove, setPendingRemove] = useState<DocumentResponse | null>(null)
  const listQuery = useOrgDocuments(showDeactivated)
  const download = useDownloadDocument()

  const rows = useMemo(() => listQuery.data ?? [], [listQuery.data])

  async function onDownload(doc: DocumentResponse) {
    try {
      await download(doc)
    } catch {
      toast.error('Could not download document.')
    }
  }

  if (listQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (listQuery.isError) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Failed to load documents.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex items-center gap-2 pb-2">
          <Switch
            id="show-deactivated-docs"
            checked={showDeactivated}
            onCheckedChange={setShowDeactivated}
          />
          <Label htmlFor="show-deactivated-docs" className="cursor-pointer text-sm font-normal">
            Load deactivated
          </Label>
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title="No documents yet"
          description="Upload reference documents from a practice, location, equipment, contract, or license."
        />
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Title</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Associated with</TableHead>
                <TableHead>Uploaded</TableHead>
                <TableHead>Size</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((d) => (
                <TableRow key={d.slug}>
                  <TableCell>
                    <div className="font-medium">{d.title}</div>
                    <div className="text-muted-foreground text-xs">{d.fileName}</div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary">
                      {DOCUMENT_TYPE_BY_KEY.get(d.documentType)?.name ?? d.documentType}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="text-sm">{d.hostLabel}</div>
                    <div className="text-muted-foreground text-xs">
                      {DOCUMENT_HOST_TYPE_BY_KEY.get(d.hostType)?.name ?? d.hostType}
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {formatDate(d.createdAt)}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {formatBytes(d.byteSize)}
                    {d.deactivatedAt != null ? (
                      <Badge variant="outline" className="ml-2">
                        Deactivated
                      </Badge>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={d.status !== 'stored' || d.deactivatedAt != null}
                        onClick={() => void onDownload(d)}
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
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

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
