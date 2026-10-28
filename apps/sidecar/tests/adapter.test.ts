import { readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { mapIdentitySignals, mapSessionSignals } from '../src/adapter.js'
import { classifyRoute, classifySession, extractIdentity } from '../src/classify.js'
import { mountSpikePanel, SPIKE_PANEL_HOST_ID } from '../src/panel.js'
import { PATIENTS_LIST, SCHEDULING } from './fixtures/unconfirmed-urls.js'

const LOGIN = 'https://app.suno.tech/login'
const SECRET = 'otp-or-password-secret-9999'
const SYNTHETIC_PATIENT = 'Ada Testpatient'

function adapterSource(): string {
  return readFileSync(path.join(process.cwd(), 'src/adapter.ts'), 'utf8')
}

beforeEach(() => {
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
    const host = mountSpikePanel(document, {
      kind: 'ready',
      originOk: true,
      session: 'signed_out',
      route: '/login',
      params: {},
      extras: {},
      identity,
    })
    expect(host.id).toBe(SPIKE_PANEL_HOST_ID)
    expect(host.shadowRoot?.textContent).not.toContain(SECRET)
  })

  it('sets appChromeVisible from shell nav hrefs and classifies signed_in', () => {
    document.body.innerHTML = `
      <nav>
        <a href="/scheduling">Schedule</a>
        <a href="/patients">Patients</a>
      </nav>
    `
    const signals = mapSessionSignals(document)
    expect(signals).toEqual({ loginChromeVisible: false, appChromeVisible: true })
    expect(classifySession(SCHEDULING, signals)).toBe('signed_in')
    expect(classifyRoute(SCHEDULING)).toEqual({ route: '/scheduling', params: {} })
    expect(extractIdentity(mapIdentitySignals(document))).toEqual({ kind: 'not_observed' })
  })

  it('does not copy patients-list PHI into identity or the panel', () => {
    document.body.innerHTML = `
      <nav>
        <a href="/patients">Patients</a>
      </nav>
      <main>
        <h1>${SYNTHETIC_PATIENT}</h1>
        <p>DOB 1901-02-03</p>
        <article>synthetic chart note xyz</article>
      </main>
    `
    const signals = mapSessionSignals(document)
    expect(signals.appChromeVisible).toBe(true)
    expect(classifySession(PATIENTS_LIST, signals)).toBe('signed_in')
    expect(classifyRoute(PATIENTS_LIST)).toEqual({ route: '/patients', params: {} })

    const identity = extractIdentity(mapIdentitySignals(document))
    expect(identity).toEqual({ kind: 'not_observed' })

    const host = mountSpikePanel(document, {
      kind: 'ready',
      originOk: true,
      session: 'signed_in',
      route: '/patients',
      params: {},
      extras: {},
      identity,
    })
    const text = host.shadowRoot?.textContent ?? ''
    expect(text).toContain('signed_in')
    expect(text).toContain('not_observed')
    expect(text).not.toContain(SYNTHETIC_PATIENT)
    expect(text).not.toContain('1901-02-03')
    expect(text).not.toContain('synthetic chart note xyz')
  })
})
