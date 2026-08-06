import type { DocumentTypeKey } from '@quiver/types'
import { DOCUMENT_MAX_BYTES, DOCUMENT_TYPES, isDocumentContentType } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { FileUp, Trash2 } from 'lucide-react'
import { useId, useRef } from 'react'
import { toast } from 'sonner'

export type StagedDocument = {
  id: string
  file: File
  title: string
  documentType: DocumentTypeKey
  notes: string
}

const FILE_ACCEPT =
  '.pdf,.doc,.docx,.jpg,.jpeg,.png,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png'

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

function defaultTitleFromFileName(name: string): string {
  return name.replace(/\.[^.]+$/, '')
}

function newStagedId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `staged-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

type DocumentsStagerProps = {
  value: StagedDocument[]
  onChange: (next: StagedDocument[]) => void
  disabled?: boolean
  defaultDocumentType?: DocumentTypeKey
}

/**
 * Client-side file staging for create dialogs. No network — parent uploads
 * after the host record is saved (needs hostSlug for the document API).
 */
export function DocumentsStager({
  value,
  onChange,
  disabled = false,
  defaultDocumentType = 'other',
}: DocumentsStagerProps) {
  const inputId = useId()
  const fileInputRef = useRef<HTMLInputElement>(null)

  function addFiles(fileList: FileList | null) {
    if (fileList == null || fileList.length === 0) return
    const additions: StagedDocument[] = []
    for (const file of Array.from(fileList)) {
      if (!isDocumentContentType(file.type)) {
        toast.error(`"${file.name}" is not an allowed type. Use PDF, Word, JPEG, or PNG.`)
        continue
      }
      if (file.size > DOCUMENT_MAX_BYTES) {
        toast.error(`"${file.name}" exceeds the 25 MB limit.`)
        continue
      }
      additions.push({
        id: newStagedId(),
        file,
        title: defaultTitleFromFileName(file.name),
        documentType: defaultDocumentType,
        notes: '',
      })
    }
    if (additions.length > 0) {
      onChange([...value, ...additions])
    }
    if (fileInputRef.current != null) {
      fileInputRef.current.value = ''
    }
  }

  function updateRow(id: string, patch: Partial<Pick<StagedDocument, 'title' | 'documentType'>>) {
    onChange(value.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  function removeRow(id: string) {
    onChange(value.filter((row) => row.id !== id))
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium">Documents (optional)</p>
          <p className="text-muted-foreground text-xs">
            PDF, Word, JPEG, or PNG. Max 25 MB each. Uploaded after save.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => fileInputRef.current?.click()}
        >
          <FileUp className="mr-2 size-4" />
          Add files
        </Button>
        <input
          ref={fileInputRef}
          id={inputId}
          type="file"
          className="sr-only"
          accept={FILE_ACCEPT}
          multiple
          disabled={disabled}
          onChange={(e) => addFiles(e.target.files)}
        />
      </div>

      {value.length === 0 ? (
        <p className="text-muted-foreground text-sm">No files staged.</p>
      ) : (
        <ul className="space-y-3">
          {value.map((row) => (
            <li key={row.id} className="rounded-md border p-3">
              <div className="mb-2 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium" title={row.file.name}>
                    {row.file.name}
                  </p>
                  <p className="text-muted-foreground text-xs">{formatBytes(row.file.size)}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={disabled}
                  aria-label={`Remove ${row.file.name}`}
                  onClick={() => removeRow(row.id)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor={`staged-title-${row.id}`}>Title</Label>
                  <Input
                    id={`staged-title-${row.id}`}
                    value={row.title}
                    disabled={disabled}
                    onChange={(e) => updateRow(row.id, { title: e.target.value })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label>Document type</Label>
                  <Select
                    value={row.documentType}
                    disabled={disabled}
                    onValueChange={(v) => updateRow(row.id, { documentType: v as DocumentTypeKey })}
                  >
                    <SelectTrigger>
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
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
