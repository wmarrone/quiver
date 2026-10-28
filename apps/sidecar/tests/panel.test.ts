import { readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { mountSpikePanel, SPIKE_BANNER_TEXT, SPIKE_PANEL_HOST_ID } from '../src/panel.js'
import { createSpaHrefWatcher, syncSidecar } from '../src/sync.js'
import { CHART_NOTES } from './fixtures/unconfirmed-urls.js'

const LOGIN = 'https://app.suno.tech/login'
const OTHER_IN_ORIGIN = 'https://app.suno.tech/some-other-path'

const PATIENT_NAME = 'Ada Testpatient'
const PATIENT_DOB = '1901-02-03'
const PATIENT_NOTE = 'synthetic chart note xyz'

function panelSource(): string {
  return readFileSync(path.join(process.cwd(), 'src/panel.ts'), 'utf8')
}

beforeEach(() => {
  document.documentElement.innerHTML = '<head></head><body></body>'
})

describe('mountSpikePanel', () => {
  it('uses the named host id and open shadow with CSS inside the shadow', () => {
    const host = mountSpikePanel(document, { kind: 'loading' })
    expect(host.id).toBe(SPIKE_PANEL_HOST_ID)
    expect(host.shadowRoot).not.toBeNull()
    expect(host.querySelector('style')).toBeNull()
    expect(host.shadowRoot?.querySelector('style')).not.toBeNull()
  })

  it('keeps the SPIKE / not-for-PHI-sharing banner on loading and error', () => {
    const loading = mountSpikePanel(document, { kind: 'loading' })
    expect(loading.shadowRoot?.textContent).toContain(SPIKE_BANNER_TEXT)
    expect(loading.shadowRoot?.textContent).toContain('"kind": "loading"')

    const errored = mountSpikePanel(document, { kind: 'error' })
    expect(errored.shadowRoot?.textContent).toContain(SPIKE_BANNER_TEXT)
    expect(errored.shadowRoot?.textContent).toContain('"kind": "error"')
    expect(document.querySelectorAll(`#${SPIKE_PANEL_HOST_ID}`).length).toBe(1)
  })

  it('shows signed_out and login on the login fixture without form controls', () => {
    const host = mountSpikePanel(document, {
      kind: 'ready',
      originOk: true,
      session: 'signed_out',
      route: '/login',
      params: {},
      extras: {},
      identity: { kind: 'not_observed' },
    })
    const text = host.shadowRoot?.textContent ?? ''
    expect(text).toContain(SPIKE_BANNER_TEXT)
    expect(text).toContain('signed_out')
    expect(text).toContain('login')
    expect(host.shadowRoot?.querySelectorAll('input, textarea, select').length).toBe(0)
  })

  it('does not create a second host on update', () => {
    mountSpikePanel(document, { kind: 'loading' })
    mountSpikePanel(document, { kind: 'error' })
    expect(document.querySelectorAll(`#${SPIKE_PANEL_HOST_ID}`).length).toBe(1)
  })

  it('does not call HTMLElement focus helpers', () => {
    expect(panelSource()).not.toContain('.foc' + 'us(')
  })
})

describe('PHI non-echo', () => {
  it('does not copy synthetic patient name, DOB, or note into the panel', () => {
    document.body.innerHTML = `
      <main>
        <h1>${PATIENT_NAME}</h1>
        <p>DOB ${PATIENT_DOB}</p>
        <article>${PATIENT_NOTE}</article>
      </main>
    `
    syncSidecar(document, LOGIN)
    const host = document.getElementById(SPIKE_PANEL_HOST_ID)
    const text = host?.shadowRoot?.textContent ?? ''
    expect(text).toContain(SPIKE_BANNER_TEXT)
    expect(text).not.toContain(PATIENT_NAME)
    expect(text).not.toContain(PATIENT_DOB)
    expect(text).not.toContain(PATIENT_NOTE)
  })
})

describe('route template on the rail', () => {
  it('prints the path template and the named id', () => {
    syncSidecar(document, CHART_NOTES)
    const text = document.getElementById(SPIKE_PANEL_HOST_ID)?.shadowRoot?.textContent ?? ''
    expect(text).toContain('"/patients/:patientId/chart-notes"')
    expect(text).toContain('"patientId": "9000001"')
  })
})

describe('SPA href watcher', () => {
  it('updates panel fields on pathname change and keeps one host', () => {
    let href = LOGIN
    const watcher = createSpaHrefWatcher(
      () => href,
      (next) => {
        syncSidecar(document, next)
      },
    )
    syncSidecar(document, href)
    const first = document.getElementById(SPIKE_PANEL_HOST_ID)
    expect(first?.shadowRoot?.textContent).toContain('login')

    href = OTHER_IN_ORIGIN
    watcher.notify()
    expect(document.querySelectorAll(`#${SPIKE_PANEL_HOST_ID}`).length).toBe(1)
    const otherText = document.getElementById(SPIKE_PANEL_HOST_ID)?.shadowRoot?.textContent ?? ''
    expect(otherText).toContain('"/some-other-path"')
    expect(otherText).not.toContain('session: signed_out')

    document.body.innerHTML = '<nav><a href="/scheduling">Schedule</a></nav>'
    href = 'https://app.suno.tech/scheduling'
    watcher.notify()
    expect(document.querySelectorAll(`#${SPIKE_PANEL_HOST_ID}`).length).toBe(1)
    const schedulingText =
      document.getElementById(SPIKE_PANEL_HOST_ID)?.shadowRoot?.textContent ?? ''
    expect(schedulingText).toContain('"/scheduling"')
    expect(schedulingText).toContain('signed_in')
    expect(schedulingText).toContain('not_observed')
  })
})
