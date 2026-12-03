import { useEffect, useRef } from 'react'
import { FileUp } from 'lucide-react'
import { documentMaxSizeLabel } from '@quiver/types'
import { Label } from '@quiver/core-ui/components/ui/label'
import { DocumentDropSurface } from '@/components/operational/DocumentDropSurface'
import {
  assignInputFiles,
  DOCUMENT_FILE_ACCEPT,
  documentDropHintVisible,
  documentFileRejection,
  singleDroppedFile,
} from '@/components/operational/documentFileSelect'
import { toast } from 'sonner'

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

type DocumentDropPromptProps = {
  /** `upload` opens the dialog. `browse` opens the file picker. */
  action?: 'browse' | 'upload'
}

export function DocumentDropPrompt({ action = 'browse' }: DocumentDropPromptProps) {
  const canDrop = documentDropHintVisible()
  const label =
    action === 'upload'
      ? canDrop
        ? 'Upload a document, or drop a file here'
        : 'Upload a document'
      : canDrop
        ? 'Drop a file here, or click to browse'
        : 'Click to browse'
  return (
    <>
      <FileUp className="text-muted-foreground size-5" />
      <span className="text-sm font-medium">{label}</span>
      <span className="text-muted-foreground text-xs">
        PDF, Word, JPEG, or PNG. Max {documentMaxSizeLabel()}.
      </span>
    </>
  )
}

type DocumentFileFieldProps = {
  id: string
  file: File | null
  disabled?: boolean
  onChange: (file: File | null) => void
}

/**
 * The file control for a document upload. Drop and browse both land on the
 * same input, so the chosen name is visible either way.
 */
export function DocumentFileField({
  id,
  file,
  disabled = false,
  onChange,
}: DocumentFileFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const input = inputRef.current
    if (input == null) return
    if (file == null) {
      if (input.files != null && input.files.length > 0) input.value = ''
      return
    }
    if (input.files?.[0] === file) return
    assignInputFiles(input, [file])
  }, [file])

  function takeFile(next: File | null) {
    onChange(next)
  }

  function onPicked(list: FileList | null) {
    const next = list?.[0] ?? null
    if (next == null) {
      takeFile(null)
      return
    }
    const rejection = documentFileRejection(next)
    if (rejection != null) {
      toast.error(rejection)
      if (inputRef.current != null) inputRef.current.value = ''
      return
    }
    takeFile(next)
  }

  function onDropped(files: File[]) {
    const picked = singleDroppedFile(files)
    if (picked == null) return
    if (!picked.ok) {
      toast.error(picked.message)
      return
    }
    takeFile(picked.file)
  }

  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>File</Label>
      <DocumentDropSurface
        disabled={disabled}
        onFiles={onDropped}
        className="border-input bg-background hover:bg-muted/40 data-[drag-active=true]:border-primary data-[drag-active=true]:bg-muted/50 has-[:focus-visible]:border-ring has-[:focus-visible]:outline-ring rounded-lg border border-dashed has-[:focus-visible]:outline-2"
      >
        <label
          htmlFor={id}
          className="flex cursor-pointer flex-col items-center gap-1 px-4 py-6 text-center"
        >
          {file != null ? (
            <>
              <FileUp className="text-muted-foreground size-5" />
              <span className="max-w-full truncate text-sm font-medium">{file.name}</span>
              <span className="text-muted-foreground text-xs">{formatBytes(file.size)}</span>
            </>
          ) : (
            <DocumentDropPrompt />
          )}
        </label>
        <input
          ref={inputRef}
          id={id}
          type="file"
          className="sr-only"
          accept={DOCUMENT_FILE_ACCEPT}
          disabled={disabled}
          onChange={(event) => onPicked(event.target.files)}
        />
      </DocumentDropSurface>
    </div>
  )
}
