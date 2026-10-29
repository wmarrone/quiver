import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { extractIdentity } from '../src/classify.js'
import { mountSidecarPanel, SIDECAR_HOST_ID } from '../src/panel.js'
import {
  mapSelectedClinic,
  readSelectedClinicRaw,
  SELECTED_CLINIC_KEY,
} from '../src/selectedClinic.js'

const BANNED_EMAIL = 'banned-clinic@example.test'
const BANNED_EIN = '12-3456789'
const BANNED_NPI = '1999999999'
const BANNED_ADDRESS = '1 Ban Street'
const BANNED_PHONE = '555-0100'
const BANNED_TOKEN = 'header.payload.sig'
const BANNED_STRIPE = 'cus_synthetic_ban'
const BANNED_ACCOUNT = 'should-not-appear-account-key'

function dirtyClinicJson(): string {
  const secretKey = ['docu', 'mo_account_key'].join('')
  return JSON.stringify({
    id: 'clinic-syn-1',
    name: 'Synthetic Practice Label',
    practice: { id: 'prac-syn-1', name: 'Synthetic Practice Label' },
    email: BANNED_EMAIL,
    ein: BANNED_EIN,
    npi: BANNED_NPI,
    address: BANNED_ADDRESS,
    phone: BANNED_PHONE,
    jwt: BANNED_TOKEN,
    stripe_customer: BANNED_STRIPE,
    [secretKey]: BANNED_ACCOUNT,
  })
}

describe('readSelectedClinicRaw', () => {
  it('reads only the named key through getItem', () => {
    const calls: string[] = []
    const storage = {
      getItem(key: string) {
        calls.push(key)
        return dirtyClinicJson()
      },
    }
    expect(readSelectedClinicRaw(storage)).toBe(dirtyClinicJson())
    expect(calls).toEqual([SELECTED_CLINIC_KEY])
  })
})

describe('mapSelectedClinic', () => {
  it('keep allowlisted practice/clinic fields and drops banned extras', () => {
    const mapped = mapSelectedClinic(dirtyClinicJson())
    expect(mapped).toEqual({
      practiceId: 'prac-syn-1',
      clinicId: 'clinic-syn-1',
      practice: 'Synthetic Practice Label',
    })
    const dumped = JSON.stringify(mapped)
    expect(dumped).not.toContain(BANNED_EMAIL)
    expect(dumped).not.toContain(BANNED_EIN)
    expect(dumped).not.toContain(BANNED_NPI)
    expect(dumped).not.toContain(BANNED_ADDRESS)
    expect(dumped).not.toContain(BANNED_PHONE)
    expect(dumped).not.toContain(BANNED_TOKEN)
    expect(dumped).not.toContain(BANNED_STRIPE)
    expect(dumped).not.toContain(BANNED_ACCOUNT)
  })

  it('does not leak banned extras into the panel', () => {
    const identity = extractIdentity(mapSelectedClinic(dirtyClinicJson()))
    const host = mountSidecarPanel(document, {
      kind: 'ready',
      originOk: true,
      session: 'signed_in',
      route: '/patients',
      params: {},
      extras: {},
      identity,
    })
    const text = host.shadowRoot?.textContent ?? ''
    expect(host.id).toBe(SIDECAR_HOST_ID)
    expect(text).toContain('practice_only')
    expect(text).toContain('prac-syn-1')
    expect(text).toContain('Synthetic Practice Label')
    expect(text).not.toContain(BANNED_EMAIL)
    expect(text).not.toContain(BANNED_EIN)
    expect(text).not.toContain(BANNED_NPI)
    expect(text).not.toContain(BANNED_ADDRESS)
    expect(text).not.toContain(BANNED_PHONE)
    expect(text).not.toContain(BANNED_TOKEN)
    expect(text).not.toContain(BANNED_STRIPE)
    expect(text).not.toContain(BANNED_ACCOUNT)
  })
})

describe('localStorage access surface', () => {
  it('mentions localStorage only in the named helper modules', () => {
    const dir = path.join(process.cwd(), 'src')
    for (const name of readdirSync(dir).filter((file) => file.endsWith('.ts'))) {
      const text = readFileSync(path.join(dir, name), 'utf8')
      if (name === 'selectedClinic.ts') {
        expect(text).toContain('localStorage')
        expect(text).toContain('getItem(SELECTED_CLINIC_KEY)')
        expect(text).not.toContain('setItem')
        expect(text).not.toContain('Object.keys')
        expect(text).not.toContain('.key(')
      } else if (name === 'dockPreference.ts') {
        expect(text).toContain('localStorage')
        expect(text).toContain('getItem(DOCK_PREFERENCE_KEY)')
        expect(text).toContain('setItem(')
        expect(text).toContain('DOCK_PREFERENCE_KEY')
        expect(text).not.toContain('selectedClinic')
        expect(text).not.toContain('Object.keys')
        expect(text).not.toContain('.key(')
      } else {
        expect(text).not.toContain('localStorage')
      }
    }
  })
})

describe('empty clinic', () => {
  beforeEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>'
  })

  it('is empty when missing or invalid', () => {
    expect(mapSelectedClinic(null)).toEqual({})
    expect(mapSelectedClinic('not-json')).toEqual({})
  })
})
