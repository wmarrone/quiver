import { describe, expect, it } from 'vitest'
import {
  isAdminClinicalPath,
  patientSlugFromPath,
  screenInputFor,
  testSessionLabelFor,
} from '../presenterSettings'

const SLUG = 'a'.repeat(24)

describe('patientSlugFromPath (AC-42)', () => {
  it('finds the patient on the chart, the presenter view, and the operator chart', () => {
    expect(patientSlugFromPath(`/clinical-review/${SLUG}`)).toBe(SLUG)
    expect(patientSlugFromPath(`/clinical-review/${SLUG}/present`)).toBe(SLUG)
    expect(patientSlugFromPath(`/admin/orgs/some-org/clinical-review/${SLUG}`)).toBe(SLUG)
  })

  it('finds the patient on the NOAH patient page and its operator twin', () => {
    expect(patientSlugFromPath('/clinical-review/noah/noah-patient-1')).toBe('noah-patient-1')
    expect(patientSlugFromPath('/admin/orgs/some-org/clinical-review/noah/noah-patient-1')).toBe(
      'noah-patient-1',
    )
    expect(patientSlugFromPath('/clinical-review/noah/caf%C3%A9')).toBe('café')
  })

  it('is null for list pages and other areas, so they are not a patient change', () => {
    for (const path of [
      '/clinical-review',
      '/clinical-review/noah',
      '/clinical-review/appointments',
      '/clinical-review/deleted-in-noah',
      '/settings',
      '/',
    ]) {
      expect(patientSlugFromPath(path)).toBeNull()
    }
  })
})

describe('isAdminClinicalPath', () => {
  it('is true only under /admin', () => {
    expect(isAdminClinicalPath(`/admin/orgs/x/clinical-review/${SLUG}`)).toBe(true)
    expect(isAdminClinicalPath(`/clinical-review/${SLUG}`)).toBe(false)
  })
})

describe('the test-session label (AC-76)', () => {
  it('carries the session marker, so two sessions differ', () => {
    expect(testSessionLabelFor('K7M2')).toBe('Test Session K7M2')
    expect(screenInputFor(undefined, 'Q9R4').testSessionLabel).toBe('Test Session Q9R4')
    expect(screenInputFor(undefined, 'Q9R4').testSessionLabel).not.toBe(
      screenInputFor(undefined, 'K7M2').testSessionLabel,
    )
  })

  it('falls back to a plain label with no session', () => {
    expect(testSessionLabelFor(null)).toBe('Test Session')
  })
})
