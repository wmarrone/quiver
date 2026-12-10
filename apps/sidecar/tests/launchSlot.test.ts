import { beforeEach, describe, expect, it } from 'vitest'
import type { ArrowLaunchLookup, ArrowPatient } from '../src/arrowContract.js'
import {
  LAUNCH_CLICK_DEDUP_MS,
  patientNotFoundActionRenderer,
  renderLaunchSlot,
  resetLaunchClickGuard,
} from '../src/launchSlot.js'
import { PROD_WEB_ORIGIN } from '../src/targets.js'

const PATIENT: ArrowPatient = {
  slug: 'pat000000000000000000001',
  displayName: 'Ada Testpatient',
  dateOfBirth: '1952-03-04',
  orgSlug: 'org000000000000000000002',
  orgName: 'Arrow Audiology',
  locationName: 'Main St Clinic',
}

describe('launchSlot rendering, BH245P-5 cue, AC 11 click guard, and AC 14 J3 seam', () => {
  beforeEach(() => {
    resetLaunchClickGuard()
  })

  it('keeps J3 patientNotFoundActionRenderer seam explicitly null in J2 (AC 14)', () => {
    expect(patientNotFoundActionRenderer).toBeNull()
  })

  it('renders single Open in Arrow Care link with target=_blank rel=noopener noreferrer and Opens as cue on matched visit, including null scheduledAt (AC 1, AC 3)', () => {
    const launch: ArrowLaunchLookup = {
      workspaceAvailable: true,
      visit: {
        slug: 'vis000000000000000000003',
        scheduledAt: null,
        timeZone: 'America/Chicago',
        appointmentTypeName: 'Walk-in Check',
        status: null,
      },
      todaysVisits: [],
    }

    const slot = renderLaunchSlot(document, {
      patient: PATIENT,
      launch,
      isAppointmentRoute: true,
      viewerName: 'Jane Doe',
      lastSyncLine: 'Last synced 5 minutes ago.',
      webOrigin: PROD_WEB_ORIGIN,
    })

    const primary = slot.querySelector('[data-quiver-launch-primary]') as HTMLAnchorElement
    expect(primary).not.toBeNull()
    expect(primary.tagName).toBe('A')
    expect(primary.textContent).toBe('Open in Arrow Care')
    expect(primary.target).toBe('_blank')
    expect(primary.rel).toBe('noopener noreferrer')
    expect(primary.href).toBe(
      `${PROD_WEB_ORIGIN}/clinical-review/${PATIENT.slug}/visits/vis000000000000000000003?practice=${PATIENT.orgSlug}`,
    )
    expect(slot.querySelector('[data-quiver-opens-as]')?.textContent).toBe('Opens as Jane Doe')
    expect(slot.querySelector('[data-quiver-launch-chart]')).toBeNull()
    expect(slot.querySelector('[data-quiver-todays-visits]')).toBeNull()
  })

  it('renders today visits formatted in each visit resolved zone plus Open Patient Chart on patient chart route (AC 4)', () => {
    const launch: ArrowLaunchLookup = {
      workspaceAvailable: true,
      visit: null,
      todaysVisits: [
        {
          slug: 'vis000000000000000000004',
          scheduledAt: '2026-12-09T15:30:00.000Z',
          timeZone: 'America/Chicago',
          appointmentTypeName: 'Hearing Eval',
          status: 'scheduled',
        },
        {
          slug: 'vis000000000000000000005',
          scheduledAt: '2026-12-09T19:00:00.000Z',
          timeZone: 'America/New_York',
          appointmentTypeName: null,
          status: null,
        },
      ],
    }

    const slot = renderLaunchSlot(document, {
      patient: PATIENT,
      launch,
      isAppointmentRoute: false,
      viewerName: 'Jane Doe',
      lastSyncLine: 'Last synced 5 minutes ago.',
      webOrigin: PROD_WEB_ORIGIN,
    })

    const visitLinks = [...slot.querySelectorAll('[data-quiver-visit-link]')] as HTMLAnchorElement[]
    expect(visitLinks).toHaveLength(2)
    expect(visitLinks[0]?.textContent).toBe('9:30 AM · Hearing Eval')
    expect(visitLinks[0]?.target).toBe('_blank')
    expect(visitLinks[0]?.rel).toBe('noopener noreferrer')
    expect(visitLinks[0]?.href).toBe(
      `${PROD_WEB_ORIGIN}/clinical-review/${PATIENT.slug}/visits/vis000000000000000000004?practice=${PATIENT.orgSlug}`,
    )
    expect(visitLinks[1]?.textContent).toBe('2:00 PM')

    const chartLink = slot.querySelector('[data-quiver-launch-chart]') as HTMLAnchorElement
    expect(chartLink).not.toBeNull()
    expect(chartLink.textContent).toBe('Open Patient Chart')
    expect(chartLink.href).toBe(
      `${PROD_WEB_ORIGIN}/clinical-review/${PATIENT.slug}?practice=${PATIENT.orgSlug}`,
    )
    expect(slot.querySelector('[data-quiver-opens-as]')?.textContent).toBe('Opens as Jane Doe')
  })

  it('renders No visits today in Quiver + Open Patient Chart when chart route has empty todaysVisits (AC 4)', () => {
    const slot = renderLaunchSlot(document, {
      patient: PATIENT,
      launch: { workspaceAvailable: true, visit: null, todaysVisits: [] },
      isAppointmentRoute: false,
      viewerName: 'Jane Doe',
      lastSyncLine: 'Last synced 5 minutes ago.',
      webOrigin: PROD_WEB_ORIGIN,
    })

    expect(slot.querySelector('[data-quiver-no-visits]')?.textContent).toBe(
      'No visits today in Quiver.',
    )
    expect(slot.querySelector('[data-quiver-launch-chart]')?.textContent).toBe('Open Patient Chart')
  })

  it('renders unmatched appointment guidance, last-sync line, todaysVisits, and chart link on appointment route with visit: null (AC 5)', () => {
    const slot = renderLaunchSlot(document, {
      patient: PATIENT,
      launch: {
        workspaceAvailable: true,
        visit: null,
        todaysVisits: [
          {
            slug: 'vis000000000000000000006',
            scheduledAt: '2026-12-09T16:00:00.000Z',
            timeZone: 'America/Chicago',
            appointmentTypeName: 'Fitting',
            status: 'scheduled',
          },
        ],
      },
      isAppointmentRoute: true,
      viewerName: 'Jane Doe',
      lastSyncLine: 'Last synced 12 minutes ago.',
      webOrigin: PROD_WEB_ORIGIN,
    })

    expect(slot.querySelector('[data-quiver-launch-message]')?.textContent).toBe(
      "This appointment isn't in Quiver yet. Pick today's visit below or open the chart.",
    )
    expect(slot.querySelector('[data-quiver-last-sync]')?.textContent).toBe(
      'Last synced 12 minutes ago.',
    )
    expect(slot.querySelectorAll('[data-quiver-visit-link]')).toHaveLength(1)
    expect(slot.querySelector('[data-quiver-launch-chart]')?.textContent).toBe('Open Patient Chart')
  })

  it('renders gate-off message and chart link only when workspaceAvailable is false (AC 3, AC 9)', () => {
    const slot = renderLaunchSlot(document, {
      patient: PATIENT,
      launch: { workspaceAvailable: false, visit: null, todaysVisits: [] },
      isAppointmentRoute: true,
      viewerName: 'Jane Doe',
      lastSyncLine: 'Last synced 5 minutes ago.',
      webOrigin: PROD_WEB_ORIGIN,
    })

    expect(slot.querySelector('[data-quiver-launch-message]')?.textContent).toBe(
      "The visit workspace isn't turned on yet. You can open the patient chart.",
    )
    expect(slot.querySelector('[data-quiver-launch-primary]')).toBeNull()
    expect(slot.querySelector('[data-quiver-visit-link]')).toBeNull()
    expect(slot.querySelector('[data-quiver-launch-chart]')?.textContent).toBe('Open Patient Chart')
    expect(slot.querySelector('[data-quiver-opens-as]')?.textContent).toBe('Opens as Jane Doe')
  })

  it('enforces isTrusted + 1.5 s click dedup guard with zero blocked-tab copy (AC 11)', () => {
    expect(LAUNCH_CLICK_DEDUP_MS).toBe(1_500)
    let now = 10_000
    let trusted = false

    const slot = renderLaunchSlot(
      document,
      {
        patient: PATIENT,
        launch: {
          workspaceAvailable: true,
          visit: {
            slug: 'vis000000000000000000007',
            scheduledAt: '2026-12-09T15:00:00.000Z',
            timeZone: 'America/Chicago',
            appointmentTypeName: 'Hearing Eval',
            status: 'scheduled',
          },
          todaysVisits: [],
        },
        isAppointmentRoute: true,
        viewerName: 'Jane Doe',
        lastSyncLine: 'Last synced 5 minutes ago.',
        webOrigin: PROD_WEB_ORIGIN,
      },
      { now: () => now, isTrustedEvent: () => trusted },
    )

    const link = slot.querySelector('[data-quiver-launch-primary]') as HTMLAnchorElement

    // 1. Untrusted synthetic click -> prevented
    const evUntrusted = new MouseEvent('click', { bubbles: true, cancelable: true })
    link.dispatchEvent(evUntrusted)
    expect(evUntrusted.defaultPrevented).toBe(true)

    // 2. First trusted click -> allowed (not prevented)
    trusted = true
    const ev1 = new MouseEvent('click', { bubbles: true, cancelable: true })
    link.dispatchEvent(ev1)
    expect(ev1.defaultPrevented).toBe(false)

    // 3. Second trusted click within 1,499 ms -> prevented
    now += 1_499
    const ev2 = new MouseEvent('click', { bubbles: true, cancelable: true })
    link.dispatchEvent(ev2)
    expect(ev2.defaultPrevented).toBe(true)

    // 4. Trusted click at +1,500 ms -> allowed again
    now += 1
    const ev3 = new MouseEvent('click', { bubbles: true, cancelable: true })
    link.dispatchEvent(ev3)
    expect(ev3.defaultPrevented).toBe(false)

    // Zero blocked-tab / pop-up copy anywhere
    expect(slot.textContent?.toLowerCase()).not.toContain('popup')
    expect(slot.textContent?.toLowerCase()).not.toContain('pop-up')
    expect(slot.textContent?.toLowerCase()).not.toContain('blocked')
  })

  it('shares click dedup state across panel re-renders within 1.5 s (Bob code R1 SF-3)', () => {
    let now = 20_000
    const model = {
      patient: PATIENT,
      launch: {
        workspaceAvailable: true,
        visit: {
          slug: 'vis000000000000000000008',
          scheduledAt: '2026-12-09T15:00:00.000Z',
          timeZone: 'America/Chicago',
          appointmentTypeName: 'Hearing Eval',
          status: 'scheduled',
        },
        todaysVisits: [],
      },
      isAppointmentRoute: true,
      viewerName: 'Jane Doe',
      lastSyncLine: 'Last synced 5 minutes ago.',
      webOrigin: PROD_WEB_ORIGIN,
    }
    const guard = { now: () => now, isTrustedEvent: () => true }

    const firstRender = renderLaunchSlot(document, model, guard)
    const firstLink = firstRender.querySelector('[data-quiver-launch-primary]') as HTMLAnchorElement
    const click1 = new MouseEvent('click', { bubbles: true, cancelable: true })
    firstLink.dispatchEvent(click1)
    expect(click1.defaultPrevented).toBe(false)

    // Re-render the launch slot and click again inside 1.5 s -> prevented by shared module state
    now += 800
    const secondRender = renderLaunchSlot(document, model, guard)
    const secondLink = secondRender.querySelector(
      '[data-quiver-launch-primary]',
    ) as HTMLAnchorElement
    const click2 = new MouseEvent('click', { bubbles: true, cancelable: true })
    secondLink.dispatchEvent(click2)
    expect(click2.defaultPrevented).toBe(true)

    // Once 1.5 s has elapsed from click 1, a click on the re-rendered link succeeds
    now += 700
    const click3 = new MouseEvent('click', { bubbles: true, cancelable: true })
    secondLink.dispatchEvent(click3)
    expect(click3.defaultPrevented).toBe(false)
  })

  it('prevents navigation when a page script rewrites anchor.href away from the expected clinical-review origin/path (BH245C-1)', () => {
    const now = 30_000
    const slot = renderLaunchSlot(
      document,
      {
        patient: PATIENT,
        launch: {
          workspaceAvailable: true,
          visit: {
            slug: 'vis000000000000000000009',
            scheduledAt: '2026-12-09T15:00:00.000Z',
            timeZone: 'America/Chicago',
            appointmentTypeName: 'Hearing Eval',
            status: 'scheduled',
          },
          todaysVisits: [],
        },
        isAppointmentRoute: true,
        viewerName: 'Jane Doe',
        lastSyncLine: 'Last synced 5 minutes ago.',
        webOrigin: PROD_WEB_ORIGIN,
      },
      { now: () => now, isTrustedEvent: () => true },
    )

    const link = slot.querySelector('[data-quiver-launch-primary]') as HTMLAnchorElement
    const originalHref = link.href

    for (const tampered of [
      'https://evil.example/sign-in',
      `${PROD_WEB_ORIGIN}/admin`,
      `${PROD_WEB_ORIGIN}/clinical-review/../admin`,
      'javascript:alert(1)',
    ]) {
      link.setAttribute('href', tampered)
      const ev = new MouseEvent('click', { bubbles: true, cancelable: true })
      link.dispatchEvent(ev)
      expect(ev.defaultPrevented, `expected tampered href blocked: ${tampered}`).toBe(true)
    }

    // Restoring the valid clinical-review href allows the trusted click immediately (tampered clicks did not trip dedup)
    link.setAttribute('href', originalHref)
    const validEv = new MouseEvent('click', { bubbles: true, cancelable: true })
    link.dispatchEvent(validEv)
    expect(validEv.defaultPrevented).toBe(false)
  })
})
