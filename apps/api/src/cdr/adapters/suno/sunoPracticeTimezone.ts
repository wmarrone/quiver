import type { DataSource } from 'typeorm'

/** Suno `practice.timezone` slug → IANA id (US footprint v1). */
const SUNO_TIMEZONE_TO_IANA: Readonly<Record<string, string>> = {
  'us/alaska': 'America/Anchorage',
  'us/aleutian': 'America/Adak',
  'us/arizona': 'America/Phoenix',
  'us/central': 'America/Chicago',
  'us/east-indiana': 'America/Indiana/Indianapolis',
  'us/eastern': 'America/New_York',
  'us/hawaii': 'Pacific/Honolulu',
  'us/indiana-starke': 'America/Indiana/Knox',
  'us/michigan': 'America/Detroit',
  'us/mountain': 'America/Denver',
  'us/pacific': 'America/Los_Angeles',
  'us/samoa': 'Pacific/Pago_Pago',
}

function isValidIanaTimeZone(timeZone: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone })
    return true
  } catch {
    return false
  }
}

/** Map Suno practice timezone slug to IANA; pass through valid IANA ids. */
export function normalizeSunoPracticeTimezone(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim() ?? ''
  if (trimmed.length === 0) return null

  const fromMap = SUNO_TIMEZONE_TO_IANA[trimmed.toLowerCase()]
  if (fromMap != null) return fromMap

  if (isValidIanaTimeZone(trimmed)) return trimmed
  return null
}

/** Resolve practice IANA timezone from a Suno patient capture (requires patient sync first). */
export async function resolveOrgPracticeTimezone(
  dataSource: DataSource,
  orgId: number,
): Promise<string | null> {
  const rows: Array<{ tz: string | null }> = await dataSource.query(
    `
      SELECT JSON_UNQUOTE(JSON_EXTRACT(raw_payload, '$.practice.timezone')) AS tz
      FROM cdr_source_capture
      WHERE org_id = ?
        AND ehr_record_kind = 'patient'
        AND JSON_EXTRACT(raw_payload, '$.practice.timezone') IS NOT NULL
      LIMIT 1
    `,
    [orgId],
  )

  const raw = rows[0]?.tz
  if (raw == null || typeof raw !== 'string') return null
  return normalizeSunoPracticeTimezone(raw)
}
