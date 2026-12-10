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
  slug: 'usr1',
  displayName: 'Jane Doe',
  email: 'jane.doe@clinic.test',
  isImpersonating: false,
}

const MATCH: ArrowMatch = {
  orgSlug: 'orgarrow',
  orgName: 'Arrow Audiology',
  locationSlug: 'locmain',
  locationName: 'Main St Clinic',
}

const PATIENT_A: ArrowPatient = {
  slug: 'pat1',
  displayName: 'Ada Testpatient',
  dateOfBirth: '1952-03-04',
  orgSlug: 'orgarrow',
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
          matches: [MATCH, { ...MATCH, orgSlug: 'org2', orgName: 'Second Org' }],
          patient: { kind: 'found', patients: [PATIENT_A, { ...PATIENT_A, slug: 'pat2' }] },
        },
        arrowMatched: {
          kind: 'linked',
          viewer: VIEWER,
          staffMatch: 'match',
          matches: [MATCH],
          patient: { kind: 'found', patients: [PATIENT_A, { ...PATIENT_A, slug: 'pat2' }] },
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

describe('J2 in-context launch slot & last-sync integration (QVR-245 AC 1, 3, 4, 5, 7, 14)', () => {
  const CHART_PAGE: PanelState = {
    ...SIGNED_IN_PAGE,
    route: '/patients/:patientId',
    params: { patientId: '9000001' },
  }
  const SCHEDULING_PAGE: PanelState = {
    ...SIGNED_IN_PAGE,
    route: '/scheduling',
    params: {},
  }
  const SYNCED_MATCH: ArrowMatch = {
    ...MATCH,
    lastSyncStatus: 'succeeded',
    lastSyncAt: new Date(Date.now() - 10 * 60_000).toISOString(),
  }

  it('renders matched visit Open in Arrow Care, patient chart todaysVisits, unmatched appointment + last-sync, gate-off, patient_not_in_quiver last-sync, and scheduling no-launch', () => {
    const host = mountSidecarPanel(document, SIGNED_IN_PAGE)
    const root = host.shadowRoot!

    // 1. Matched appointment -> single Open in Arrow Care + Opens as + Not you? (when not_observed)
    applyArrowView(document, {
      kind: 'linked',
      viewer: VIEWER,
      staffMatch: 'not_observed',
      matches: [SYNCED_MATCH],
      patient: {
        kind: 'found',
        patients: [PATIENT_A],
        launch: {
          workspaceAvailable: true,
          visit: {
            slug: 'vis1',
            scheduledAt: '2026-12-09T15:00:00.000Z',
            timeZone: 'America/Chicago',
            appointmentTypeName: 'Hearing Eval',
            status: 'scheduled',
          },
          todaysVisits: [],
        },
      },
    })
    expect(root.querySelector('[data-quiver-launch-primary]')?.textContent).toBe(
      'Open in Arrow Care',
    )
    expect(root.querySelector('[data-quiver-opens-as]')?.textContent).toBe('Opens as Jane Doe')
    expect(root.querySelector('[data-quiver-not-you]')?.textContent).toBe(
      'Not you? Sign out of Quiver.',
    )

    // 2. Unmatched appointment -> guidance + last-sync + todaysVisits + Open Patient Chart
    applyArrowView(document, {
      kind: 'linked',
      viewer: VIEWER,
      staffMatch: 'match',
      matches: [SYNCED_MATCH],
      patient: {
        kind: 'found',
        patients: [PATIENT_A],
        launch: {
          workspaceAvailable: true,
          visit: null,
          todaysVisits: [
            {
              slug: 'vis2',
              scheduledAt: '2026-12-09T16:00:00.000Z',
              timeZone: 'America/Chicago',
              appointmentTypeName: 'Follow-up',
              status: 'scheduled',
            },
          ],
        },
      },
    })
    expect(root.querySelector('[data-quiver-launch-message]')?.textContent).toBe(
      "This appointment isn't in Quiver yet. Pick today's visit below or open the chart.",
    )
    expect(root.querySelector('[data-quiver-last-sync]')?.textContent).toMatch(/Last synced/)
    expect(root.querySelectorAll('[data-quiver-visit-link]')).toHaveLength(1)
    expect(root.querySelector('[data-quiver-launch-chart]')?.textContent).toBe('Open Patient Chart')

    // 3. Patient chart route -> no unmatched-appointment copy, shows No visits today + Open Patient Chart
    mountSidecarPanel(document, CHART_PAGE)
    applyArrowView(document, {
      kind: 'linked',
      viewer: VIEWER,
      staffMatch: 'match',
      matches: [SYNCED_MATCH],
      patient: {
        kind: 'found',
        patients: [PATIENT_A],
        launch: { workspaceAvailable: true, visit: null, todaysVisits: [] },
      },
    })
    expect(root.querySelector('[data-quiver-launch-message]')).toBeNull()
    expect(root.querySelector('[data-quiver-no-visits]')?.textContent).toBe(
      'No visits today in Quiver.',
    )
    expect(root.querySelector('[data-quiver-launch-chart]')?.textContent).toBe('Open Patient Chart')

    // 4. Gate off -> workspace off message + Open Patient Chart only
    applyArrowView(document, {
      kind: 'linked',
      viewer: VIEWER,
      staffMatch: 'match',
      matches: [SYNCED_MATCH],
      patient: {
        kind: 'found',
        patients: [PATIENT_A],
        launch: { workspaceAvailable: false, visit: null, todaysVisits: [] },
      },
    })
    expect(root.querySelector('[data-quiver-launch-message]')?.textContent).toBe(
      "The visit workspace isn't turned on yet. You can open the patient chart.",
    )
    expect(root.querySelector('[data-quiver-launch-primary]')).toBeNull()
    expect(root.querySelector('[data-quiver-launch-chart]')?.textContent).toBe('Open Patient Chart')

    // 5. patient_not_in_quiver -> shipped copy + last-sync line + Refresh only (zero launch links)
    applyArrowView(document, {
      kind: 'linked',
      viewer: VIEWER,
      staffMatch: 'match',
      matches: [{ ...MATCH, lastSyncStatus: 'failed', lastSyncAt: null }],
      patient: { kind: 'not_found' },
    })
    expect(root.querySelector('[data-quiver-message]')?.textContent).toBe(
      "This patient isn't in Quiver yet. New bookings usually appear after the next sync.",
    )
    expect(root.querySelector('[data-quiver-last-sync]')?.textContent).toBe(
      'The last sync had a problem. New bookings may be delayed.',
    )
    expect(root.querySelector('[data-quiver-refresh]')).not.toBeNull()
    expect(root.querySelector('[data-quiver-launch-slot]')).toBeNull()
    expect(root.querySelectorAll('a')).toHaveLength(0)

    // 6. Scheduling page -> patient_absent, zero launch controls
    mountSidecarPanel(document, SCHEDULING_PAGE)
    applyArrowView(document, {
      kind: 'linked',
      viewer: VIEWER,
      staffMatch: 'match',
      matches: [SYNCED_MATCH],
      patient: { kind: 'absent' },
    })
    expect(root.querySelector('[data-quiver-launch-slot]')).toBeNull()
    expect(root.querySelectorAll('a')).toHaveLength(0)
  })

  it('blocks plain untrusted synthetic clicks via real event.isTrusted on the rendered panel (BH245C-3a)', () => {
    const host = mountSidecarPanel(document, SIGNED_IN_PAGE)
    const root = host.shadowRoot!
    applyArrowView(document, {
      kind: 'linked',
      viewer: VIEWER,
      staffMatch: 'not_observed',
      matches: [SYNCED_MATCH],
      patient: {
        kind: 'found',
        patients: [PATIENT_A],
        launch: {
          workspaceAvailable: true,
          visit: {
            slug: 'vis1',
            scheduledAt: '2026-12-09T15:00:00.000Z',
            timeZone: 'America/Chicago',
            appointmentTypeName: 'Hearing Eval',
            status: 'scheduled',
          },
          todaysVisits: [],
        },
      },
    })
    const primary = root.querySelector('[data-quiver-launch-primary]') as HTMLAnchorElement
    expect(primary).not.toBeNull()

    const syntheticClick = new MouseEvent('click', { bubbles: true, cancelable: true })
    expect(syntheticClick.isTrusted).toBe(false)
    primary.dispatchEvent(syntheticClick)
    expect(syntheticClick.defaultPrevented).toBe(true)
  })
})
