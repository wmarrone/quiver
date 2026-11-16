/** The only MySQL account the consent DELETE triggers allow. Migrations never create it. */
export const CONSENT_PURGE_DB_USER = 'quiver_consent_purge'

export const CONSENT_APPEND_ONLY_TABLES = [
  'consent_document_version',
  'consent_approval',
  'consent_served',
  'consent_decision',
  'consent_withdrawal',
] as const

export type ConsentAppendOnlyTable = (typeof CONSENT_APPEND_ONLY_TABLES)[number]

const TABLES = new Set<string>(CONSENT_APPEND_ONLY_TABLES)

function assertConsentTable(table: string): asserts table is ConsentAppendOnlyTable {
  if (!TABLES.has(table)) throw new Error(`consent trigger table ${table}`)
}

export function consentUpdateTriggerName(table: string): string {
  assertConsentTable(table)
  return `${table}_bu`
}

export function consentDeleteTriggerName(table: string): string {
  assertConsentTable(table)
  return `${table}_bd`
}

/** BEFORE UPDATE. Always signals. No account exception. */
export function consentUpdateTriggerSql(table: string): string {
  const name = consentUpdateTriggerName(table)
  return `CREATE TRIGGER \`${name}\` BEFORE UPDATE ON \`${table}\` FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '${table} is append-only'`
}

/** BEFORE DELETE. Signals unless SESSION_USER(), host stripped, is the purge account. */
export function consentDeleteTriggerSql(table: string): string {
  const name = consentDeleteTriggerName(table)
  return `CREATE TRIGGER \`${name}\` BEFORE DELETE ON \`${table}\` FOR EACH ROW BEGIN IF SUBSTRING_INDEX(SESSION_USER(), '@', 1) <> '${CONSENT_PURGE_DB_USER}' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '${table} is append-only'; END IF; END`
}
