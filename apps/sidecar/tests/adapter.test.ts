import { readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { mapIdentitySignals, mapSessionSignals } from '../src/adapter.js'
import { classifySession } from '../src/classify.js'
import { mountSpikePanel, SPIKE_PANEL_HOST_ID } from '../src/panel.js'
import { extractIdentity } from '../src/classify.js'

const LOGIN = 'https://app.suno.tech/login'
const SECRET = 'otp-or-password-secret-9999'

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
      page: 'login',
      identity,
    })
    expect(host.id).toBe(SPIKE_PANEL_HOST_ID)
    expect(host.shadowRoot?.textContent).not.toContain(SECRET)
  })
})
