const REL_PATTERN = /^[A-Za-z0-9]{1,32}$/
const ALLOWED_RELS = new Set(['self', 'selfLegacyId', 'DestinationId', 'DestinationLegacyId'])
const TRANSMISSION = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type NoahEsReferenceId = { rel: string; resourceId: string }

/**
 * Extract the confirmed PatientMerged survivor GUID from allowlisted references.
 * Confirmed by QVR-73 QA capture: Event.ResourceId is the source patient and
 * References[Rel="DestinationId"].ResourceId is the surviving destination patient.
 * Returns null when missing or malformed so handleNoahEsPatientMerged fails closed.
 */
export function parseMergeSurvivorGuid(
  eventType: string,
  references: readonly NoahEsReferenceId[],
): string | null {
  if (eventType !== 'PatientMerged') return null
  for (const ref of references) {
    if (ref.rel === 'DestinationId' && GUID_PATTERN.test(ref.resourceId)) {
      return ref.resourceId
    }
  }
  return null
}

/** ISO-8601 with Z or a numeric offset. A no-offset string stores null. */
export function parseNoahTransmission(value: unknown): Date | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!TRANSMISSION.test(trimmed)) return null
  const parsed = new Date(trimmed)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export function parseNoahReferenceIds(value: unknown): NoahEsReferenceId[] {
  if (!Array.isArray(value)) return []
  const out: NoahEsReferenceId[] = []
  for (const entry of value) {
    if (out.length >= 8) break
    if (entry == null || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    const rel = typeof record.Rel === 'string' ? record.Rel : record.rel
    const resourceId =
      typeof record.ResourceId === 'string'
        ? record.ResourceId
        : typeof record.resourceId === 'string'
          ? record.resourceId
          : null
    if (typeof rel !== 'string' || !ALLOWED_RELS.has(rel) || !REL_PATTERN.test(rel)) continue
    if (resourceId == null) continue
    const id = resourceId.trim()
    if (id.length === 0 || id.length > 36) continue
    out.push({ rel, resourceId: id })
  }
  return out
}
