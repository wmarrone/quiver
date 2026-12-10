import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArrowMatch, ArrowPatient, ArrowView, ArrowViewer } from '../src/arrowContract.js'
import { APP_ORIGIN } from '../src/classify.js'
import { LOOKUP_TIMEOUT_MS, LookupCoordinator } from '../src/lookupCoordinator.js'
import {
  applyArrowView,
  clearSidecarPanel,
  mountSidecarPanel,
  resetSidecarDock,
  SIDECAR_HOST_ID,
} from '../src/panel.js'
import { syncSidecar } from '../src/sync.js'
import type { PanelState } from '../src/types.js'

const VIEWER_A: ArrowViewer = {
  slug: 'usra',
  displayName: 'Alice Clinician',
  email: 'alice@clinic.test',
  isImpersonating: false,
}

const VIEWER_B: ArrowViewer = {
  slug: 'usrb',
  displayName: 'Bob Clinician',
  email: 'bob@clinic.test',
  isImpersonating: false,
}

const MATCH: ArrowMatch = {
  orgSlug: 'org1',
  orgName: 'Arrow Audiology',
  locationSlug: 'loc1',
  locationName: 'North Clinic',
}

const PATIENT_A: ArrowPatient = {
  slug: 'pata',
  displayName: 'Ada PatientA',
  dateOfBirth: '1952-03-04',
  orgSlug: 'org1',
  orgName: 'Arrow Audiology',
  locationName: 'North Clinic',
}

const PATIENT_B: ArrowPatient = {
  slug: 'patb',
  displayName: 'Ben PatientB',
  dateOfBirth: '1965-07-19',
  orgSlug: 'org1',
  orgName: 'Arrow Audiology',
  locationName: 'North Clinic',
}

function pageFor(session: 'signed_in' | 'signed_out', route: string): PanelState {
  return {
    kind: 'ready',
    originOk: true,
    session,
    route,
    params: {},
    identity: { kind: 'not_observed' },
  }
}

function linkedView(viewer: ArrowViewer, patient: ArrowPatient): ArrowView {
  return {
    kind: 'linked',
    viewer,
    staffMatch: 'not_observed',
    matches: [MATCH],
    patient: { kind: 'found', patients: [patient] },
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  resetSidecarDock()
  clearSidecarPanel(document)
  document.documentElement.innerHTML = '<head></head><body></body>'
})

afterEach(() => {
  vi.useRealTimers()
})

describe('out-of-order race safety (QVR-243-AC3c)', () => {
  it('drops late Patient A response after Patient B resolves first', () => {
    const host = mountSidecarPanel(document, pageFor('signed_in', '/patients/:patientId'))
    const coordinator = new LookupCoordinator({
      onViewChange: (view) => applyArrowView(document, view),
    })

    const reqA = coordinator.beginLookup(
      {
        sunoSession: 'signed_in',
        clinicId: 'c-1',
        patientId: '100',
        appointmentId: null,
        sunoStaffEmail: null,
      },
      true,
    )
    expect(reqA.action).toBe('fetch')
    if (reqA.action !== 'fetch') return

    // Navigate to Patient B before Patient A resolves
    const reqB = coordinator.beginLookup(
      {
        sunoSession: 'signed_in',
        clinicId: 'c-1',
        patientId: '200',
        appointmentId: null,
        sunoStaffEmail: null,
      },
      false,
    )
    expect(reqB.action).toBe('fetch')
    if (reqB.action !== 'fetch') return

    // Patient B settles first
    expect(
      coordinator.acceptResponse({
        requestId: reqB.request.requestId,
        view: linkedView(VIEWER_A, PATIENT_B),
      }),
    ).toBe(true)
    expect(host.shadowRoot?.querySelector('[data-quiver-patient-name]')?.textContent).toBe(
      'Ben PatientB',
    )

    // Late Patient A response arrives out of order and MUST be dropped
    expect(
      coordinator.acceptResponse({
        requestId: reqA.request.requestId,
        view: linkedView(VIEWER_A, PATIENT_A),
      }),
    ).toBe(false)
    expect(host.shadowRoot?.querySelector('[data-quiver-patient-name]')?.textContent).toBe(
      'Ben PatientB',
    )
    expect(host.shadowRoot?.textContent).not.toContain('Ada PatientA')
  })

  it('extracts appointmentId only on appointment route and clears/drops stale reply on appointment A -> B and appointment -> chart (QVR-245 AC 10)', () => {
    document.documentElement.innerHTML =
      '<head></head><body><nav><a href="/patients">Patients</a></nav></body>'
    expect(syncSidecar(document, `${APP_ORIGIN}/patients/9000001/`).appointmentId).toBeNull()
    expect(
      syncSidecar(document, `${APP_ORIGIN}/patients/9000001/appointments/777002`).appointmentId,
    ).toBe('777002')
    expect(
      syncSidecar(document, `${APP_ORIGIN}/patients/9000001/chart-notes/3`).appointmentId,
    ).toBeNull()
    expect(syncSidecar(document, `${APP_ORIGIN}/scheduling`).appointmentId).toBeNull()

    const host = mountSidecarPanel(
      document,
      pageFor('signed_in', '/patients/:patientId/appointments/:appointmentId'),
    )
    const coordinator = new LookupCoordinator({
      onViewChange: (view) => applyArrowView(document, view),
    })

    // Appointment A resolves
    const reqA = coordinator.beginLookup(
      {
        sunoSession: 'signed_in',
        clinicId: 'c-1',
        patientId: '9000001',
        appointmentId: '777002',
        sunoStaffEmail: null,
      },
      true,
    )
    expect(reqA.action).toBe('fetch')
    if (reqA.action !== 'fetch') return
    expect(reqA.request.appointmentId).toBe('777002')
    coordinator.acceptResponse({
      requestId: reqA.request.requestId,
      view: linkedView(VIEWER_A, PATIENT_A),
    })
    expect(host.shadowRoot?.querySelector('[data-quiver-launch-slot]')).not.toBeNull()

    // Appointment A -> Appointment B (same patient) clears launch slot in same render & drops late A
    const reqB = coordinator.beginLookup(
      {
        sunoSession: 'signed_in',
        clinicId: 'c-1',
        patientId: '9000001',
        appointmentId: '777003',
        sunoStaffEmail: null,
      },
      false,
    )
    expect(reqB.action).toBe('fetch')
    if (reqB.action !== 'fetch') return
    expect(reqB.request.appointmentId).toBe('777003')
    expect(host.shadowRoot?.querySelector('[data-quiver-launch-slot]')).toBeNull()
    expect(host.shadowRoot?.querySelector('[data-quiver-patient-name]')).toBeNull()
    expect(
      coordinator.acceptResponse({
        requestId: reqA.request.requestId,
        view: linkedView(VIEWER_A, PATIENT_A),
      }),
    ).toBe(false)

    // Settle B, then navigate from Appointment B -> same patient chart (appointmentId: null)
    coordinator.acceptResponse({
      requestId: reqB.request.requestId,
      view: linkedView(VIEWER_A, PATIENT_A),
    })
    expect(host.shadowRoot?.querySelector('[data-quiver-launch-slot]')).not.toBeNull()

    const reqChart = coordinator.beginLookup(
      {
        sunoSession: 'signed_in',
        clinicId: 'c-1',
        patientId: '9000001',
        appointmentId: null,
        sunoStaffEmail: null,
      },
      false,
    )
    expect(reqChart.action).toBe('fetch')
    if (reqChart.action !== 'fetch') return
    expect(reqChart.request.appointmentId).toBeNull()
    expect(host.shadowRoot?.querySelector('[data-quiver-launch-slot]')).toBeNull()
    expect(
      coordinator.acceptResponse({
        requestId: reqB.request.requestId,
        view: linkedView(VIEWER_A, PATIENT_A),
      }),
    ).toBe(false)
  })
})

describe('immediate state clearing across all 8 lifecycle transitions (QVR-243-AC3d)', () => {
  function mountRenderedPatientA() {
    const host = mountSidecarPanel(document, pageFor('signed_in', '/patients/:patientId'))
    const coordinator = new LookupCoordinator({
      onViewChange: (view) => applyArrowView(document, view),
    })
    const req = coordinator.beginLookup(
      {
        sunoSession: 'signed_in',
        clinicId: 'c-1',
        patientId: '100',
        appointmentId: null,
        sunoStaffEmail: null,
      },
      true,
    )
    if (req.action !== 'fetch') throw new Error('expected fetch')
    coordinator.acceptResponse({
      requestId: req.request.requestId,
      view: linkedView(VIEWER_A, PATIENT_A),
    })
    expect(host.shadowRoot?.querySelector('[data-quiver-patient-name]')?.textContent).toBe(
      'Ada PatientA',
    )
    return { host, coordinator }
  }

  it('clears Patient A immediately on nav to /scheduling, patient switch, and Suno sign-out (zero worker msg)', () => {
    // 1. Nav to /scheduling (patientId empty)
    const s1 = mountRenderedPatientA()
    mountSidecarPanel(document, pageFor('signed_in', '/scheduling'))
    const navAction = s1.coordinator.beginLookup(
      {
        sunoSession: 'signed_in',
        clinicId: 'c-1',
        patientId: '',
        appointmentId: null,
        sunoStaffEmail: null,
      },
      false,
    )
    expect(navAction.action).toBe('fetch')
    expect(s1.host.shadowRoot?.textContent).not.toContain('Ada PatientA')

    // 2. Patient A -> B switch clears A immediately while loading
    const s2 = mountRenderedPatientA()
    const switchAction = s2.coordinator.beginLookup(
      {
        sunoSession: 'signed_in',
        clinicId: 'c-1',
        patientId: '200',
        appointmentId: null,
        sunoStaffEmail: null,
      },
      false,
    )
    expect(switchAction.action).toBe('fetch')
    expect(s2.host.shadowRoot?.querySelector('[data-quiver-patient-name]')).toBeNull()
    expect(s2.host.shadowRoot?.textContent).not.toContain('Ada PatientA')

    // 3. Suno sign-out sends zero worker messages & clears immediately
    const s3 = mountRenderedPatientA()
    mountSidecarPanel(document, pageFor('signed_out', '/login'))
    const signOutAction = s3.coordinator.beginLookup(
      {
        sunoSession: 'signed_out',
        clinicId: '',
        patientId: '',
        appointmentId: null,
        sunoStaffEmail: null,
      },
      true,
    )
    expect(signOutAction.action).toBe('clear_signed_out')
    expect(s3.host.shadowRoot?.textContent).not.toContain('Ada PatientA')
    expect(s3.host.shadowRoot?.textContent).not.toContain('Alice Clinician')
  })

  it('clears Patient A immediately on Quiver sign-out, viewer change, mismatch, impersonation, and pagehide', () => {
    // 4. Quiver sign-out (401)
    const s4 = mountRenderedPatientA()
    const r4 = s4.coordinator.beginLookup(
      {
        sunoSession: 'signed_in',
        clinicId: 'c-1',
        patientId: '100',
        appointmentId: null,
        sunoStaffEmail: null,
      },
      true,
    )
    if (r4.action !== 'fetch') throw new Error('expected fetch')
    s4.coordinator.acceptResponse({ requestId: r4.request.requestId, view: { kind: 'signed_out' } })
    expect(s4.host.shadowRoot?.textContent).not.toContain('Ada PatientA')
    expect(s4.host.shadowRoot?.textContent).not.toContain('Alice Clinician')

    // 5. Quiver viewer change (user-a -> user-b)
    const s5 = mountRenderedPatientA()
    const r5 = s5.coordinator.beginLookup(
      {
        sunoSession: 'signed_in',
        clinicId: 'c-1',
        patientId: '100',
        appointmentId: null,
        sunoStaffEmail: null,
      },
      true,
    )
    if (r5.action !== 'fetch') throw new Error('expected fetch')
    s5.coordinator.acceptResponse({
      requestId: r5.request.requestId,
      view: { kind: 'no_access', viewer: VIEWER_B, staffMatch: 'not_observed' },
    })
    expect(s5.host.shadowRoot?.querySelector('[data-quiver-viewer-name]')?.textContent).toBe(
      'Bob Clinician',
    )
    expect(s5.host.shadowRoot?.textContent).not.toContain('Ada PatientA')
    expect(s5.host.shadowRoot?.textContent).not.toContain('Alice Clinician')

    // 6. Entering identity_mismatch
    const s6 = mountRenderedPatientA()
    const r6 = s6.coordinator.beginLookup(
      {
        sunoSession: 'signed_in',
        clinicId: 'c-1',
        patientId: '100',
        appointmentId: null,
        sunoStaffEmail: 'other@clinic.test',
      },
      false,
    )
    if (r6.action !== 'fetch') throw new Error('expected fetch')
    s6.coordinator.acceptResponse({
      requestId: r6.request.requestId,
      view: { kind: 'identity_mismatch', viewer: VIEWER_A },
    })
    expect(s6.host.shadowRoot?.textContent).not.toContain('Ada PatientA')

    // 7. Entering impersonating
    const s7 = mountRenderedPatientA()
    const r7 = s7.coordinator.beginLookup(
      {
        sunoSession: 'signed_in',
        clinicId: 'c-1',
        patientId: '100',
        appointmentId: null,
        sunoStaffEmail: null,
      },
      true,
    )
    if (r7.action !== 'fetch') throw new Error('expected fetch')
    s7.coordinator.acceptResponse({
      requestId: r7.request.requestId,
      view: { kind: 'impersonating' },
    })
    expect(s7.host.shadowRoot?.textContent).not.toContain('Ada PatientA')
    expect(s7.host.shadowRoot?.textContent).not.toContain('Alice Clinician')

    // 8. pagehide clears coordinator and panel DOM/memory
    const s8 = mountRenderedPatientA()
    s8.coordinator.clearAll()
    clearSidecarPanel(document)
    const root8 = document.getElementById(SIDECAR_HOST_ID)?.shadowRoot
    expect(root8?.textContent).not.toContain('Ada PatientA')
    expect(root8?.textContent).not.toContain('Alice Clinician')
  })
})

describe('15-second loading timeout (QVR-243-AC3e, FLO243P-4)', () => {
  it('stays loading at 14,999 ms, transitions to error at 15,000 ms, drops late reply at 20,000 ms, and cancels when settled early', () => {
    expect(LOOKUP_TIMEOUT_MS).toBe(15_000)
    const host = mountSidecarPanel(document, pageFor('signed_in', '/patients/:patientId'))
    const coordinator = new LookupCoordinator({
      onViewChange: (view) => applyArrowView(document, view),
    })

    const req = coordinator.beginLookup(
      {
        sunoSession: 'signed_in',
        clinicId: 'c-1',
        patientId: '100',
        appointmentId: null,
        sunoStaffEmail: null,
      },
      true,
    )
    if (req.action !== 'fetch') throw new Error('expected fetch')

    vi.advanceTimersByTime(14_999)
    expect(host.shadowRoot?.querySelector('[data-quiver-message]')?.textContent).toBe(
      'Checking Quiver…',
    )
    expect(
      (host.shadowRoot?.querySelector('[data-quiver-refresh]') as HTMLButtonElement).disabled,
    ).toBe(true)

    vi.advanceTimersByTime(1)
    expect(host.shadowRoot?.querySelector('[data-quiver-message]')?.textContent).toBe(
      "Can't reach Quiver right now. Try Refresh.",
    )
    expect(
      (host.shadowRoot?.querySelector('[data-quiver-refresh]') as HTMLButtonElement).disabled,
    ).toBe(false)

    // Late response at 20,000 ms is dropped
    vi.advanceTimersByTime(5_000)
    expect(
      coordinator.acceptResponse({
        requestId: req.request.requestId,
        view: linkedView(VIEWER_A, PATIENT_A),
      }),
    ).toBe(false)
    expect(host.shadowRoot?.textContent).not.toContain('Ada PatientA')

    // Settling before 15,000 ms cancels timeout cleanly
    const req2 = coordinator.beginLookup(
      {
        sunoSession: 'signed_in',
        clinicId: 'c-1',
        patientId: '100',
        appointmentId: null,
        sunoStaffEmail: null,
      },
      true,
    )
    if (req2.action !== 'fetch') throw new Error('expected fetch')
    vi.advanceTimersByTime(5_000)
    expect(
      coordinator.acceptResponse({
        requestId: req2.request.requestId,
        view: linkedView(VIEWER_A, PATIENT_A),
      }),
    ).toBe(true)
    vi.advanceTimersByTime(20_000)
    expect(host.shadowRoot?.querySelector('[data-quiver-patient-name]')?.textContent).toBe(
      'Ada PatientA',
    )

    // Transport failure and runtime unavailable paths
    const req3 = coordinator.beginLookup(
      {
        sunoSession: 'signed_in',
        clinicId: 'c-1',
        patientId: '100',
        appointmentId: null,
        sunoStaffEmail: null,
      },
      true,
    )
    if (req3.action !== 'fetch') throw new Error('expected fetch')
    expect(coordinator.handleTransportFailure(req3.request.requestId)).toBe(true)
    expect(host.shadowRoot?.querySelector('[data-quiver-message]')?.textContent).toBe(
      "Can't reach Quiver right now. Try Refresh.",
    )

    coordinator.handleRuntimeUnavailable()
    expect(host.shadowRoot?.querySelector('[data-quiver-refresh]')).toBeNull()

    // No-op when context unchanged & force is false; retained header works across missing_clinic/not_linked/no_access
    const req4 = coordinator.beginLookup(
      {
        sunoSession: 'signed_in',
        clinicId: '',
        patientId: '',
        appointmentId: null,
        sunoStaffEmail: null,
      },
      false,
    )
    expect(req4.action).toBe('fetch')
    if (req4.action !== 'fetch') return
    expect(
      coordinator.beginLookup(
        {
          sunoSession: 'signed_in',
          clinicId: '',
          patientId: '',
          appointmentId: null,
          sunoStaffEmail: null,
        },
        false,
      ),
    ).toEqual({ action: 'noop' })
    expect(coordinator.handleTransportFailure(req4.request.requestId + 99)).toBe(false)

    coordinator.acceptResponse({
      requestId: req4.request.requestId,
      view: { kind: 'missing_clinic', viewer: VIEWER_A, staffMatch: 'not_observed' },
    })
    const req5 = coordinator.beginLookup(
      {
        sunoSession: 'signed_in',
        clinicId: '',
        patientId: '100',
        appointmentId: null,
        sunoStaffEmail: null,
      },
      false,
    )
    expect(req5.action).toBe('fetch')
    if (req5.action !== 'fetch') return
    coordinator.acceptResponse({
      requestId: req5.request.requestId,
      view: { kind: 'not_linked', viewer: VIEWER_A, staffMatch: 'not_observed' },
    })
    // Signed-out rejects any late response
    coordinator.beginLookup(
      {
        sunoSession: 'signed_out',
        clinicId: '',
        patientId: '',
        appointmentId: null,
        sunoStaffEmail: null,
      },
      false,
    )
    expect(
      coordinator.acceptResponse({
        requestId: req5.request.requestId,
        view: linkedView(VIEWER_A, PATIENT_A),
      }),
    ).toBe(false)
  })
})
