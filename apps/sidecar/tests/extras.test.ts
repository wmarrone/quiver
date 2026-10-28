import { beforeEach, describe, expect, it } from 'vitest'
import { collectExtras, type ExtraExtractor } from '../src/extras.js'
import { SPIKE_PANEL_HOST_ID } from '../src/panel.js'
import { syncSidecar, watchDocumentMarkup } from '../src/sync.js'

const NOAH_URL = 'https://app.suno.tech/patients/9000001/noah'
const PATIENT_URL = 'https://app.suno.tech/patients/9000001'
const NOAH_ID = 'noah-syn-1'
const NOAH_ES_ID = 'es-syn-1'
const SECRET = 'otp-or-password-secret-9999'
const PATIENT_NAME = 'Ada Testpatient'

function noahInputs(): string {
  return `
    <input id="noah-id" value="${NOAH_ID}" />
    <input id="noah-es-id" value="${NOAH_ES_ID}" />
    <input id="secret" type="password" value="${SECRET}" />
    <p>${PATIENT_NAME}</p>
  `
}

beforeEach(() => {
  document.documentElement.innerHTML = '<head></head><body></body>'
})

describe('collectExtras', () => {
  it('reads noah ids from the named inputs and skips a password field', () => {
    document.body.innerHTML = noahInputs()
    expect(collectExtras(document, '/patients/:patientId/noah')).toEqual({
      noah_id: NOAH_ID,
      noah_es_id: NOAH_ES_ID,
    })
  })

  it('does not read a password-typed noah input', () => {
    document.body.innerHTML = '<input id="noah-id" type="password" value="secret-noah" />'
    expect(collectExtras(document, '/patients/:patientId/noah')).toEqual({})
  })

  it('omits a missing or blank noah input', () => {
    document.body.innerHTML = '<input id="noah-id" value="  " />'
    expect(collectExtras(document, '/patients/:patientId/noah')).toEqual({})
  })

  it('does not read noah inputs on another route', () => {
    document.body.innerHTML = noahInputs()
    expect(collectExtras(document, '/patients/:patientId')).toEqual({})
  })

  it('runs one reader on every route it is attached to, and keeps the first key', () => {
    const routeA = '/patients/:patientId/noah'
    const routeB = '/audiology/:audiologyId'
    const shared: ExtraExtractor = {
      routes: [routeA, routeB],
      read: () => ({ shared_id: 'syn-1', noah_id: 'from-shared' }),
    }
    const earlier: ExtraExtractor = {
      routes: [routeA],
      read: () => ({ noah_id: 'from-earlier' }),
    }
    expect(collectExtras(document, routeA, [earlier, shared])).toEqual({
      noah_id: 'from-earlier',
      shared_id: 'syn-1',
    })
    expect(collectExtras(document, routeB, [earlier, shared])).toEqual({
      shared_id: 'syn-1',
      noah_id: 'from-shared',
    })
    expect(collectExtras(document, '/patients/:patientId', [earlier, shared])).toEqual({})
  })
})

describe('markup resync', () => {
  it('fills noah extras when the inputs arrive without an href change', async () => {
    syncSidecar(document, NOAH_URL)
    const before = document.getElementById(SPIKE_PANEL_HOST_ID)?.shadowRoot?.textContent ?? ''
    expect(before).not.toContain(NOAH_ID)

    const stop = watchDocumentMarkup(document, () => {
      syncSidecar(document, NOAH_URL)
    })
    document.body.insertAdjacentHTML('beforeend', noahInputs())
    await new Promise((resolve) => setTimeout(resolve, 0))
    stop()

    const after = document.getElementById(SPIKE_PANEL_HOST_ID)?.shadowRoot?.textContent ?? ''
    expect(after).toContain(`"noah_id": "${NOAH_ID}"`)
    expect(after).toContain(`"noah_es_id": "${NOAH_ES_ID}"`)
    expect(document.querySelectorAll(`#${SPIKE_PANEL_HOST_ID}`).length).toBe(1)
  })
})

describe('inventory order number', () => {
  const editUrl = 'https://app.suno.tech/inventory/9000008/edit'
  const orderNumber = 'CO-9000008'

  it('reads clinic-order-number only on the inventory edit route', () => {
    document.body.innerHTML = `<input id="clinic-order-number" value="${orderNumber}" />`
    expect(collectExtras(document, '/inventory/:inventoryId/edit')).toEqual({
      order_number: orderNumber,
    })
    expect(collectExtras(document, '/inventory/:inventoryId')).toEqual({})

    syncSidecar(document, editUrl)
    const text = document.getElementById(SPIKE_PANEL_HOST_ID)?.shadowRoot?.textContent ?? ''
    expect(text).toContain('"/inventory/:inventoryId/edit"')
    expect(text).toContain(`"order_number": "${orderNumber}"`)
    expect(text).toContain('"inventoryId": "9000008"')
  })
})

describe('noah extras on the rail', () => {
  it('prints noah ids only when the route is the noah page', () => {
    document.body.innerHTML = noahInputs()
    syncSidecar(document, NOAH_URL)
    const onNoah = document.getElementById(SPIKE_PANEL_HOST_ID)?.shadowRoot?.textContent ?? ''
    expect(onNoah).toContain(`"noah_id": "${NOAH_ID}"`)
    expect(onNoah).toContain(`"noah_es_id": "${NOAH_ES_ID}"`)
    expect(onNoah).toContain('"/patients/:patientId/noah"')
    expect(onNoah).not.toContain(SECRET)
    expect(onNoah).not.toContain(PATIENT_NAME)

    syncSidecar(document, PATIENT_URL)
    const onPatient = document.getElementById(SPIKE_PANEL_HOST_ID)?.shadowRoot?.textContent ?? ''
    expect(onPatient).toContain('"/patients/:patientId"')
    expect(onPatient).not.toContain(NOAH_ID)
    expect(onPatient).not.toContain(NOAH_ES_ID)
  })
})
