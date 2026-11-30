export const UNKNOWN_VENDOR = 'Unknown vendor'
export const UNKNOWN_CONTACT = 'Unknown contact'

function withDeactivated(label: string, deactivated: boolean): string {
  return deactivated ? `${label} (deactivated)` : label
}

export function vendorLabel(name: string | null | undefined, deactivated = false): string {
  const trimmed = name?.trim() ?? ''
  return trimmed.length > 0 ? withDeactivated(trimmed, deactivated) : UNKNOWN_VENDOR
}

export function contactLabel(
  displayName: string | null | undefined,
  title: string | null | undefined,
  deactivated = false,
): string {
  const name = displayName?.trim() ?? ''
  if (name.length === 0) return UNKNOWN_CONTACT
  const base = title != null && title.length > 0 ? `${name} — ${title}` : name
  return withDeactivated(base, deactivated)
}
