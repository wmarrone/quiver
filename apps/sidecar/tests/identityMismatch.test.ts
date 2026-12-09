import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ARROW_REFRESH_TYPE } from '../src/arrowContract.js'
import { staffFromBridgeEvent, USERS_ME_MESSAGE_TYPE } from '../src/bridge.js'
import { APP_ORIGIN } from '../src/classify.js'
import { LookupCoordinator } from '../src/lookupCoordinator.js'
import {
  applyArrowView,
  clearSidecarPanel,
  mountSidecarPanel,
  resetSidecarDock,
} from '../src/panel.js'
import { evaluateStaffIdentityMatch, normalizeEmail } from '../src/staffIdentity.js'
import { syncSidecar } from '../src/sync.js'
import { handleArrowRefresh } from '../src/workerHandler.js'

const OWN_ID = 'abcdefghijklmnopabcdefghijklmnop'
const TRUSTED_SENDER = {
  id: OWN_ID,
  frameId: 0,
  url: `${APP_ORIGIN}/patients/9000001`,
  tab: { id: 7, url: `${APP_ORIGIN}/patients/9000001` },
}

function jsonRes(status: number, body: unknown): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  } as unknown as Response
}

function sessionBody(overrides: { email?: string | null; impersonation?: unknown } = {}) {
  return {
    principal: {
      slug: 'usrjane',
      firstName: 'Jane',
      lastName: 'Doe',
      email: overrides.email === undefined ? 'jane.doe@example.com' : overrides.email,
    },
    impersonation: overrides.impersonation ?? null,
  }
}

beforeEach(() => {
  localStorage.clear()
  resetSidecarDock()
  clearSidecarPanel(document)
  document.documentElement.innerHTML =
    '<head></head><body><nav><a href="/patients">Patients</a></nav></body>'
})

describe('email-only identity mismatch guard (QVR-243-AC4a, BH243R2-1, BH243R2-2)', () => {
  it('normalizes emails strictly and rejects display names or partial fragments', () => {
    expect(normalizeEmail(' Jane.Doe@Example.com ')).toBe('jane.doe@example.com')
    expect(normalizeEmail('Jane Doe')).toBeNull()
    expect(normalizeEmail('jane@')).toBeNull()
    expect(normalizeEmail('@example.com')).toBeNull()
    expect(normalizeEmail('a@b@c.com')).toBeNull()
    expect(normalizeEmail('   ')).toBeNull()
    expect(normalizeEmail(null)).toBeNull()

    expect(evaluateStaffIdentityMatch(' Jane.Doe@Example.com ', 'jane.doe@example.com')).toBe(
      'match',
    )
    expect(evaluateStaffIdentityMatch('other@example.com', 'jane.doe@example.com')).toBe('mismatch')
    expect(evaluateStaffIdentityMatch('Jane Doe', 'jane.doe@example.com')).toBe('not_observed')
    expect(evaluateStaffIdentityMatch('jane.doe@example.com', null)).toBe('mismatch')
  })

  it('blocks clinic and patient GETs on mismatch and allows match / not_observed appropriately', async () => {
    const calledUrls: string[] = []
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input)
      calledUrls.push(url)
      if (url.endsWith('/auth/session')) return jsonRes(200, sessionBody())
      if (url.includes('/api/suno/sidecar/clinic')) {
        return jsonRes(200, {
          kind: 'linked',
          matches: [
            { orgSlug: 'org1', orgName: 'Arrow', locationSlug: 'loc1', locationName: 'Main' },
          ],
        })
      }
      if (url.includes('/launch-lookup')) {
        return jsonRes(200, { workspaceAvailable: true, visit: null, todaysVisits: [] })
      }
      return jsonRes(200, {
        items: [
          {
            slug: 'pat1',
            ehrId: '9000001',
            displayFullName: 'Ada Testpatient',
            dateOfBirth: '1952-03-04',
          },
        ],
      })
    })

    // 1. Mismatch -> only /auth/session called, zero /clinic or /cdr/patients or /launch-lookup
    const mismatchRes = await handleArrowRefresh(
      {
        type: ARROW_REFRESH_TYPE,
        requestId: 1,
        clinicId: 'c-1',
        patientId: '9000001',
        appointmentId: null,
        sunoStaffEmail: 'other@example.com',
      },
      TRUSTED_SENDER,
      { ownExtensionId: OWN_ID, fetchImpl: fetchMock as unknown as typeof fetch },
    )
    expect(mismatchRes?.view).toMatchObject({ kind: 'identity_mismatch' })
    expect(calledUrls).toHaveLength(1)
    expect(calledUrls[0]).toContain('/auth/session')

    // 2. Normalized case-insensitive match -> proceeds and sets staffMatch === 'match'
    calledUrls.length = 0
    const matchRes = await handleArrowRefresh(
      {
        type: ARROW_REFRESH_TYPE,
        requestId: 2,
        clinicId: 'c-1',
        patientId: '9000001',
        appointmentId: null,
        sunoStaffEmail: ' Jane.Doe@Example.com ',
      },
      TRUSTED_SENDER,
      { ownExtensionId: OWN_ID, fetchImpl: fetchMock as unknown as typeof fetch },
    )
    expect(matchRes?.view).toMatchObject({ kind: 'linked', staffMatch: 'match' })
    expect(calledUrls).toHaveLength(4)

    // 3. Display-name-only / absent -> 'not_observed'
    calledUrls.length = 0
    const notObservedRes = await handleArrowRefresh(
      {
        type: ARROW_REFRESH_TYPE,
        requestId: 3,
        clinicId: 'c-1',
        patientId: '9000001',
        appointmentId: null,
        sunoStaffEmail: 'Jane Doe',
      },
      TRUSTED_SENDER,
      { ownExtensionId: OWN_ID, fetchImpl: fetchMock as unknown as typeof fetch },
    )
    expect(notObservedRes?.view).toMatchObject({ kind: 'linked', staffMatch: 'not_observed' })

    // 4. Suno identity present cannot bypass Quiver 401 or 403
    const res401 = await handleArrowRefresh(
      {
        type: ARROW_REFRESH_TYPE,
        requestId: 4,
        clinicId: 'c-1',
        patientId: '9000001',
        appointmentId: null,
        sunoStaffEmail: 'jane.doe@example.com',
      },
      TRUSTED_SENDER,
      {
        ownExtensionId: OWN_ID,
        fetchImpl: (async () => jsonRes(401, {})) as unknown as typeof fetch,
      },
    )
    expect(res401?.view).toEqual({ kind: 'signed_out' })

    const res403 = await handleArrowRefresh(
      {
        type: ARROW_REFRESH_TYPE,
        requestId: 5,
        clinicId: 'c-1',
        patientId: '9000001',
        appointmentId: null,
        sunoStaffEmail: 'jane.doe@example.com',
      },
      TRUSTED_SENDER,
      {
        ownExtensionId: OWN_ID,
        fetchImpl: (async (input: string | URL) =>
          String(input).endsWith('/auth/session')
            ? jsonRes(200, sessionBody())
            : jsonRes(403, {})) as unknown as typeof fetch,
      },
    )
    expect(res403?.view).toMatchObject({ kind: 'no_access' })
  })
})

describe('end-to-end mismatch transition via bridge event (QVR-243-AC4b)', () => {
  it('clears Patient A immediately when a differing Suno staff email arrives from MAIN bridge', async () => {
    localStorage.setItem(
      'selectedClinic',
      JSON.stringify({ id: 'c-1', practice: { id: 'p-1', name: 'Arrow Clinic' } }),
    )
    const calledUrls: string[] = []
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input)
      calledUrls.push(url)
      if (url.endsWith('/auth/session')) return jsonRes(200, sessionBody())
      if (url.includes('/api/suno/sidecar/clinic')) {
        return jsonRes(200, {
          kind: 'linked',
          matches: [
            { orgSlug: 'org1', orgName: 'Arrow', locationSlug: 'loc1', locationName: 'Main' },
          ],
        })
      }
      if (url.includes('/launch-lookup')) {
        return jsonRes(200, { workspaceAvailable: true, visit: null, todaysVisits: [] })
      }
      return jsonRes(200, {
        items: [
          {
            slug: 'pata',
            ehrId: '9000001',
            displayFullName: 'Ada PatientA',
            dateOfBirth: '1952-03-04',
          },
        ],
      })
    })

    const coordinator = new LookupCoordinator({
      onViewChange: (view) => applyArrowView(document, view),
    })

    // Initial sync with unobserved staff renders Patient A + "Not you?" subline
    const ctx1 = syncSidecar(document, `${APP_ORIGIN}/patients/9000001`, {})
    const act1 = coordinator.beginLookup(
      {
        sunoSession: ctx1.session,
        clinicId: ctx1.clinicId,
        patientId: ctx1.patientId,
        appointmentId: ctx1.appointmentId,
        sunoStaffEmail: ctx1.sunoStaffEmail,
      },
      true,
    )
    if (act1.action !== 'fetch') throw new Error('expected fetch')
    const res1 = await handleArrowRefresh(act1.request, TRUSTED_SENDER, {
      ownExtensionId: OWN_ID,
      fetchImpl: fetchMock as unknown as typeof fetch,
    })
    coordinator.acceptResponse(res1!)

    const host = document.getElementById('quiver-sidecar-host')!
    expect(host.shadowRoot?.querySelector('[data-quiver-patient-name]')?.textContent).toBe(
      'Ada PatientA',
    )
    expect(host.shadowRoot?.querySelector('[data-quiver-not-you]')?.textContent).toBe(
      'Not you? Sign out of Quiver.',
    )

    // Bridge delivers differing Suno staff email -> clears Patient A, skips /cdr/patients, shows FLO243-6
    calledUrls.length = 0
    const bridgeStaff = staffFromBridgeEvent(
      new MessageEvent('message', {
        origin: APP_ORIGIN,
        source: window,
        data: {
          type: USERS_ME_MESSAGE_TYPE,
          payload: { id: 's-2', email: 'other.staff@example.com' },
        },
      }),
    )
    expect(bridgeStaff?.staffEmail).toBe('other.staff@example.com')

    const ctx2 = syncSidecar(document, `${APP_ORIGIN}/patients/9000001`, bridgeStaff ?? {})
    const act2 = coordinator.beginLookup(
      {
        sunoSession: ctx2.session,
        clinicId: ctx2.clinicId,
        patientId: ctx2.patientId,
        appointmentId: ctx2.appointmentId,
        sunoStaffEmail: ctx2.sunoStaffEmail,
      },
      false,
    )
    expect(act2.action).toBe('fetch')
    // Patient A cleared immediately BEFORE second response arrives
    expect(host.shadowRoot?.textContent).not.toContain('Ada PatientA')

    if (act2.action !== 'fetch') throw new Error('expected fetch')
    const res2 = await handleArrowRefresh(act2.request, TRUSTED_SENDER, {
      ownExtensionId: OWN_ID,
      fetchImpl: fetchMock as unknown as typeof fetch,
    })
    coordinator.acceptResponse(res2!)

    expect(calledUrls).toHaveLength(1)
    expect(calledUrls[0]).toContain('/auth/session')
    expect(host.shadowRoot?.querySelector('[data-quiver-message]')?.textContent).toBe(
      "Quiver is signed in as Jane Doe, which doesn't match the Suno user. Sign out of Quiver and sign in as yourself.",
    )
    expect(host.shadowRoot?.querySelector('[data-quiver-not-you]')).toBeNull()
    expect(host.shadowRoot?.textContent).not.toContain('Ada PatientA')
  })
})

describe('fail-closed impersonation guard (QVR-243-AC4c, OQ-3, FLO243P-2, FLO243P-3)', () => {
  it('blocks clinic & patient GETs, hides impersonated viewer name, and renders verbatim FLO243P-3 copy', async () => {
    const calledUrls: string[] = []
    const fetchMock = vi.fn(async (input: string | URL) => {
      calledUrls.push(String(input))
      return jsonRes(
        200,
        sessionBody({
          impersonation: {
            actorUserSlug: 'op1',
            actorName: 'Operator Admin',
            targetOrgSlug: 'org1',
          },
        }),
      )
    })

    const res = await handleArrowRefresh(
      {
        type: ARROW_REFRESH_TYPE,
        requestId: 1,
        clinicId: 'c-1',
        patientId: '9000001',
        appointmentId: null,
        sunoStaffEmail: null,
      },
      TRUSTED_SENDER,
      { ownExtensionId: OWN_ID, fetchImpl: fetchMock as unknown as typeof fetch },
    )

    expect(res).toEqual({ requestId: 1, view: { kind: 'impersonating' } })
    expect(calledUrls).toHaveLength(1)
    expect(calledUrls[0]).toContain('/auth/session')

    const host = mountSidecarPanel(document, {
      kind: 'ready',
      originOk: true,
      session: 'signed_in',
      route: '/patients/:patientId',
      params: { patientId: '9000001' },
      identity: { kind: 'not_observed' },
    })
    applyArrowView(document, res!.view)

    expect(host.shadowRoot?.querySelector('[data-quiver-viewer-name]')).toBeNull()
    expect(host.shadowRoot?.querySelector('[data-quiver-not-you]')).toBeNull()
    expect(host.shadowRoot?.textContent).not.toContain('Jane Doe')
    expect(host.shadowRoot?.querySelector('[data-quiver-message]')?.textContent).toBe(
      'Quiver is in an acting-as session, so patient lookup is off. Exit impersonation in Quiver, then sign in as yourself.',
    )
  })
})
