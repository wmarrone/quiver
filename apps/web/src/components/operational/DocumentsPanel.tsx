import { DocumentDropSurface } from '@/components/operational/DocumentDropSurface'
import { DocumentDropPrompt, DocumentFileField } from '@/components/operational/DocumentFileField'
import { DocumentRowActions } from '@/components/operational/DocumentRowActions'
import { RemoveDocumentDialog } from '@/components/operational/RemoveDocumentDialog'
import {
  documentFileRejection,
  singleDroppedFile,
} from '@/components/operational/documentFileSelect'
import {
  DocumentUploadRejected,
  useDocumentsForHost,
  useUploadDocumentMutation,
} from '@/hooks/useDocuments'
import type { DocumentHostTypeKey, DocumentResponse, DocumentTypeKey } from '@quiver/types'
import { DOCUMENT_TYPES } from '@quiver/types'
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
  /** Optional custom heading (defaults to "Documents"). */
  heading?: string
  /** Optional custom description (defaults to "Reference files for {hostLabel}."). */
  description?: string
  /** When true, render inline (no sheet). Default false uses sheet controlled by open/onOpenChange. */
  inline?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Optional initial document type when opening the upload dialog. */
  defaultDocumentType?: DocumentTypeKey
  /** Optional subset of document types allowed in the upload dialog picker. */
  allowedDocumentTypes?: readonly DocumentTypeKey[]
}

function DocumentsListBody({
  hostType,
  hostSlug,
  defaultDocumentType,
  allowedDocumentTypes,
}: {
  hostType: DocumentHostTypeKey
  hostSlug: string
  defaultDocumentType?: DocumentTypeKey
  allowedDocumentTypes?: readonly DocumentTypeKey[]
}) {
  const listQuery = useDocumentsForHost(hostType, hostSlug)
  const uploadMut = useUploadDocumentMutation()

  const selectableTypes = useMemo(() => {
    if (allowedDocumentTypes == null || allowedDocumentTypes.length === 0) {
      return DOCUMENT_TYPES
    }
    const allowed = new Set(allowedDocumentTypes)
    return DOCUMENT_TYPES.filter((t) => allowed.has(t.key as DocumentTypeKey))
  }, [allowedDocumentTypes])

  const initialDocType: DocumentTypeKey =
    defaultDocumentType ?? (selectableTypes[0]?.key as DocumentTypeKey | undefined) ?? 'other'

  const [uploadOpen, setUploadOpen] = useState(false)
  const [pendingRemove, setPendingRemove] = useState<DocumentResponse | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [documentType, setDocumentType] = useState<DocumentTypeKey>(initialDocType)
  const [notes, setNotes] = useState('')

  const rows = useMemo(() => listQuery.data ?? [], [listQuery.data])

  function resetUploadForm() {
    setFile(null)
    setTitle('')
    setDocumentType(initialDocType)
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

  function onFile(next: File | null) {
    setFile(next)
    if (next != null && title.trim().length === 0) {
      setTitle(next.name.replace(/\.[^.]+$/, ''))
    }
  }

  function onListDropped(files: File[]) {
    const picked = singleDroppedFile(files)
    if (picked == null) return
    if (!picked.ok) {
      toast.error(picked.message)
      return
    }
    resetUploadForm()
    setFile(picked.file)
    setTitle(picked.file.name.replace(/\.[^.]+$/, ''))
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
    <div className="flex flex-col gap-4">
      <DocumentDropSurface
        disabled={uploadMut.isPending}
        onFiles={onListDropped}
        className="border-input bg-background hover:bg-muted/40 data-[drag-active=true]:border-primary data-[drag-active=true]:bg-muted/50 rounded-lg border border-dashed"
      >
        <button
          type="button"
          className="flex w-full cursor-pointer flex-col items-center gap-1 px-4 py-6 text-center"
          disabled={uploadMut.isPending}
          onClick={() => {
            resetUploadForm()
            setUploadOpen(true)
          }}
        >
          <DocumentDropPrompt action="upload" />
        </button>
      </DocumentDropSurface>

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
            <DialogDescription>PDF, Word, JPEG, or PNG.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <DocumentFileField
              id="doc-file"
              file={file}
              disabled={uploadMut.isPending}
              onChange={onFile}
            />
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
                <SelectTrigger id="doc-type" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {selectableTypes.map((t) => (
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
          </div>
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
    </div>
  )
}

/**
 * Per-host document management. Use `inline` on practice profile; otherwise open as a sheet.
 */
export function DocumentsPanel({
  hostType,
  hostSlug,
  hostLabel,
  heading = 'Documents',
  description,
  inline = false,
  open = false,
  onOpenChange,
  defaultDocumentType,
  allowedDocumentTypes,
}: DocumentsPanelProps) {
  const resolvedDescription = description ?? `Reference files for ${hostLabel}.`

  if (inline) {
    return (
      <div className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">{heading}</h2>
          <p className="text-muted-foreground text-sm">{resolvedDescription}</p>
        </div>
        <DocumentsListBody
          hostType={hostType}
          hostSlug={hostSlug}
          defaultDocumentType={defaultDocumentType}
          allowedDocumentTypes={allowedDocumentTypes}
        />
      </div>
    )
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <SheetHeader className="border-border shrink-0 space-y-1 border-b px-6 pb-4 pr-14 pt-6">
          <SheetTitle>{heading}</SheetTitle>
          <SheetDescription>{resolvedDescription}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          {open ? (
            <DocumentsListBody
              hostType={hostType}
              hostSlug={hostSlug}
              defaultDocumentType={defaultDocumentType}
              allowedDocumentTypes={allowedDocumentTypes}
            />
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  )
}
