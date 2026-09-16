import { describe, expect, it } from 'vitest'
import {
  classifyOrigin,
  classifyPage,
  classifySession,
  extractIdentity,
  parseSunoPathIds,
} from '../src/classify.js'
import {
  HOME,
  MEDICAL_SCRIBES,
  PATIENT_DETAIL_LIVE,
  PATIENT_DETAIL_LIVE_PATH,
  PATIENT_DETAIL_NON_DIGIT,
  PATIENTS_LIST,
  PATIENTS_LIST_SLASH,
  SCHEDULING,
  SCHEDULING_PREFIX,
  VISIT_DETAIL_LIVE,
  VISIT_DETAIL_LIVE_PATH,
  VISIT_DETAIL_NON_DIGIT,
} from './fixtures/unconfirmed-urls.js'

const LOGIN = 'https://app.suno.tech/login'
const OTHER_IN_ORIGIN = 'https://app.suno.tech/some-other-path'
const PARTNER_API = `https://${['prod', 'suno', 'tech'].join('.')}/v1/`

describe('classifyOrigin', () => {
  it('accepts the locked app origin', () => {
    expect(classifyOrigin(LOGIN).ok).toBe(true)
  })

  it('rejects the Partner API host', () => {
    expect(classifyOrigin(PARTNER_API).ok).toBe(false)
  })

  it('rejects an unrelated origin', () => {
    expect(classifyOrigin('https://example.com/').ok).toBe(false)
  })
})

describe('classifySession', () => {
  it('is signed_out on the locked login URL', () => {
    expect(classifySession(LOGIN, { loginChromeVisible: true, appChromeVisible: false })).toBe(
      'signed_out',
    )
  })

  it('is signed_out when login chrome is visible even if the path is odd', () => {
    expect(
      classifySession(OTHER_IN_ORIGIN, { loginChromeVisible: true, appChromeVisible: false }),
    ).toBe('signed_out')
  })

  it('is signed_in when app chrome is visible and login is not', () => {
    expect(
      classifySession(OTHER_IN_ORIGIN, { loginChromeVisible: false, appChromeVisible: true }),
    ).toBe('signed_in')
  })

  it('is unknown when origin is ok but chrome is not observed', () => {
    expect(
      classifySession(OTHER_IN_ORIGIN, { loginChromeVisible: false, appChromeVisible: false }),
    ).toBe('unknown')
  })
})

describe('classifyPage', () => {
  it('is login on the locked login URL', () => {
    expect(classifyPage(LOGIN)).toBe('login')
  })

  it('is scheduler on /scheduling and /scheduling/…', () => {
    expect(classifyPage(SCHEDULING)).toBe('scheduler')
    expect(classifyPage(SCHEDULING_PREFIX)).toBe('scheduler')
  })

  it('is other on live list/home/scribe paths, not patient_detail', () => {
    expect(classifyPage(HOME)).toBe('other')
    expect(classifyPage(PATIENTS_LIST)).toBe('other')
    expect(classifyPage(PATIENTS_LIST_SLASH)).toBe('other')
    expect(classifyPage('/patients')).toBe('other')
    expect(classifyPage(MEDICAL_SCRIBES)).toBe('other')
    expect(classifyPage(OTHER_IN_ORIGIN)).toBe('other')
  })

  it('is patient_detail on /patients/{digits}/ (Mark live shape)', () => {
    expect(classifyPage(PATIENT_DETAIL_LIVE_PATH)).toBe('patient_detail')
    expect(classifyPage(PATIENT_DETAIL_LIVE)).toBe('patient_detail')
    expect(classifyPage('/patients/2540263')).toBe('patient_detail')
  })

  it('is visit_detail on /patients/{digits}/appointments/{digits} (Mark live shape)', () => {
    expect(classifyPage(VISIT_DETAIL_LIVE_PATH)).toBe('visit_detail')
    expect(classifyPage(VISIT_DETAIL_LIVE)).toBe('visit_detail')
    expect(classifyPage('/patients/2541797/appointments/10217020/')).toBe('visit_detail')
  })

  it('matches appointments before a bare patient id', () => {
    expect(classifyPage('/patients/2541797/appointments/10217020')).toBe('visit_detail')
    expect(classifyPage('/patients/2541797/')).toBe('patient_detail')
  })

  it('does not emit detail classes from non-digit slugs', () => {
    expect(classifyPage(PATIENT_DETAIL_NON_DIGIT)).toBe('other')
    expect(classifyPage(VISIT_DETAIL_NON_DIGIT)).toBe('other')
  })
})

describe('parseSunoPathIds', () => {
  it('parses digits from patient and visit paths and ignores the list', () => {
    expect(parseSunoPathIds(PATIENT_DETAIL_LIVE_PATH)).toEqual({ sunoPatientId: '2540263' })
    expect(parseSunoPathIds(VISIT_DETAIL_LIVE_PATH)).toEqual({
      sunoPatientId: '2541797',
      appointmentId: '10217020',
    })
    expect(parseSunoPathIds(PATIENTS_LIST)).toEqual({})
  })
})

describe('extractIdentity', () => {
  it('is not_observed when signals are empty', () => {
    expect(extractIdentity({})).toEqual({ kind: 'not_observed' })
  })

  it('is not_observed when only staff is present', () => {
    expect(extractIdentity({ staff: 'Pat' })).toEqual({ kind: 'not_observed' })
  })

  it('is practice_only when Ask A practice fields exist without staff', () => {
    expect(
      extractIdentity({ practice: 'Synthetic Practice Label', practiceId: 'prac-syn-1' }),
    ).toEqual({
      kind: 'practice_only',
      practice: 'Synthetic Practice Label',
      practiceId: 'prac-syn-1',
      clinicId: undefined,
    })
  })

  it('is observed when staff and practice allowlisted fields exist', () => {
    expect(
      extractIdentity({
        staff: 'Pat Example',
        staffId: 'staff-syn-1',
        staffEmail: 'pat@example.test',
        practice: 'Synthetic Practice Label',
        practiceId: 'prac-syn-1',
      }),
    ).toEqual({
      kind: 'observed',
      staff: 'Pat Example',
      staffId: 'staff-syn-1',
      staffEmail: 'pat@example.test',
      practice: 'Synthetic Practice Label',
      practiceId: 'prac-syn-1',
      clinicId: undefined,
    })
  })
})
