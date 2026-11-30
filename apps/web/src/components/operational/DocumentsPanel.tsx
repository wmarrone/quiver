import { DocumentDropSurface } from '@/components/operational/DocumentDropSurface'
import { DocumentRowActions } from '@/components/operational/DocumentRowActions'
import { RemoveDocumentDialog } from '@/components/operational/RemoveDocumentDialog'
import {
  DOCUMENT_FILE_ACCEPT,
  documentDropHint,
  documentFileRejection,
  singleDroppedFile,
} from '@/components/operational/documentFileSelect'
import {
  DocumentUploadRejected,
  useDocumentsForHost,
  useUploadDocumentMutation,
} from '@/hooks/useDocuments'
import type { DocumentHostTypeKey, DocumentResponse, DocumentTypeKey } from '@quiver/types'
import { DOCUMENT_TYPES, documentMaxSizeLabel } from '@quiver/types'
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
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@quiver/core-ui/components/ui/sheet'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { Textarea } from '@quiver/core-ui/components/ui/textarea'
import { FileUp } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

function formatBytes(n: number | null): string {
  if (n == null) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

function documentTypeLabel(key: string): string {
  return DOCUMENT_TYPES.find((t) => t.key === key)?.name ?? key
}

type DocumentsPanelProps = {
  hostType: DocumentHostTypeKey
  hostSlug: string
  hostLabel: string
  /** When true, render inline (no sheet). Default false uses sheet controlled by open/onOpenChange. */
  inline?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

function DocumentsListBody({
  hostType,
  hostSlug,
}: {
  hostType: DocumentHostTypeKey
  hostSlug: string
}) {
  const listQuery = useDocumentsForHost(hostType, hostSlug)
  const uploadMut = useUploadDocumentMutation()

  const [uploadOpen, setUploadOpen] = useState(false)
  const [pendingRemove, setPendingRemove] = useState<DocumentResponse | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [documentType, setDocumentType] = useState<DocumentTypeKey>('other')
  const [notes, setNotes] = useState('')

  const rows = useMemo(() => listQuery.data ?? [], [listQuery.data])

  function resetUploadForm() {
    setFile(null)
    setTitle('')
    setDocumentType('other')
    setNotes('')
  }

  async function onUpload() {
    if (file == null) {
      toast.error('Choose a file.')
      return
    }
    const rejection = documentFileRejection(file)
    if (rejection != null) {
      toast.error(rejection)
      return
    }
    const effectiveTitle = title.trim().length > 0 ? title.trim() : file.name
    try {
      await uploadMut.mutateAsync({
        body: {
          hostType,
          hostSlug,
          documentType,
          title: effectiveTitle,
          notes: notes.trim().length > 0 ? notes.trim() : null,
        },
        file,
      })
      toast.success('Document uploaded.')
      setUploadOpen(false)
      resetUploadForm()
    } catch (err) {
      toast.error(
        err instanceof DocumentUploadRejected ? err.message : 'Could not upload document.',
      )
    }
  }

  function selectDroppedFile(file: File) {
    setFile(file)
    if (title.trim().length === 0) {
      setTitle(file.name.replace(/\.[^.]+$/, ''))
    }
  }

  function onDialogDropped(files: File[]) {
    const picked = singleDroppedFile(files)
    if (picked == null) return
    if (!picked.ok) {
      toast.error(picked.message)
      return
    }
    selectDroppedFile(picked.file)
  }

  function onListDropped(files: File[]) {
    const picked = singleDroppedFile(files)
    if (picked == null) return
    if (!picked.ok) {
      toast.error(picked.message)
      return
    }
    selectDroppedFile(picked.file)
    setUploadOpen(true)
  }

  if (listQuery.isLoading) {
    return <Skeleton className="h-32 w-full" />
  }

  if (listQuery.isError) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Failed to load documents.
      </p>
    )
  }

  return (
    <DocumentDropSurface
      disabled={uploadMut.isPending}
      className="flex flex-col gap-4"
      onFiles={onListDropped}
    >
      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          onClick={() => {
            resetUploadForm()
            setUploadOpen(true)
          }}
        >
          <FileUp className="mr-2 size-4" />
          Upload
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">No documents yet.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Title</TableHead>
              <TableHead>Type</TableHead>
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
                  <Badge variant="secondary">{documentTypeLabel(d.documentType)}</Badge>
                </TableCell>
                <TableCell className="text-muted-foreground text-sm">
                  {formatBytes(d.byteSize)}
                  {d.status === 'pending' ? (
                    <Badge variant="outline" className="ml-2">
                      Pending
                    </Badge>
                  ) : null}
                </TableCell>
                <TableCell className="text-right">
                  <DocumentRowActions
                    document={d}
                    onRemove={setPendingRemove}
                    removeVariant="icon"
                  />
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

      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Upload document</DialogTitle>
            <DialogDescription>
              PDF, Word, JPEG, or PNG. Max {documentMaxSizeLabel()}.{documentDropHint('one')}
            </DialogDescription>
          </DialogHeader>
          <DocumentDropSurface
            disabled={uploadMut.isPending}
            className="grid gap-4 py-2"
            onFiles={onDialogDropped}
          >
            <div className="grid gap-2">
              <Label htmlFor="doc-file">File</Label>
              <Input
                id="doc-file"
                type="file"
                accept={DOCUMENT_FILE_ACCEPT}
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null
                  setFile(f)
                  if (f != null && title.trim().length === 0) {
                    setTitle(f.name.replace(/\.[^.]+$/, ''))
                  }
                }}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="doc-title">Title</Label>
              <Input id="doc-title" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="doc-type">Document type</Label>
              <Select
                value={documentType}
                onValueChange={(v) => setDocumentType(v as DocumentTypeKey)}
              >
                <SelectTrigger id="doc-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DOCUMENT_TYPES.map((t) => (
                    <SelectItem key={t.key} value={t.key}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="doc-notes">Notes</Label>
              <Textarea
                id="doc-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
              />
            </div>
          </DocumentDropSurface>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setUploadOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={uploadMut.isPending || file == null}
              onClick={() => void onUpload()}
            >
              {uploadMut.isPending ? 'Uploading…' : 'Upload'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DocumentDropSurface>
  )
}

/**
 * Per-host document management. Use `inline` on practice profile; otherwise open as a sheet.
 */
export function DocumentsPanel({
  hostType,
  hostSlug,
  hostLabel,
  inline = false,
  open = false,
  onOpenChange,
}: DocumentsPanelProps) {
  if (inline) {
    return (
      <div className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Documents</h2>
          <p className="text-muted-foreground text-sm">Reference files for {hostLabel}.</p>
        </div>
        <DocumentsListBody hostType={hostType} hostSlug={hostSlug} />
      </div>
    )
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <SheetHeader className="border-border shrink-0 space-y-1 border-b px-6 pb-4 pr-14 pt-6">
          <SheetTitle>Documents</SheetTitle>
          <SheetDescription>Reference files for {hostLabel}.</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          {open ? <DocumentsListBody hostType={hostType} hostSlug={hostSlug} /> : null}
        </div>
      </SheetContent>
    </Sheet>
  )
}
