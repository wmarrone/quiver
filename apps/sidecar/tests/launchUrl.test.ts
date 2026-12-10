import { LAUNCH_LOOKUP_APPOINTMENT_ID_MAX_LEN, slugField } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import {
  buildPatientChartLaunchUrl,
  buildVisitWorkspaceLaunchUrl,
  isValidLaunchSlug,
} from '../src/launchUrl.js'
import { isValidSunoAppointmentId, SUNO_APPOINTMENT_ID_MAX_LEN } from '../src/sunoAppointment.js'
import { DEV_WEB_ORIGIN, PROD_WEB_ORIGIN, TEST_WEB_ORIGIN } from '../src/targets.js'

const PATIENT_SLUG = 'pat000000000000000000001'
const VISIT_SLUG = 'vis000000000000000000002'
const ORG_SLUG = 'org000000000000000000003'

describe('launchUrl builder and slug parity (QVR-245 AC 1, AC 8)', () => {
  it('builds exact visit workspace and patient chart URLs across dev, test, and prod with zero extra query keys', () => {
    for (const origin of [DEV_WEB_ORIGIN, TEST_WEB_ORIGIN, PROD_WEB_ORIGIN]) {
      const visitUrl = buildVisitWorkspaceLaunchUrl({
        patientSlug: PATIENT_SLUG,
        visitSlug: VISIT_SLUG,
        orgSlug: ORG_SLUG,
        webOrigin: origin,
      })
      expect(visitUrl).toBe(
        `${origin}/clinical-review/${PATIENT_SLUG}/visits/${VISIT_SLUG}?practice=${ORG_SLUG}`,
      )
      const parsedVisit = new URL(visitUrl!)
      expect([...parsedVisit.searchParams.keys()]).toEqual(['practice'])
      expect(visitUrl).not.toContain('9000001')
      expect(visitUrl).not.toContain('Ada')

      const chartUrl = buildPatientChartLaunchUrl({
        patientSlug: PATIENT_SLUG,
        orgSlug: ORG_SLUG,
        webOrigin: origin,
      })
      expect(chartUrl).toBe(`${origin}/clinical-review/${PATIENT_SLUG}?practice=${ORG_SLUG}`)
      const parsedChart = new URL(chartUrl!)
      expect([...parsedChart.searchParams.keys()]).toEqual(['practice'])
    }
  })

  it('rejects hostile slugs and invalid web origins fail-closed with null', () => {
    const hostileSlugs = [
      '',
      '..',
      '../admin',
      'pat?evil=1',
      'pat#frag',
      'pat\\evil',
      'pat%2fother',
      'pat-hyphen',
      'pat_under',
      'pät',
      'a'.repeat(25),
      'pat 1',
      'pat\n1',
    ]

    for (const bad of hostileSlugs) {
      expect(isValidLaunchSlug(bad)).toBe(false)
      expect(
        buildVisitWorkspaceLaunchUrl({
          patientSlug: bad,
          visitSlug: VISIT_SLUG,
          orgSlug: ORG_SLUG,
          webOrigin: PROD_WEB_ORIGIN,
        }),
      ).toBeNull()
      expect(
        buildVisitWorkspaceLaunchUrl({
          patientSlug: PATIENT_SLUG,
          visitSlug: bad,
          orgSlug: ORG_SLUG,
          webOrigin: PROD_WEB_ORIGIN,
        }),
      ).toBeNull()
      expect(
        buildVisitWorkspaceLaunchUrl({
          patientSlug: PATIENT_SLUG,
          visitSlug: VISIT_SLUG,
          orgSlug: bad,
          webOrigin: PROD_WEB_ORIGIN,
        }),
      ).toBeNull()
      expect(
        buildPatientChartLaunchUrl({
          patientSlug: bad,
          orgSlug: ORG_SLUG,
          webOrigin: PROD_WEB_ORIGIN,
        }),
      ).toBeNull()
      expect(
        buildPatientChartLaunchUrl({
          patientSlug: PATIENT_SLUG,
          orgSlug: bad,
          webOrigin: PROD_WEB_ORIGIN,
        }),
      ).toBeNull()
    }

    expect(
      buildPatientChartLaunchUrl({
        patientSlug: PATIENT_SLUG,
        orgSlug: ORG_SLUG,
        webOrigin: 'javascript:alert(1)',
      }),
    ).toBeNull()
    expect(
      buildPatientChartLaunchUrl({
        patientSlug: PATIENT_SLUG,
        orgSlug: ORG_SLUG,
        webOrigin: 'not-a-url',
      }),
    ).toBeNull()
  })

  it('matches @quiver/types slugField across valid and invalid corpus (parity test)', () => {
    const corpus = [
      'a',
      'Z',
      '0',
      'abc123XYZ789',
      'a'.repeat(24),
      '0123456789abcdefABCDEF12',
      '',
      'a'.repeat(25),
      'org-1',
      'org_1',
      '..',
      'a/b',
      'a?b',
      'a#b',
      'a\\b',
      'a%20b',
      'a b',
      'é',
      'a\nb',
    ]

    for (const candidate of corpus) {
      expect(isValidLaunchSlug(candidate), `parity mismatch for ${JSON.stringify(candidate)}`).toBe(
        slugField.safeParse(candidate).success,
      )
    }
  })

  it('pins sidecar appointment ID limit to @quiver/types LAUNCH_LOOKUP_APPOINTMENT_ID_MAX_LEN (Bob code R1 SF-6)', () => {
    expect(SUNO_APPOINTMENT_ID_MAX_LEN).toBe(LAUNCH_LOOKUP_APPOINTMENT_ID_MAX_LEN)
    expect(isValidSunoAppointmentId('1')).toBe(true)
    expect(isValidSunoAppointmentId('9'.repeat(LAUNCH_LOOKUP_APPOINTMENT_ID_MAX_LEN))).toBe(true)
    expect(isValidSunoAppointmentId('9'.repeat(LAUNCH_LOOKUP_APPOINTMENT_ID_MAX_LEN + 1))).toBe(
      false,
    )
    expect(isValidSunoAppointmentId('')).toBe(false)
    expect(isValidSunoAppointmentId('900001a')).toBe(false)
    expect(isValidSunoAppointmentId(null)).toBe(false)
  })
})
