import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArrowMatch, ArrowPatient, ArrowView, ArrowViewer } from '../src/arrowContract.js'
import { ARROW_SIGN_IN_URL } from '../src/arrowContract.js'
import {
  applyArrowView,
  clearSidecarPanel,
  mountSidecarPanel,
  resetSidecarDock,
  setRefreshListener,
} from '../src/panel.js'
import { formatDobUsShort, resolveShellState } from '../src/panelShell.js'
import type { PanelState } from '../src/types.js'

const VIEWER: ArrowViewer = {
  slug: 'usr-1',
  displayName: 'Jane Doe',
  email: 'jane.doe@clinic.test',
  isImpersonating: false,
}

const MATCH: ArrowMatch = {
  orgSlug: 'org-arrow',
  orgName: 'Arrow Audiology',
  locationSlug: 'loc-main',
  locationName: 'Main St Clinic',
}

const PATIENT_A: ArrowPatient = {
  slug: 'pat-1',
  displayName: 'Ada Testpatient',
  dateOfBirth: '1952-03-04',
  orgSlug: 'org-arrow',
  orgName: 'Arrow Audiology',
  locationName: 'Main St Clinic',
}

const SIGNED_IN_PAGE: PanelState = {
  kind: 'ready',
  originOk: true,
  session: 'signed_in',
  route: '/patients/:patientId/appointments/:appointmentId',
  params: { patientId: '9000001', appointmentId: '777002' },
  identity: {
    kind: 'observed',
    staff: 'Suno Staff',
    staffId: 'suno-staff-1',
    staffEmail: 'suno.staff@clinic.test',
    practice: 'Suno Practice',
    clinicId: 'clinic-55',
  },
}

const SIGNED_OUT_PAGE: PanelState = {
  kind: 'ready',
  originOk: true,
  session: 'signed_out',
  route: '/login',
  params: {},
  identity: { kind: 'not_observed' },
}

beforeEach(() => {
  resetSidecarDock()
  clearSidecarPanel(document)
  setRefreshListener(null)
  document.documentElement.innerHTML = '<head></head><body></body>'
})

describe('formatDobUsShort (FLO243P-6)', () => {
  it('formats valid ISO dates as MM/DD/YYYY date-only and rejects invalid calendar dates', () => {
    expect(formatDobUsShort('1952-03-04')).toBe('03/04/1952')
    expect(formatDobUsShort('1952-03-04T00:00:00.000Z')).toBe('03/04/1952')
    expect(formatDobUsShort('2000-02-29')).toBe('02/29/2000')
    expect(formatDobUsShort('2026-02-31')).toBeNull()
    expect(formatDobUsShort('1999-13-01')).toBeNull()
    expect(formatDobUsShort('')).toBeNull()
    expect(formatDobUsShort(null)).toBeNull()
  })
})

describe('staff panel shell 14-state contract & copy (QVR-243-AC3a)', () => {
  it('enforces Suno signed-out precedence over linked Quiver state (Priority 1)', () => {
    const linkedArrow: ArrowView = {
      kind: 'linked',
      viewer: VIEWER,
      staffMatch: 'not_observed',
      matches: [MATCH],
      patient: { kind: 'found', patients: [PATIENT_A] },
    }
    const host = mountSidecarPanel(document, SIGNED_OUT_PAGE)
    applyArrowView(document, linkedArrow)
    const root = host.shadowRoot!
    expect(root.querySelector('[data-quiver-message]')?.textContent).toBe(
      'Sign in to Suno to see patient context.',
    )
    expect(root.querySelector('[data-quiver-viewer-name]')).toBeNull()
    expect(root.querySelector('[data-quiver-not-you]')).toBeNull()
    expect(root.querySelector('[data-quiver-patient-name]')).toBeNull()
    expect(root.textContent).not.toContain('Ada Testpatient')
  })

  it('renders Priorities 2–7 with exact verbatim copy, hidden viewer on impersonation, and no "Not you?" line', () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const host = mountSidecarPanel(document, SIGNED_IN_PAGE)
    const root = host.shadowRoot!

    const cases: Array<{
      arrow: ArrowView
      expectedKind: string
      expectedCopy: string
      viewerVisible: boolean
    }> = [
      {
        arrow: { kind: 'unavailable' },
        expectedKind: 'unavailable',
        expectedCopy: "Can't reach Quiver right now. Try Refresh.",
        viewerVisible: false,
      },
      {
        arrow: { kind: 'loading' },
        expectedKind: 'loading',
        expectedCopy: 'Checking Quiver…',
        viewerVisible: false,
      },
      {
        arrow: { kind: 'signed_out' },
        expectedKind: 'quiver_signed_out',
        expectedCopy: 'Sign in to Quiver to see patient context.',
        viewerVisible: false,
      },
      {
        arrow: { kind: 'error' },
        expectedKind: 'error',
        expectedCopy: "Can't reach Quiver right now. Try Refresh.",
        viewerVisible: false,
      },
      {
        arrow: { kind: 'impersonating' },
        expectedKind: 'impersonating',
        expectedCopy:
          'Quiver is in an acting-as session, so patient lookup is off. Exit impersonation in Quiver, then sign in as yourself.',
        viewerVisible: false,
      },
      {
        arrow: { kind: 'identity_mismatch', viewer: VIEWER },
        expectedKind: 'identity_mismatch',
        expectedCopy:
          "Quiver is signed in as Jane Doe, which doesn't match the Suno user. Sign out of Quiver and sign in as yourself.",
        viewerVisible: true,
      },
    ]

    for (const c of cases) {
      applyArrowView(document, c.arrow)
      expect(
        root.querySelector('[data-quiver-shell-state]')?.getAttribute('data-quiver-shell-state'),
      ).toBe(c.expectedKind)
      expect(root.querySelector('[data-quiver-message]')?.textContent).toBe(c.expectedCopy)
      expect(Boolean(root.querySelector('[data-quiver-viewer-name]'))).toBe(c.viewerVisible)
      // FLO243P-9: "Not you? Sign out of Quiver." MUST be hidden in Priorities 1-7
      expect(root.querySelector('[data-quiver-not-you]')).toBeNull()
      // Zero HTTP status codes
      expect(root.textContent).not.toMatch(/\b(?:401|403|404|500|502|503)\b/)
    }

    // Verify top-level Sign-in button uses _blank + noopener,noreferrer
    applyArrowView(document, { kind: 'signed_out' })
    const signInBtn = root.querySelector('[data-quiver-sign-in]') as HTMLButtonElement
    expect(signInBtn.textContent).toBe('Sign in to Quiver')
    signInBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(openSpy).toHaveBeenCalledWith(ARROW_SIGN_IN_URL, '_blank', 'noopener,noreferrer')

    // Verify Refresh disabled while loading, wired otherwise
    const onRefresh = vi.fn()
    setRefreshListener(onRefresh)
    applyArrowView(document, { kind: 'loading' })
    expect((root.querySelector('[data-quiver-refresh]') as HTMLButtonElement).disabled).toBe(true)
    applyArrowView(document, { kind: 'error' })
    const refreshBtn = root.querySelector('[data-quiver-refresh]') as HTMLButtonElement
    expect(refreshBtn.disabled).toBe(false)
    refreshBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(onRefresh).toHaveBeenCalledTimes(1)

    openSpy.mockRestore()
  })

  it('renders Priorities 8–14 with exact FLO copy, DOB rules, QVR-245 slot, and FLO243P-9 "Not you?" rule', () => {
    const host = mountSidecarPanel(document, SIGNED_IN_PAGE)
    const root = host.shadowRoot!

    const signedInCases: Array<{
      arrowNotObserved: ArrowView
      arrowMatched: ArrowView
      expectedKind: string
      expectedCopy?: string
    }> = [
      {
        arrowNotObserved: { kind: 'missing_clinic', viewer: VIEWER, staffMatch: 'not_observed' },
        arrowMatched: { kind: 'missing_clinic', viewer: VIEWER, staffMatch: 'match' },
        expectedKind: 'missing_clinic',
        expectedCopy: 'Choose a clinic in Suno to see patient context.',
      },
      {
        arrowNotObserved: { kind: 'not_linked', viewer: VIEWER, staffMatch: 'not_observed' },
        arrowMatched: { kind: 'not_linked', viewer: VIEWER, staffMatch: 'match' },
        expectedKind: 'clinic_not_linked',
        expectedCopy: "This clinic isn't connected to Arrow Care yet.",
      },
      {
        arrowNotObserved: { kind: 'no_access', viewer: VIEWER, staffMatch: 'not_observed' },
        arrowMatched: { kind: 'no_access', viewer: VIEWER, staffMatch: 'match' },
        expectedKind: 'no_access',
        expectedCopy: "You don't have Arrow Care access for this clinic. Ask your manager.",
      },
      {
        arrowNotObserved: {
          kind: 'linked',
          viewer: VIEWER,
          staffMatch: 'not_observed',
          matches: [MATCH],
          patient: { kind: 'forbidden' },
        },
        arrowMatched: {
          kind: 'linked',
          viewer: VIEWER,
          staffMatch: 'match',
          matches: [MATCH],
          patient: { kind: 'forbidden' },
        },
        expectedKind: 'no_access',
        expectedCopy: "You don't have Arrow Care access for this clinic. Ask your manager.",
      },
      {
        arrowNotObserved: {
          kind: 'linked',
          viewer: VIEWER,
          staffMatch: 'not_observed',
          matches: [MATCH],
          patient: { kind: 'absent' },
        },
        arrowMatched: {
          kind: 'linked',
          viewer: VIEWER,
          staffMatch: 'match',
          matches: [MATCH],
          patient: { kind: 'absent' },
        },
        expectedKind: 'patient_absent',
        expectedCopy: 'Open a patient in Suno to see them here.',
      },
      {
        arrowNotObserved: {
          kind: 'linked',
          viewer: VIEWER,
          staffMatch: 'not_observed',
          matches: [MATCH],
          patient: { kind: 'not_found' },
        },
        arrowMatched: {
          kind: 'linked',
          viewer: VIEWER,
          staffMatch: 'match',
          matches: [MATCH],
          patient: { kind: 'not_found' },
        },
        expectedKind: 'patient_not_in_quiver',
        expectedCopy:
          "This patient isn't in Quiver yet. New bookings usually appear after the next sync.",
      },
      {
        arrowNotObserved: {
          kind: 'linked',
          viewer: VIEWER,
          staffMatch: 'not_observed',
          matches: [MATCH, { ...MATCH, orgSlug: 'org-2', orgName: 'Second Org' }],
          patient: { kind: 'found', patients: [PATIENT_A, { ...PATIENT_A, slug: 'pat-2' }] },
        },
        arrowMatched: {
          kind: 'linked',
          viewer: VIEWER,
          staffMatch: 'match',
          matches: [MATCH],
          patient: { kind: 'found', patients: [PATIENT_A, { ...PATIENT_A, slug: 'pat-2' }] },
        },
        expectedKind: 'patient_multiple_matches',
        expectedCopy: 'More than one Quiver record matches. Ask your manager to check.',
      },
    ]

    for (const c of signedInCases) {
      applyArrowView(document, c.arrowNotObserved)
      expect(
        root.querySelector('[data-quiver-shell-state]')?.getAttribute('data-quiver-shell-state'),
      ).toBe(c.expectedKind)
      expect(root.querySelector('[data-quiver-viewer-name]')?.textContent).toBe('Jane Doe')
      expect(root.querySelector('[data-quiver-not-you]')?.textContent).toBe(
        'Not you? Sign out of Quiver.',
      )
      expect(root.querySelector('[data-quiver-message]')?.textContent).toBe(c.expectedCopy)
      expect(root.querySelector('[data-quiver-patient-name]')).toBeNull()

      // When staffMatch === 'match', "Not you?" MUST disappear
      applyArrowView(document, c.arrowMatched)
      expect(root.querySelector('[data-quiver-not-you]')).toBeNull()
    }

    // Priority 14: matched single patient with DOB
    applyArrowView(document, {
      kind: 'linked',
      viewer: VIEWER,
      staffMatch: 'not_observed',
      matches: [MATCH],
      patient: { kind: 'found', patients: [PATIENT_A] },
    })
    expect(root.querySelector('[data-quiver-patient-name]')?.textContent).toBe('Ada Testpatient')
    expect(root.querySelector('[data-quiver-patient-dob]')?.textContent).toBe('DOB 03/04/1952')
    expect(root.querySelector('[data-quiver-not-you]')?.textContent).toBe(
      'Not you? Sign out of Quiver.',
    )
    expect(root.querySelector('[data-quiver-launch-slot]')).not.toBeNull()
    expect(root.textContent).not.toContain('9000001')

    // Priority 14: missing DOB fallback & staffMatch === 'match' hides "Not you?"
    applyArrowView(document, {
      kind: 'linked',
      viewer: VIEWER,
      staffMatch: 'match',
      matches: [MATCH],
      patient: { kind: 'found', patients: [{ ...PATIENT_A, dateOfBirth: null }] },
    })
    expect(root.querySelector('[data-quiver-patient-dob]')?.textContent).toBe(
      'DOB not on file. Confirm the patient in Suno.',
    )
    expect(root.querySelector('[data-quiver-not-you]')).toBeNull()
  })
})

describe('collapsed opt-in diagnostics PHI non-echo (QVR-243-AC3b, BH243R-3)', () => {
  it('stays collapsed by default and reveals only route template + clinic link state when expanded', () => {
    const host = mountSidecarPanel(document, SIGNED_IN_PAGE)
    applyArrowView(document, {
      kind: 'linked',
      viewer: VIEWER,
      staffMatch: 'not_observed',
      matches: [MATCH],
      patient: { kind: 'found', patients: [PATIENT_A] },
    })
    const root = host.shadowRoot!
    const toggle = root.querySelector('[data-quiver-diag-toggle]') as HTMLButtonElement
    const diagPanel = root.querySelector('[data-quiver-diag-panel]') as HTMLElement

    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(diagPanel.hidden).toBe(true)

    toggle.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    const expanded = root.querySelector('[data-quiver-diag-panel]') as HTMLElement
    expect(expanded.hidden).toBe(false)
    expect(root.querySelector('[data-quiver-diag-route]')?.textContent).toBe(
      '/patients/:patientId/appointments/:appointmentId',
    )
    expect(root.querySelector('[data-quiver-diag-clinic-state]')?.textContent).toBe('linked')

    const diagText = expanded.textContent ?? ''
    for (const forbidden of [
      '9000001',
      '777002',
      'Ada Testpatient',
      '03/04/1952',
      '1952-03-04',
      'Jane Doe',
      'jane.doe@clinic.test',
      'suno.staff@clinic.test',
      'clinic-55',
      'Suno Practice',
    ]) {
      expect(diagText).not.toContain(forbidden)
    }

    // Pure resolver check for diagnostic state on impersonation
    expect(resolveShellState(SIGNED_IN_PAGE, { kind: 'impersonating' })).toMatchObject({
      kind: 'impersonating',
      viewerName: null,
      showNotYouPrompt: false,
      diagnosticRoute: '/patients/:patientId/appointments/:appointmentId',
      diagnosticClinicLinkState: 'impersonating',
    })
  })
})
