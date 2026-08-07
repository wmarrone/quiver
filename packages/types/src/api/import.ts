/**
 * Shared IWMS bulk-import response shapes (locations + equipment).
 */

export type ImportRowAction = 'create' | 'skip' | 'update'

export type ImportRowStatus = 'ok' | 'error' | 'duplicate'

export type ImportChangedField = {
  field: string
  original: string
  normalized: string
}

export type ImportFieldIssue = {
  field: string
  message: string
}

export type ImportDuplicateCandidate = {
  slug: string
  name: string
  reason: 'internalCode' | 'name' | 'address' | 'serialNumber'
}

export type ImportRowResult = {
  rowIndex: number
  status: ImportRowStatus
  /** Normalized row ready for commit (null when status is error). */
  normalized: Record<string, unknown> | null
  changedFields: ImportChangedField[]
  issues: ImportFieldIssue[]
  duplicateCandidates: ImportDuplicateCandidate[]
  /** Set on successful commit. */
  slug?: string
  /** Echo of the action taken on commit. */
  action?: ImportRowAction
}

export type ImportBatchSummary = {
  total: number
  ok: number
  error: number
  duplicate: number
  created?: number
  updated?: number
  skipped?: number
}

export type ImportBatchResponse = {
  importBatchId: string
  dryRun: boolean
  rows: ImportRowResult[]
  summary: ImportBatchSummary
}
