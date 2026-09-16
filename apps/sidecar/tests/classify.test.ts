import { describe, expect, it } from 'vitest'
import { classifyOrigin, classifyPage, classifySession, extractIdentity } from '../src/classify.js'
import {
  HOME,
  MEDICAL_SCRIBES,
  PATIENT_DETAIL_UNCONFIRMED,
  PATIENTS_LIST,
  SCHEDULING,
  SCHEDULING_PREFIX,
  VISIT_DETAIL_UNCONFIRMED,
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
    expect(classifyPage(MEDICAL_SCRIBES)).toBe('other')
    expect(classifyPage(OTHER_IN_ORIGIN)).toBe('other')
  })

  it('does not emit patient_detail or visit_detail from unconfirmed chart hypotheses', () => {
    expect(classifyPage(PATIENT_DETAIL_UNCONFIRMED)).toBe('other')
    expect(classifyPage(VISIT_DETAIL_UNCONFIRMED)).toBe('other')
    expect(classifyPage(PATIENT_DETAIL_UNCONFIRMED)).not.toBe('patient_detail')
    expect(classifyPage(VISIT_DETAIL_UNCONFIRMED)).not.toBe('visit_detail')
  })
})

describe('extractIdentity', () => {
  it('is not_observed when signals are empty', () => {
    expect(extractIdentity({})).toEqual({ kind: 'not_observed' })
  })

  it('is not_observed when only one field is present', () => {
    expect(extractIdentity({ staff: 'Pat' })).toEqual({ kind: 'not_observed' })
  })
})
