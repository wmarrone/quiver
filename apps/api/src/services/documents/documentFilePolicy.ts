const EXTENSION_TO_TYPE: Readonly<Record<string, string>> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
}

const CANONICAL_EXTENSION: Readonly<Record<string, string>> = {
  'application/pdf': '.pdf',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'image/jpeg': '.jpg',
  'image/png': '.png',
}

/** Final dot-suffix, lowercased. Null when there is no extension. */
export function finalExtension(fileName: string): string | null {
  const dot = fileName.lastIndexOf('.')
  if (dot <= 0 || dot === fileName.length - 1) return null
  return fileName.slice(dot).toLowerCase()
}

export function fileNameMatchesContentType(fileName: string, contentType: string): boolean {
  const ext = finalExtension(fileName)
  if (ext == null) return false
  return EXTENSION_TO_TYPE[ext] === contentType
}

/**
 * Keep a matching extension, lowercased. Otherwise replace it with the
 * canonical extension for the stored type. JPEG's canonical extension is `.jpg`.
 */
export function canonicalDownloadFileName(fileName: string, contentType: string): string {
  const ext = finalExtension(fileName)
  const stem = ext == null ? fileName : fileName.slice(0, fileName.length - ext.length)
  if (ext != null && EXTENSION_TO_TYPE[ext] === contentType) return `${stem}${ext}`
  const canonical = CANONICAL_EXTENSION[contentType]
  if (canonical == null) return fileName
  return `${stem}${canonical}`
}
