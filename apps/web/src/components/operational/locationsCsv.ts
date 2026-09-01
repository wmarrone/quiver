import { downloadTextFile } from '@/components/import/parseTsv'
import type { LocationResponse, LocationType } from '@quiver/types'
import { CLINIC_TYPE_BY_KEY, OPERATIONAL_STATUS_BY_KEY, PHONE_TYPE_BY_KEY } from '@quiver/types'

const CSV_BOM = '\uFEFF'
/** Excel coerces quoted numeric-looking zips; a leading tab keeps the cell as text. */
const EXCEL_TEXT_TAB = '\t'

export const LOCATIONS_CSV_HEADERS = [
  'Practice',
  'Location',
  'Internal code',
  'Address line 1',
  'Address line 2',
  'City',
  'State',
  'Postal code',
  'Country',
  'Phone',
  'Phone ext',
  'Phone type',
  'Email',
  'Fax',
  'Website',
  'Clinic type',
  'Ops status',
  'Type',
] as const

function csvCell(value: string): string {
  if (/[",\r\n\t]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

function textOrEmpty(value: string | null | undefined): string {
  return value?.trim() ?? ''
}

function catalogName(map: ReadonlyMap<string, { name: string }>, key: string | null): string {
  if (key == null || key.length === 0) return ''
  return map.get(key)?.name ?? key
}

function locationTypeLabel(type: LocationType): string {
  return type === 'physical' ? 'Physical' : 'Virtual'
}

function excelSafePostal(postalCode: string | null | undefined): string {
  const postal = textOrEmpty(postalCode)
  return postal.length > 0 ? `${EXCEL_TEXT_TAB}${postal}` : ''
}

export function locationsToCsv(rows: LocationResponse[]): string {
  const lines = [LOCATIONS_CSV_HEADERS.join(',')]
  for (const loc of rows) {
    const cells = [
      textOrEmpty(loc.ownerName) || loc.ownerOrgSlug,
      loc.name,
      textOrEmpty(loc.internalCode),
      textOrEmpty(loc.addressLine1),
      textOrEmpty(loc.addressLine2),
      textOrEmpty(loc.city),
      textOrEmpty(loc.state),
      excelSafePostal(loc.postalCode),
      loc.country,
      textOrEmpty(loc.phone),
      textOrEmpty(loc.phoneExt),
      catalogName(PHONE_TYPE_BY_KEY, loc.phoneType),
      textOrEmpty(loc.email),
      textOrEmpty(loc.fax),
      textOrEmpty(loc.website),
      catalogName(CLINIC_TYPE_BY_KEY, loc.clinicType),
      catalogName(OPERATIONAL_STATUS_BY_KEY, loc.operationalStatus),
      locationTypeLabel(loc.type),
    ]
    lines.push(cells.map(csvCell).join(','))
  }
  return `${CSV_BOM}${lines.join('\n')}\n`
}

export function locationsCsvFilename(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `locations-${y}-${m}-${d}.csv`
}

export function downloadLocationsCsv(rows: LocationResponse[]): void {
  downloadTextFile(locationsCsvFilename(), locationsToCsv(rows), 'text/csv')
}
