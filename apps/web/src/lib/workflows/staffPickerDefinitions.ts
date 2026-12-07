import {
  ARROW_PATIENT_INTAKE_SLUG,
  STUB_WORKFLOW_DEFINITION_SLUGS,
  type WorkflowDefinitionSummary,
} from '@quiver/types'

/**
 * Slugs that the staff assignment picker must never offer (Flo ruling f475c6d6,
 * Bob R2 #1, BH45R-1):
 * - `stub-patient-intake`: empty stub excluded while Suno is the sole v1 intake path
 *   (DB row and assignable guest tests remain untouched).
 * - `arrow-patient-intake`: render-only template, never assignable.
 */
const EXCLUDED_STAFF_PICKER_SLUGS: ReadonlySet<string> = new Set([
  STUB_WORKFLOW_DEFINITION_SLUGS.intake,
  ARROW_PATIENT_INTAKE_SLUG,
])

/**
 * Single decision owner for whether a workflow definition may appear in the
 * staff assignment picker (new assignment and add-item dropdowns).
 */
export function isStaffPickerDefinitionEligible(
  def: Pick<WorkflowDefinitionSummary, 'slug' | 'isAssignable'>,
): boolean {
  if (def.isAssignable === false) return false
  return !EXCLUDED_STAFF_PICKER_SLUGS.has(def.slug)
}

export type SelectStaffPickerDefinitionsOptions = {
  includeStubFallbacks?: boolean
  excludeSlugs?: ReadonlySet<string>
}

export function selectStaffPickerDefinitions(
  apiDefinitions: readonly WorkflowDefinitionSummary[],
  options?: SelectStaffPickerDefinitionsOptions,
): WorkflowDefinitionSummary[] {
  const excludeSlugs = options?.excludeSlugs
  const eligible = apiDefinitions.filter(
    (def) => isStaffPickerDefinitionEligible(def) && !excludeSlugs?.has(def.slug),
  )

  if (!options?.includeStubFallbacks) {
    return eligible
  }

  const seen = new Set(eligible.map((def) => def.slug))
  const stubs: WorkflowDefinitionSummary[] = Object.values(STUB_WORKFLOW_DEFINITION_SLUGS)
    .filter(
      (slug) =>
        !seen.has(slug) &&
        !excludeSlugs?.has(slug) &&
        isStaffPickerDefinitionEligible({ slug, isAssignable: true }),
    )
    .map((slug) => ({
      slug,
      version: 1,
      title: slug,
      isPhi: false,
      isAssignable: true,
    }))

  return [...eligible, ...stubs]
}
