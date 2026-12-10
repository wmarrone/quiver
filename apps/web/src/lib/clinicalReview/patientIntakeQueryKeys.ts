/**
 * React Query key factory for the patient intake chart view (QVR-45).
 * Mirrors `noahDeletedQueryKeys.ts` so cache entries are scoped by org,
 * `X-Org-Context`, clinical practice, and patient slug, and are cleared by
 * `resetAllQueries` on org switch, practice switch, and logout.
 */
export function patientIntakeChartKey(input: {
  orgSlug: string | null
  xOrgContext: string | null
  practiceKey: string | null
  patientSlug: string
}): readonly unknown[] {
  return [
    'cdr',
    'patientIntake',
    'chart',
    input.orgSlug,
    input.xOrgContext,
    input.practiceKey,
    input.patientSlug,
  ]
}

export function patientIntakeVisitKey(input: {
  orgSlug: string | null
  xOrgContext: string | null
  practiceKey: string | null
  patientSlug: string
  visitSlug: string
}): readonly unknown[] {
  return [
    'cdr',
    'patientIntake',
    'visit',
    input.orgSlug,
    input.xOrgContext,
    input.practiceKey,
    input.patientSlug,
    input.visitSlug,
  ]
}

export function unmatchedIntakeListKey(input: {
  orgSlug: string | null
  xOrgContext: string | null
  practiceKey: string | null
  page: number
  limit: number
  sort: string
  order: string
}): readonly unknown[] {
  return [
    'cdr',
    'intake',
    'unmatched',
    input.orgSlug,
    input.xOrgContext,
    input.practiceKey,
    input.page,
    input.limit,
    input.sort,
    input.order,
  ]
}
