import { STAFF_LICENSE_TYPE_BY_KEY, type LicenseSignalSeverity } from '@quiver/types'

export function severityBadgeVariant(
  severity: LicenseSignalSeverity | null,
): 'destructive' | 'secondary' | 'outline' {
  if (severity === 'critical') return 'destructive'
  if (severity === 'warning') return 'secondary'
  return 'outline'
}

export function staffLicenseTypeLabel(key: string | null, unknownLabel: string | null): string {
  if (key != null) {
    return STAFF_LICENSE_TYPE_BY_KEY.get(key)?.name ?? key
  }
  return unknownLabel ?? 'Unknown'
}
