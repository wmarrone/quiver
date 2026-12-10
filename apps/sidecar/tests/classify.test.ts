import { describe, expect, it } from 'vitest'
import {
  APP_ORIGIN,
  classifyOrigin,
  classifyRoute,
  classifySession,
  extractIdentity,
  isLoginPath,
  parseAppUrl,
  stripAppPathPrefix,
} from '../src/classify.js'
import { TEST_FIXTURE_PATH_PREFIX, TEST_WEB_ORIGIN } from '../src/targets.js'
import { SCHEDULING, SCHEDULING_PREFIX } from './fixtures/unconfirmed-urls.js'

const LOGIN = `${APP_ORIGIN}/login`
const OTHER_IN_ORIGIN = `${APP_ORIGIN}/some-other-path`
const PARTNER_API = `https://${['prod', 'suno', 'tech'].join('.')}/v1/`

describe('classifyOrigin', () => {
  it('accepts the locked app origin', () => {
    expect(classifyOrigin(LOGIN).ok).toBe(true)
  })

  it('rejects the Partner API host, unrelated origins, and invalid URLs', () => {
    expect(classifyOrigin(PARTNER_API).ok).toBe(false)
    expect(classifyOrigin('https://example.com/').ok).toBe(false)
    expect(classifyOrigin('not-a-url').ok).toBe(false)
  })

  it('enforces path-prefix isolation for the test fixture fallback (BH243P2-1)', () => {
    expect(
      classifyOrigin(
        `${TEST_WEB_ORIGIN}/bolt/fixture/patients/9000001`,
        TEST_WEB_ORIGIN,
        TEST_FIXTURE_PATH_PREFIX,
      ).ok,
    ).toBe(true)
    expect(
      classifyOrigin(`${TEST_WEB_ORIGIN}/bolt/fixture`, TEST_WEB_ORIGIN, TEST_FIXTURE_PATH_PREFIX)
        .ok,
    ).toBe(true)
    expect(
      classifyOrigin(
        `${TEST_WEB_ORIGIN}/patients/9000001`,
        TEST_WEB_ORIGIN,
        TEST_FIXTURE_PATH_PREFIX,
      ),
    ).toEqual({ ok: false, reason: 'outside app path prefix' })
    expect(
      classifyOrigin(`${TEST_WEB_ORIGIN}/admin/docs`, TEST_WEB_ORIGIN, TEST_FIXTURE_PATH_PREFIX).ok,
    ).toBe(false)
    expect(stripAppPathPrefix('/bolt/fixture/login', '/bolt/fixture/')).toBe('/login')
    expect(stripAppPathPrefix('/bolt/fixture', 'bolt/fixture')).toBe('/')
    expect(
      parseAppUrl(`${TEST_WEB_ORIGIN}/admin`, TEST_WEB_ORIGIN, TEST_FIXTURE_PATH_PREFIX),
    ).toBeNull()
  })
})

describe('classifySession', () => {
  it('is signed_out on the locked login URL', () => {
    expect(classifySession(LOGIN, { loginChromeVisible: true, appChromeVisible: false })).toBe(
      'signed_out',
    )
    expect(
      isLoginPath(
        `${TEST_WEB_ORIGIN}/bolt/fixture/login`,
        TEST_WEB_ORIGIN,
        TEST_FIXTURE_PATH_PREFIX,
      ),
    ).toBe(true)
    expect(isLoginPath(`${TEST_WEB_ORIGIN}/login`, TEST_WEB_ORIGIN, TEST_FIXTURE_PATH_PREFIX)).toBe(
      false,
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

  it('is unknown when origin is off-origin or chrome is not observed', () => {
    expect(
      classifySession(PARTNER_API, { loginChromeVisible: false, appChromeVisible: true }),
    ).toBe('unknown')
    expect(
      classifySession(OTHER_IN_ORIGIN, { loginChromeVisible: false, appChromeVisible: false }),
    ).toBe('unknown')
  })
})

describe('classifyRoute', () => {
  it('returns null off the app origin or outside fixture prefix', () => {
    expect(classifyRoute(PARTNER_API)).toBeNull()
    expect(classifyRoute('https://example.com/patients/1')).toBeNull()
    expect(
      classifyRoute(
        `${TEST_WEB_ORIGIN}/patients/9000001`,
        TEST_WEB_ORIGIN,
        TEST_FIXTURE_PATH_PREFIX,
      ),
    ).toBeNull()
    expect(
      classifyRoute(
        `${TEST_WEB_ORIGIN}/bolt/fixture/patients/9000001`,
        TEST_WEB_ORIGIN,
        TEST_FIXTURE_PATH_PREFIX,
      ),
    ).toEqual({ route: '/patients/:patientId', params: { patientId: '9000001' } })
  })

  it('collapses the login and scheduling sections', () => {
    expect(classifyRoute(LOGIN)).toEqual({ route: '/login', params: {} })
    expect(classifyRoute(`${APP_ORIGIN}/login/sso?next=/patients`)).toEqual({
      route: '/login',
      params: {},
    })
    expect(classifyRoute(SCHEDULING)).toEqual({ route: '/scheduling', params: {} })
    expect(classifyRoute(SCHEDULING_PREFIX)).toEqual({ route: '/scheduling', params: {} })
    expect(classifyRoute(`${APP_ORIGIN}/scheduling/clinic/42/day/20260916`)).toEqual({
      route: '/scheduling',
      params: {},
    })
  })

  it('names each digit segment from the word in front of it', () => {
    expect(classifyRoute(`${APP_ORIGIN}/patients/9000001/chart-notes/3`)).toEqual({
      route: '/patients/:patientId/chart-notes/:chartNoteId',
      params: { patientId: '9000001', chartNoteId: '3' },
    })
    expect(classifyRoute(`${APP_ORIGIN}/patients/9000001/appointments/55`)).toEqual({
      route: '/patients/:patientId/appointments/:appointmentId',
      params: { patientId: '9000001', appointmentId: '55' },
    })
    expect(classifyRoute(`${APP_ORIGIN}/patients/9000001/`)).toEqual({
      route: '/patients/:patientId',
      params: { patientId: '9000001' },
    })
    expect(classifyRoute(`${APP_ORIGIN}/patients/9000001/appointments/777002`)).toEqual({
      route: '/patients/:patientId/appointments/:appointmentId',
      params: { patientId: '9000001', appointmentId: '777002' },
    })
    expect(classifyRoute(`${APP_ORIGIN}/address/4`)).toEqual({
      route: '/address/:addressId',
      params: { addressId: '4' },
    })
    expect(classifyRoute(`${APP_ORIGIN}/999/123`)).toEqual({
      route: '/:id/:id',
      params: {},
    })
  })
})

describe('extractIdentity', () => {
  it('returns not_observed, practice_only, and observed according to allowlisted fields', () => {
    expect(extractIdentity({})).toEqual({ kind: 'not_observed' })
    expect(extractIdentity({ practice: 'Clinic A', practiceId: 'p-1', clinicId: 'c-1' })).toEqual({
      kind: 'practice_only',
      practice: 'Clinic A',
      practiceId: 'p-1',
      clinicId: 'c-1',
    })
    expect(
      extractIdentity({
        practice: 'Clinic A',
        clinicId: 'c-1',
        staff: 'Pat Example',
        staffEmail: 'pat@example.test',
      }),
    ).toEqual({
      kind: 'observed',
      staff: 'Pat Example',
      staffId: undefined,
      staffEmail: 'pat@example.test',
      practice: 'Clinic A',
      practiceId: undefined,
      clinicId: 'c-1',
    })
  })
})
