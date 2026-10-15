export function noahDeletedListKey(input: {
  orgSlug: string | null
  xOrgContext: string | null
  practiceKey: string | null
  page: number
  pageSize: number
}): readonly unknown[] {
  return [
    'noahDeleted',
    'list',
    input.orgSlug,
    input.xOrgContext,
    input.practiceKey,
    input.page,
    input.pageSize,
  ]
}

export function noahDeletedChartKey(input: {
  orgSlug: string | null
  xOrgContext: string | null
  practiceKey: string | null
  patientSlug: string
}): readonly unknown[] {
  return [
    'noahDeleted',
    'chart',
    input.orgSlug,
    input.xOrgContext,
    input.practiceKey,
    input.patientSlug,
  ]
}
