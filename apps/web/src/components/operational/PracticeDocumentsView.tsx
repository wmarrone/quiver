import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { RemoveDocumentDialog } from '@/components/operational/RemoveDocumentDialog'
import { useDownloadDocument, usePracticeDocuments } from '@/hooks/useDocuments'
import type { DocumentResponse } from '@quiver/types'
import { DOCUMENT_TYPE_BY_KEY } from '@quiver/types'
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

function formatBytes(n: number | null): string {
  if (n == null) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

type PracticeDocumentsViewProps = {
  ownerPracticeSlug: string
}

export function PracticeDocumentsView({ ownerPracticeSlug }: PracticeDocumentsViewProps) {
  const [showDeactivated, setShowDeactivated] = useState(false)
  const [pendingRemove, setPendingRemove] = useState<DocumentResponse | null>(null)
  const listQuery = usePracticeDocuments(ownerPracticeSlug, showDeactivated)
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
      <QueryError message="Failed to load documents." onRetry={() => void listQuery.refetch()} />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2 pb-2">
        <Switch
          id="show-deactivated-practice-docs"
          checked={showDeactivated}
          onCheckedChange={setShowDeactivated}
        />
        <Label
          htmlFor="show-deactivated-practice-docs"
          className="cursor-pointer text-sm font-normal"
        >
          Load deactivated
        </Label>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title="No practice documents"
          description="Documents attached to this practice’s org profile appear here."
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Title</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Size</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((doc) => (
              <TableRow key={doc.slug}>
                <TableCell className="font-medium">{doc.title}</TableCell>
                <TableCell>
                  {DOCUMENT_TYPE_BY_KEY.get(doc.documentType)?.name ?? doc.documentType}
                </TableCell>
                <TableCell className="text-muted-foreground text-sm">
                  {formatBytes(doc.byteSize)}
                </TableCell>
                <TableCell>
                  {doc.deactivatedAt != null ? (
                    <Badge variant="outline">Deactivated</Badge>
                  ) : (
                    <Badge>Active</Badge>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={doc.deactivatedAt != null}
                      onClick={() => void onDownload(doc)}
                    >
                      Download
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={doc.deactivatedAt != null}
                      onClick={() => setPendingRemove(doc)}
                    >
                      Remove
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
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
