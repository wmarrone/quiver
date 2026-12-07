import { ARROW_PATIENT_INTAKE_SLUG, STUB_WORKFLOW_DEFINITION_SLUGS } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import {
  isStaffPickerDefinitionEligible,
  selectStaffPickerDefinitions,
} from './staffPickerDefinitions'

describe('staffPickerDefinitions (Flo f475c6d6 & Bob R2 #1)', () => {
  it('excludes stub-patient-intake and arrow-patient-intake and any isAssignable=false definition', () => {
    expect(
      isStaffPickerDefinitionEligible({
        slug: STUB_WORKFLOW_DEFINITION_SLUGS.intake,
        isAssignable: true,
      }),
    ).toBe(false)
    expect(
      isStaffPickerDefinitionEligible({
        slug: ARROW_PATIENT_INTAKE_SLUG,
        isAssignable: true,
      }),
    ).toBe(false)
    expect(
      isStaffPickerDefinitionEligible({
        slug: 'custom-render-only',
        isAssignable: false,
      }),
    ).toBe(false)
    expect(
      isStaffPickerDefinitionEligible({
        slug: STUB_WORKFLOW_DEFINITION_SLUGS.consulting,
        isAssignable: true,
      }),
    ).toBe(true)
  })

  it('filters stub-patient-intake from both API definitions and stub fallbacks while keeping stub-consulting', () => {
    const result = selectStaffPickerDefinitions(
      [
        {
          slug: 'stub-patient-intake',
          version: 1,
          title: 'Patient Intake (stub)',
          isPhi: true,
          isAssignable: true,
        },
        {
          slug: 'arrow-patient-intake',
          version: 1,
          title: 'Arrow Patient Intake',
          isPhi: true,
          isAssignable: false,
        },
        {
          slug: 'thi',
          version: 1,
          title: 'THI',
          isPhi: true,
          isAssignable: true,
        },
      ],
      { includeStubFallbacks: true },
    )

    expect(result.map((d) => d.slug)).toEqual(['thi', 'stub-consulting'])
    expect(result.map((d) => d.slug)).not.toContain('stub-patient-intake')
    expect(result.map((d) => d.slug)).not.toContain('arrow-patient-intake')
  })

  it('omits already-added slugs when excludeSlugs is provided without appending stub fallbacks', () => {
    const result = selectStaffPickerDefinitions(
      [
        { slug: 'thi', version: 1, title: 'THI', isPhi: true, isAssignable: true },
        { slug: 'dhi', version: 1, title: 'DHI', isPhi: true, isAssignable: true },
        {
          slug: 'stub-patient-intake',
          version: 1,
          title: 'Stub Intake',
          isPhi: true,
          isAssignable: true,
        },
      ],
      { includeStubFallbacks: false, excludeSlugs: new Set(['thi']) },
    )

    expect(result.map((d) => d.slug)).toEqual(['dhi'])
  })
})
