import { readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { mapIdentitySignals, mapSessionSignals } from '../src/adapter.js'
import { APP_ORIGIN, classifyRoute, classifySession, extractIdentity } from '../src/classify.js'
import { clearSidecarPanel, mountSidecarPanel, SIDECAR_HOST_ID } from '../src/panel.js'
import { PATIENTS_LIST, SCHEDULING } from './fixtures/unconfirmed-urls.js'

const LOGIN = `${APP_ORIGIN}/login`
const SECRET = 'otp-or-password-secret-9999'
const SYNTHETIC_PATIENT = 'Ada Testpatient'

function adapterSource(): string {
  return readFileSync(path.join(process.cwd(), 'src/adapter.ts'), 'utf8')
}

beforeEach(() => {
  clearSidecarPanel(document)
  document.documentElement.innerHTML = '<head></head><body></body>'
})

describe('mapSessionSignals', () => {
  it('does not read input field contents', () => {
    expect(adapterSource()).not.toContain('.val' + 'ue')
  })

  it('uses password-field presence only and never surfaces secrets', () => {
    document.body.innerHTML = `
      <form>
        <input type="password" />
        <input type="text" />
      </form>
    `
    const password = document.querySelector('input[type="password"]')
    const otp = document.querySelector('input[type="text"]')
    if (password instanceof HTMLInputElement) password.setAttribute('value', SECRET)
    if (otp instanceof HTMLInputElement) otp.setAttribute('value', SECRET)

    const signals = mapSessionSignals(document)
    expect(signals).toEqual({ loginChromeVisible: true, appChromeVisible: false })
    expect(JSON.stringify(signals)).not.toContain(SECRET)
    expect(classifySession(LOGIN, signals)).toBe('signed_out')

    const identity = extractIdentity(mapIdentitySignals(document))
    const host = mountSidecarPanel(document, {
      kind: 'ready',
      originOk: true,
      session: 'signed_out',
      route: '/login',
      params: {},
      identity,
    })
    expect(host.id).toBe(SIDECAR_HOST_ID)
    expect(host.shadowRoot?.textContent).not.toContain(SECRET)
  })

  it('sets appChromeVisible from shell nav hrefs and classifies signed_in', () => {
    document.body.innerHTML = `
      <nav>
        <a href="/scheduling">Schedule</a>
        <a href="/patients">Patients</a>
      </nav>
      <main><h1>${SYNTHETIC_PATIENT}</h1></main>
    `
    const signals = mapSessionSignals(document)
    expect(signals).toEqual({ loginChromeVisible: false, appChromeVisible: true })
    expect(classifySession(SCHEDULING, signals)).toBe('signed_in')
    expect(classifySession(PATIENTS_LIST, signals)).toBe('signed_in')
    expect(classifyRoute(SCHEDULING)).toEqual({ route: '/scheduling', params: {} })
    expect(classifyRoute(PATIENTS_LIST)).toEqual({ route: '/patients', params: {} })
    expect(JSON.stringify(signals)).not.toContain(SYNTHETIC_PATIENT)
  })

  it('strips fixture path prefixes on nav links and ignores off-origin nav links', () => {
    document.body.innerHTML = `
      <nav>
        <a href="https://evil.example/scheduling">Off origin</a>
      </nav>
    `
    expect(mapSessionSignals(document).appChromeVisible).toBe(false)

    document.body.innerHTML = `<nav><a href="/patients/">Patients</a></nav>`
    expect(mapSessionSignals(document).appChromeVisible).toBe(true)
  })

  it('leaves appChromeVisible false when neither password nor shell nav is present', () => {
    document.body.innerHTML = '<main><p>Loading…</p></main>'
    expect(mapSessionSignals(document)).toEqual({
      loginChromeVisible: false,
      appChromeVisible: false,
    })
  })
})
