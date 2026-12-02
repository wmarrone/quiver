import { DOCUMENT_MAX_BYTES, documentMaxSizeLabel, isDocumentContentType } from '@quiver/types'

export const DOCUMENT_FILE_ACCEPT =
  '.pdf,.doc,.docx,.jpg,.jpeg,.png,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png'

export function documentFileRejection(file: File): string | null {
  if (!isDocumentContentType(file.type)) {
    return `"${file.name}" is not an allowed type. Use PDF, Word, JPEG, or PNG.`
  }
  if (file.size > DOCUMENT_MAX_BYTES) {
    return `"${file.name}" exceeds the ${documentMaxSizeLabel()} limit.`
  }
  return null
}

/** False on a coarse pointer, where a file drop is not available. */
export function documentDropHintVisible(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true
  return !window.matchMedia('(pointer: coarse)').matches
}

export function documentDropHint(files: 'one' | 'many'): string {
  if (!documentDropHintVisible()) return ''
  return files === 'many' ? ' You can also drop files here.' : ' You can also drop a file here.'
}

export function assignInputFiles(input: HTMLInputElement, files: readonly File[]): void {
  if (typeof DataTransfer !== 'function') return
  const transfer = new DataTransfer()
  for (const file of files) transfer.items.add(file)
  input.files = transfer.files
}

export function singleDroppedFile(
  files: readonly File[],
): { ok: true; file: File } | { ok: false; message: string } | null {
  if (files.length === 0) return null
  if (files.length !== 1) return { ok: false, message: 'Drop one file.' }
  const file = files[0]!
  const message = documentFileRejection(file)
  if (message != null) return { ok: false, message }
  return { ok: true, file }
}
