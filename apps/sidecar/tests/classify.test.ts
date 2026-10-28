import { describe, expect, it } from 'vitest'
import { classifyOrigin, classifyRoute, classifySession, extractIdentity } from '../src/classify.js'
import { SCHEDULING, SCHEDULING_PREFIX } from './fixtures/unconfirmed-urls.js'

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

describe('classifyRoute', () => {
  it('returns null off the app origin', () => {
    expect(classifyRoute(PARTNER_API)).toBeNull()
    expect(classifyRoute('https://example.com/patients/1')).toBeNull()
  })

  it('collapses the login and scheduling sections', () => {
    expect(classifyRoute(LOGIN)).toEqual({ route: '/login', params: {} })
    expect(classifyRoute('https://app.suno.tech/login/sso?next=/patients')).toEqual({
      route: '/login',
      params: {},
    })
    expect(classifyRoute(SCHEDULING)).toEqual({ route: '/scheduling', params: {} })
    expect(classifyRoute(SCHEDULING_PREFIX)).toEqual({ route: '/scheduling', params: {} })
    expect(classifyRoute('https://app.suno.tech/scheduling/week/9000001')).toEqual({
      route: '/scheduling',
      params: {},
    })
  })

  it('leaves a path with no digits as that pathname', () => {
    expect(classifyRoute('https://app.suno.tech/home')).toEqual({ route: '/home', params: {} })
    expect(classifyRoute('https://app.suno.tech/patients/')).toEqual({
      route: '/patients',
      params: {},
    })
    expect(classifyRoute(OTHER_IN_ORIGIN)).toEqual({ route: '/some-other-path', params: {} })
  })

  it('names a digit from the word before it', () => {
    expect(classifyRoute('/patients/9000001')).toEqual({
      route: '/patients/:patientId',
      params: { patientId: '9000001' },
    })
    expect(classifyRoute('/reports/9000007')).toEqual({
      route: '/reports/:reportId',
      params: { reportId: '9000007' },
    })
    expect(classifyRoute('/visit-tracker/9000006')).toEqual({
      route: '/visit-tracker/:visitTrackerId',
      params: { visitTrackerId: '9000006' },
    })
    expect(classifyRoute('/chart-notes/9000002')).toEqual({
      route: '/chart-notes/:chartNoteId',
      params: { chartNoteId: '9000002' },
    })
    expect(classifyRoute('/address/9000008')).toEqual({
      route: '/address/:addressId',
      params: { addressId: '9000008' },
    })
    expect(classifyRoute('/patients/9000001/appointments/9000002/edit?tab=open')).toEqual({
      route: '/patients/:patientId/appointments/:appointmentId/edit',
      params: { patientId: '9000001', appointmentId: '9000002' },
    })
  })

  it('does not name a digit that follows a digit or a non-digit slug', () => {
    expect(classifyRoute('/patients/9000001/9000002')).toEqual({
      route: '/patients/:patientId/:id',
      params: { patientId: '9000001' },
    })
    expect(classifyRoute('/patients/fakeehrid0001/appointments/fakevisit0001')).toEqual({
      route: '/patients/fakeehrid0001/appointments/fakevisit0001',
      params: {},
    })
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
