/** Parts used to format a contact's display name. */
export type ContactNameParts = {
  prefix?: string | null
  firstName: string
  lastName: string
  suffix?: string | null
}

/**
 * Joins non-empty name parts with single spaces.
 * Example: `{ prefix: 'Dr.', firstName: 'Jane', lastName: 'Smith', suffix: 'Jr.' }` → `"Dr. Jane Smith Jr."`.
 */
export function formatContactName(parts: ContactNameParts): string {
  return [parts.prefix, parts.firstName, parts.lastName, parts.suffix]
    .map((p) => (p ?? '').trim())
    .filter((p) => p.length > 0)
    .join(' ')
}
