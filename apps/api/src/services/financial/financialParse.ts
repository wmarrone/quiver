import { UNATTRIBUTED_LOCATION_ID } from '../vcp/vcpAttributedLocation'

export function asDate(value: Date | string | null | undefined): Date | null {
  if (value == null) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

export function asLocationId(value: string | number | null | undefined): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : UNATTRIBUTED_LOCATION_ID
}
