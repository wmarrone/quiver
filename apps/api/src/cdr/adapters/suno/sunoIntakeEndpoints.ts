import { sunoFormIdSchema } from '@quiver/types'

/**
 * Isolated Suno intake endpoint path & query builders (Q221-M1, BH221P-1).
 *
 * All Suno intake requests are strictly read-only GETs through `SunoClient.requestJson`.
 * Never put patient name, email, DOB, or any other PHI in paths or query strings.
 */

export function buildSunoIntakeFormDetailsPath(formId: string): string {
  const safeFormId = sunoFormIdSchema.parse(formId)
  return `/v1/forms/${encodeURIComponent(safeFormId)}/`
}

export function buildSunoIntakeSubmissionsPath(formId: string): string {
  const safeFormId = sunoFormIdSchema.parse(formId)
  return `/v1/forms/${encodeURIComponent(safeFormId)}/submissions/`
}

export type SunoIntakeSubmissionsQueryOptions = {
  updatedSince?: Date
}

export function buildSunoIntakeSubmissionsQuery(
  options?: SunoIntakeSubmissionsQueryOptions,
): Record<string, string> {
  const query: Record<string, string> = {
    status: 'completed',
  }
  if (options?.updatedSince != null) {
    query.updated_at__gte = options.updatedSince.toISOString()
    query.ordering = 'updated_at'
  }
  return query
}
