/**
 * UI-report write mode after Phase 6a. After any remap stamp (including no-op)
 * or during the 6a window (stamp null, billing facts already exist), Line Items
 * and Payments CSVs are update-only: they cannot seed invoices, lines, or
 * payments, and they cannot merge onto still-synthetic or feed-native rows.
 */
export function isBillingUiReportUpdateOnly(opts: {
  billingIdsRemappedAt: Date | null | undefined
  hasBillingFacts: boolean
}): boolean {
  return opts.billingIdsRemappedAt != null || opts.hasBillingFacts
}

/** Merge UI-report onto a fact only when 6a set legacy_ehr_id. */
export function canMergeUiReportOntoBillingFact(legacyEhrId: string | null | undefined): boolean {
  return legacyEhrId != null && legacyEhrId.length > 0
}
