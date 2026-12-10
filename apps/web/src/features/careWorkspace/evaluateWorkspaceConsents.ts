import {
  IMPORTED_CONSENT_KEYS,
  IMPORTED_CONSENT_LABELS,
  OPTIONAL_CONSENT_UNKNOWN_LABEL,
  REQUIRED_CONSENT_UNKNOWN_LABEL,
  isRequiredImportedConsentKey,
  type ImportedConsentKey,
  type ImportedConsentRecord,
} from '@quiver/types'

export interface WorkspaceConsentRow {
  readonly consentKey: ImportedConsentKey
  readonly label: string
  readonly required: boolean
  readonly status: 'agreed' | 'declined' | 'unknown'
  readonly displayStatus: string
  readonly signerName: string | null
  readonly proxyRelationship: string | null
  readonly signedDate: string | null
}

export interface WorkspaceConsentsSummary {
  readonly rows: readonly WorkspaceConsentRow[]
  readonly hasMissingRequired: boolean
}

function formatConsentStatus(record: ImportedConsentRecord | undefined, required: boolean): string {
  if (record == null || record.status === 'unknown') {
    return required ? REQUIRED_CONSENT_UNKNOWN_LABEL : OPTIONAL_CONSENT_UNKNOWN_LABEL
  }
  return record.status === 'agreed' ? 'Agreed' : 'Declined'
}

/**
 * Pure workspace-only consent evaluator for the Arrow Care Intake step (QVR-222 AC 5, Bob #9).
 * Keeps QVR-45 `IntakeImportedConsentsSection` untouched while ensuring all required and
 * optional consent keys appear with shipped unknown labels and a clear missing-required flag.
 */
export function evaluateWorkspaceConsents(
  consents: readonly ImportedConsentRecord[],
): WorkspaceConsentsSummary {
  const byKey = new Map<ImportedConsentKey, ImportedConsentRecord>()
  for (const record of consents) {
    if (!byKey.has(record.consentKey)) {
      byKey.set(record.consentKey, record)
    }
  }

  const rows: WorkspaceConsentRow[] = IMPORTED_CONSENT_KEYS.map((consentKey) => {
    const record = byKey.get(consentKey)
    const required = isRequiredImportedConsentKey(consentKey)
    return {
      consentKey,
      label: IMPORTED_CONSENT_LABELS[consentKey],
      required,
      status: record?.status ?? 'unknown',
      displayStatus: formatConsentStatus(record, required),
      signerName: record?.signerName ?? null,
      proxyRelationship: record?.proxyRelationship ?? null,
      signedDate: record?.signedDate ?? null,
    }
  })

  const hasMissingRequired = rows.some((row) => row.required && row.status !== 'agreed')
  return { rows, hasMissingRequired }
}
