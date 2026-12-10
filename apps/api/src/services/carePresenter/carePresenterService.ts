import {
  CARE_PRESENTER_CLOSE_GRACE_MS,
  CARE_PRESENTER_DEFAULT_TIME_ZONE,
  CARE_PRESENTER_STALE_AFTER_MS,
  isSameDayContinuation,
  presenterCalendarDateInZone,
  type CarePresenterClientEndReason,
  type CarePresenterEndReason,
  type CarePresenterPatientLabel,
  type CarePresenterReadiness,
  type CarePresenterSession,
  type CarePresenterSessionRecord,
  type CarePresenterShownScreen,
  type CarePresenterVisitRef,
} from '@quiver/types'
import {
  DuplicateOpenSessionError,
  type CarePresenterStore,
  type PresenterScreenRow,
  type PresenterSessionRow,
  type PresenterVisitRow,
} from './carePresenterStore'

/** Used when a visit's location has no time zone. The platform runs on Central time. */
export const DEFAULT_PRESENTER_TIME_ZONE = CARE_PRESENTER_DEFAULT_TIME_ZONE

const HISTORY_LIMIT = 50

/** A session the server ended on its own. The controller writes the `ended` audit row for it. */
export interface FinalizedSession {
  sessionId: number
  /** The org the session belongs to, which is not always the caller's current org. */
  orgId: number
  slug: string
  patientId: number
  visitId: string
  presenterUserId: number
  /** Who was being acted as when the session started. Null when it was not. */
  actingAsUserId: number | null
  endReason: CarePresenterEndReason
  endedAt: Date
}

/** An open session's acting-as identity no longer matches the caller. */
export type ActingAsMismatch = {
  kind: 'acting_as_mismatch'
  /** Set only when this request won `endSessionIfOpen`. */
  finalized: FinalizedSession | null
}

export type StartOutcome =
  | {
      kind: 'ok'
      session: CarePresenterSession
      label: CarePresenterPatientLabel
      sessionId: number
      patientId: number
      visitId: string
    }
  | { kind: 'not_found' }
  | { kind: 'conflict'; existingSessionSlug: string }

export type ResumeOutcome =
  | {
      kind: 'ok'
      session: CarePresenterSession
      label: CarePresenterPatientLabel | null
      sessionId: number
      patientId: number
      visitId: string
    }
  | { kind: 'not_found' }
  | ActingAsMismatch

export type SessionOutcome =
  | {
      kind: 'ok'
      session: CarePresenterSession
      sessionId: number
      patientId: number
      visitId: string
    }
  | { kind: 'not_found' }
  | ActingAsMismatch

/** Suspend is not acting-as gated. A tab-close keepalive must always land. */
export type SuspendOutcome =
  | {
      kind: 'ok'
      session: CarePresenterSession
      sessionId: number
      patientId: number
      visitId: string
    }
  | { kind: 'not_found' }

export type EndOutcome =
  | {
      kind: 'ended'
      session: CarePresenterSession
      sessionId: number
      patientId: number
      visitId: string
      /** Stored at start. The end audit uses this, not the caller's current act-as. */
      actingAsUserId: number | null
    }
  | { kind: 'already_ended'; session: CarePresenterSession }
  | { kind: 'not_found' }

export type RecordScreenOutcome =
  | { kind: 'ok'; screen: CarePresenterShownScreen | null; deduped: boolean }
  | { kind: 'not_found' }
  | { kind: 'not_active' }
  | ActingAsMismatch

export type ChangeVisitOutcome =
  | { kind: 'ok'; session: CarePresenterSession }
  /** The session slug is not this presenter's open or ended session. */
  | { kind: 'not_found' }
  /** The session is intact. The requested visit is not in this organization. */
  | { kind: 'visit_not_found' }
  | { kind: 'not_active' }
  | ActingAsMismatch
  /** A different patient, or a visit on a different day: the session must end (AC-42). */
  | { kind: 'visit_change_required' }

export interface CarePresenterService {
  /** Ends sessions nobody is tending (AC-47, R0: no record is left looking live). */
  sweep(input: { orgId: number; userId: number }): Promise<FinalizedSession[]>
  start(input: {
    orgId: number
    presenterUserId: number
    patientSlug: string
    visitSlug: string
    actingAsUserId?: number | null
  }): Promise<StartOutcome>
  findActive(input: {
    orgId: number
    presenterUserId: number
  }): Promise<CarePresenterSession | null>
  resume(input: {
    orgId: number
    presenterUserId: number
    slug: string
    actingAsUserId?: number | null
  }): Promise<ResumeOutcome>
  heartbeat(input: {
    orgId: number
    presenterUserId: number
    slug: string
    actingAsUserId?: number | null
  }): Promise<SessionOutcome>
  suspend(input: { orgId: number; presenterUserId: number; slug: string }): Promise<SuspendOutcome>
  recordScreen(
    input: {
      orgId: number
      presenterUserId: number
      slug: string
      actingAsUserId?: number | null
    } & (
      | {
          kind: 'shown'
          screenKey: string
          readiness: CarePresenterReadiness
          isTestScreen: boolean
        }
      | { kind: 'hidden' }
    ),
  ): Promise<RecordScreenOutcome>
  changeVisit(input: {
    orgId: number
    presenterUserId: number
    slug: string
    visitSlug: string
    actingAsUserId?: number | null
  }): Promise<ChangeVisitOutcome>
  end(input: {
    orgId: number
    presenterUserId: number
    slug: string
    reason: CarePresenterClientEndReason
  }): Promise<EndOutcome>
  /**
   * Closes a session that was just started but could not be audited, so no open session exists that
   * the audit log never saw. Ends with `unknown`; the caller gets an error, not a session.
   */
  discard(input: { orgId: number; presenterUserId: number; slug: string }): Promise<void>
  listForPatient(input: {
    orgId: number
    patientSlug: string
    visitSlug: string | null
  }): Promise<{ patientId: number; items: CarePresenterSessionRecord[] } | null>
}

export function createCarePresenterService(
  store: CarePresenterStore,
  clock: () => Date = () => new Date(),
): CarePresenterService {
  function visitRef(visit: PresenterVisitRow): CarePresenterVisitRef {
    const iso = visit.scheduledAt?.toISOString() ?? null
    return {
      slug: visit.slug,
      scheduledAt: iso,
      calendarDate:
        iso == null ? null : presenterCalendarDateInZone(iso, visit.timeZone).calendarDate,
      appointmentTypeKey: visit.appointmentTypeKey,
    }
  }

  function statusOf(row: PresenterSessionRow): CarePresenterSession['status'] {
    if (row.endedAt != null) return 'ended'
    return row.suspendedAt != null ? 'suspended' : 'active'
  }

  async function toDtos(
    orgId: number,
    rows: PresenterSessionRow[],
  ): Promise<CarePresenterSession[]> {
    if (rows.length === 0) return []
    const userIds = new Set<number>()
    for (const row of rows) {
      userIds.add(row.presenterUserId)
      if (row.actingAsUserId != null) userIds.add(row.actingAsUserId)
    }
    const [patients, visits, users, openScreens] = await Promise.all([
      store.findPatientsByIds(orgId, [...new Set(rows.map((r) => r.patientId))]),
      store.findVisitsByIds(orgId, [...new Set(rows.map((r) => r.visitId))]),
      store.findUsersByIds([...userIds]),
      store.findOpenScreens(rows.map((r) => r.id)),
    ])
    return rows.map((row) => {
      const patient = patients.find((p) => p.id === row.patientId)
      const visit = visits.find((v) => v.id === row.visitId)
      const user = users.find((u) => u.id === row.presenterUserId)
      const acted =
        row.actingAsUserId == null ? null : users.find((u) => u.id === row.actingAsUserId)
      const open = openScreens.find((s) => s.sessionId === row.id)
      return {
        slug: row.slug,
        status: statusOf(row),
        patientSlug: patient?.slug ?? '',
        visit:
          visit != null
            ? visitRef(visit)
            : { slug: '', scheduledAt: null, calendarDate: null, appointmentTypeKey: null },
        presenter: {
          slug: user?.slug ?? '',
          displayName: `${user?.firstName ?? ''} ${user?.lastName ?? ''}`.trim(),
        },
        actingAs:
          acted == null
            ? null
            : {
                slug: acted.slug,
                displayName: `${acted.firstName} ${acted.lastName}`.trim(),
              },
        startedAt: row.startedAt.toISOString(),
        endedAt: row.endedAt?.toISOString() ?? null,
        endReason: (row.endReason as CarePresenterEndReason | null) ?? null,
        liveScreenKey: row.endedAt == null ? (open?.screenKey ?? null) : null,
      }
    })
  }

  async function toDto(orgId: number, row: PresenterSessionRow): Promise<CarePresenterSession> {
    const [dto] = await toDtos(orgId, [row])
    return dto!
  }

  function screenDto(row: PresenterScreenRow): CarePresenterShownScreen {
    return {
      seq: row.seq,
      screenKey: row.screenKey,
      isTestScreen: row.isTestScreen,
      readiness: row.readiness as CarePresenterReadiness,
      shownAt: row.shownAt.toISOString(),
      hiddenAt: row.hiddenAt?.toISOString() ?? null,
      durationSeconds:
        row.hiddenAt == null
          ? null
          : Math.max(0, Math.round((row.hiddenAt.getTime() - row.shownAt.getTime()) / 1000)),
    }
  }

  async function labelFor(orgId: number, patientId: number): Promise<CarePresenterPatientLabel> {
    const [patient] = await store.findPatientsByIds(orgId, [patientId])
    return {
      givenName: patient?.givenName ?? '',
      familyName: patient?.familyName ?? '',
      dateOfBirth: patient?.dateOfBirth ?? null,
    }
  }

  /**
   * Open rows only. A mismatch ends the session as `acting_as_change` (compare-and-set).
   * Already-ended rows proceed so resume and heartbeat keep returning them.
   * `suspend` does not call this: a tab-close keepalive must always land.
   */
  async function actingAsGate(
    row: PresenterSessionRow,
    actingAsUserId: number | null,
  ): Promise<{ kind: 'proceed' } | ActingAsMismatch> {
    if (row.endedAt != null) return { kind: 'proceed' }
    if ((row.actingAsUserId ?? null) === (actingAsUserId ?? null)) return { kind: 'proceed' }
    const endedAt = clock()
    const won = await store.endSessionIfOpen(row.id, endedAt, 'acting_as_change')
    return {
      kind: 'acting_as_mismatch',
      finalized: won
        ? {
            sessionId: row.id,
            orgId: row.orgId,
            slug: row.slug,
            patientId: row.patientId,
            visitId: row.visitId,
            presenterUserId: row.presenterUserId,
            actingAsUserId: row.actingAsUserId,
            endReason: 'acting_as_change',
            endedAt,
          }
        : null,
    }
  }

  /** The caller's own session, bound to org and presenter. Anyone else's looks like not found. */
  async function ownSession(
    orgId: number,
    presenterUserId: number,
    slug: string,
  ): Promise<PresenterSessionRow | null> {
    const row = await store.findSessionBySlug(orgId, slug)
    return row != null && row.presenterUserId === presenterUserId ? row : null
  }

  const service: CarePresenterService = {
    async sweep({ orgId, userId }) {
      const now = clock()
      const finalized: FinalizedSession[] = []
      // This org's open sessions, plus the caller's own in any other org (a crash left it open).
      const open = new Map<number, PresenterSessionRow>()
      for (const row of await store.listOpenSessions(orgId)) open.set(row.id, row)
      for (const row of await store.listOpenSessionsForUser(userId)) open.set(row.id, row)
      for (const row of open.values()) {
        let endedAt: Date | null = null
        let reason: CarePresenterEndReason | null = null
        if (row.suspendedAt != null) {
          // AC-47: the provider window went away and did not come back within the grace.
          const due = new Date(row.suspendedAt.getTime() + CARE_PRESENTER_CLOSE_GRACE_MS)
          if (due <= now) {
            endedAt = due
            reason = 'unplanned_close'
          }
        } else {
          const due = new Date(row.lastSeenAt.getTime() + CARE_PRESENTER_STALE_AFTER_MS)
          if (due <= now) {
            endedAt = due
            reason = 'unknown'
          }
        }
        if (endedAt == null || reason == null) continue
        const won = await store.endSessionIfOpen(row.id, endedAt, reason, {
          lastSeenAt: row.lastSeenAt,
          suspendedAt: row.suspendedAt,
        })
        if (won) {
          finalized.push({
            sessionId: row.id,
            orgId: row.orgId,
            slug: row.slug,
            patientId: row.patientId,
            visitId: row.visitId,
            presenterUserId: row.presenterUserId,
            actingAsUserId: row.actingAsUserId,
            endReason: reason,
            endedAt,
          })
        }
      }
      return finalized
    },

    async start(input) {
      const patient = await store.findPatientBySlug(input.orgId, input.patientSlug)
      if (patient == null) return { kind: 'not_found' }
      const visit = await store.findVisitBySlug(input.orgId, input.visitSlug)
      if (visit == null || visit.patientId !== patient.id) return { kind: 'not_found' }
      const existing = await store.findOpenSessionForUser(input.orgId, input.presenterUserId)
      if (existing != null) return { kind: 'conflict', existingSessionSlug: existing.slug }
      const now = clock()
      let row: PresenterSessionRow
      try {
        row = await store.insertSession({
          orgId: input.orgId,
          patientId: patient.id,
          visitId: visit.id,
          presenterUserId: input.presenterUserId,
          actingAsUserId: input.actingAsUserId ?? null,
          startedAt: now,
        })
      } catch (err) {
        if (err instanceof DuplicateOpenSessionError) {
          const again = await store.findOpenSessionForUser(input.orgId, input.presenterUserId)
          return { kind: 'conflict', existingSessionSlug: again?.slug ?? '' }
        }
        throw err
      }
      return {
        kind: 'ok',
        session: await toDto(input.orgId, row),
        label: await labelFor(input.orgId, patient.id),
        sessionId: row.id,
        patientId: patient.id,
        visitId: row.visitId,
      }
    },

    async findActive(input) {
      const row = await store.findOpenSessionForUser(input.orgId, input.presenterUserId)
      return row == null ? null : toDto(input.orgId, row)
    },

    async resume(input) {
      const row = await ownSession(input.orgId, input.presenterUserId, input.slug)
      if (row == null) return { kind: 'not_found' }
      const gate = await actingAsGate(row, input.actingAsUserId ?? null)
      if (gate.kind === 'acting_as_mismatch') return gate
      const base = { sessionId: row.id, patientId: row.patientId, visitId: row.visitId }
      if (row.endedAt != null) {
        return { kind: 'ok', session: await toDto(input.orgId, row), label: null, ...base }
      }
      // The sweep already ended a session whose grace ran out, so an open row here is in time.
      await store.touchSession(row.id, { lastSeenAt: clock(), suspendedAt: null })
      const fresh = await store.findSessionBySlug(input.orgId, input.slug)
      return {
        kind: 'ok',
        session: await toDto(input.orgId, fresh ?? row),
        label: await labelFor(input.orgId, row.patientId),
        ...base,
      }
    },

    async heartbeat(input) {
      const row = await ownSession(input.orgId, input.presenterUserId, input.slug)
      if (row == null) return { kind: 'not_found' }
      const gate = await actingAsGate(row, input.actingAsUserId ?? null)
      if (gate.kind === 'acting_as_mismatch') return gate
      const base = { sessionId: row.id, patientId: row.patientId, visitId: row.visitId }
      if (row.endedAt != null)
        return { kind: 'ok', session: await toDto(input.orgId, row), ...base }
      await store.touchSession(row.id, { lastSeenAt: clock() })
      const fresh = await store.findSessionBySlug(input.orgId, input.slug)
      return { kind: 'ok', session: await toDto(input.orgId, fresh ?? row), ...base }
    },

    async suspend(input) {
      const row = await ownSession(input.orgId, input.presenterUserId, input.slug)
      if (row == null) return { kind: 'not_found' }
      const base = { sessionId: row.id, patientId: row.patientId, visitId: row.visitId }
      if (row.endedAt == null && row.suspendedAt == null) {
        const now = clock()
        await store.touchSession(row.id, { lastSeenAt: now, suspendedAt: now })
      }
      const fresh = await store.findSessionBySlug(input.orgId, input.slug)
      return { kind: 'ok', session: await toDto(input.orgId, fresh ?? row), ...base }
    },

    async recordScreen(input) {
      const row = await ownSession(input.orgId, input.presenterUserId, input.slug)
      if (row == null) return { kind: 'not_found' }
      const gate = await actingAsGate(row, input.actingAsUserId ?? null)
      if (gate.kind === 'acting_as_mismatch') return gate
      if (row.endedAt != null) return { kind: 'not_active' }
      const now = clock()
      await store.touchSession(row.id, { lastSeenAt: now })
      if (input.kind === 'hidden') {
        const hidden = await store.hideOpenScreen(row.id, now)
        if (hidden.kind === 'not_active') return { kind: 'not_active' }
        return {
          kind: 'ok',
          screen: hidden.screen == null ? null : screenDto(hidden.screen),
          deduped: false,
        }
      }
      // AC-30, AC-64: the store treats the live screen being named again as no new entry.
      const shown = await store.showScreen({
        sessionId: row.id,
        orgId: row.orgId,
        visitId: row.visitId,
        screenKey: input.screenKey,
        isTestScreen: input.isTestScreen,
        readiness: input.readiness,
        shownAt: now,
      })
      if (shown.kind === 'not_active') return { kind: 'not_active' }
      return { kind: 'ok', screen: screenDto(shown.screen), deduped: shown.deduped }
    },

    async changeVisit(input) {
      const row = await ownSession(input.orgId, input.presenterUserId, input.slug)
      if (row == null) return { kind: 'not_found' }
      const gate = await actingAsGate(row, input.actingAsUserId ?? null)
      if (gate.kind === 'acting_as_mismatch') return gate
      if (row.endedAt != null) return { kind: 'not_active' }
      const next = await store.findVisitBySlug(input.orgId, input.visitSlug)
      if (next == null) return { kind: 'visit_not_found' }
      const [current] = await store.findVisitsByIds(input.orgId, [row.visitId])
      const [patient] = await store.findPatientsByIds(input.orgId, [row.patientId])
      const [nextPatient] = await store.findPatientsByIds(input.orgId, [next.patientId])
      const continues = isSameDayContinuation({
        currentPatientSlug: patient?.slug ?? '',
        nextPatientSlug: nextPatient?.slug ?? '',
        currentCalendarDate: current != null ? visitRef(current).calendarDate : null,
        nextCalendarDate: visitRef(next).calendarDate,
      })
      if (!continues) return { kind: 'visit_change_required' }
      await store.touchSession(row.id, { lastSeenAt: clock(), visitId: next.id })
      const fresh = await store.findSessionBySlug(input.orgId, input.slug)
      return { kind: 'ok', session: await toDto(input.orgId, fresh ?? row) }
    },

    async end(input) {
      const row = await ownSession(input.orgId, input.presenterUserId, input.slug)
      if (row == null) return { kind: 'not_found' }
      if (row.endedAt != null)
        return { kind: 'already_ended', session: await toDto(input.orgId, row) }
      const won = await store.endSessionIfOpen(row.id, clock(), input.reason)
      const fresh = await store.findSessionBySlug(input.orgId, input.slug)
      const session = await toDto(input.orgId, fresh ?? row)
      if (!won) return { kind: 'already_ended', session }
      return {
        kind: 'ended',
        session,
        sessionId: row.id,
        patientId: row.patientId,
        visitId: row.visitId,
        actingAsUserId: row.actingAsUserId,
      }
    },

    async discard(input) {
      const row = await ownSession(input.orgId, input.presenterUserId, input.slug)
      if (row == null || row.endedAt != null) return
      await store.endSessionIfOpen(row.id, clock(), 'unknown')
    },

    async listForPatient(input) {
      const patient = await store.findPatientBySlug(input.orgId, input.patientSlug)
      if (patient == null) return null
      let visitId: string | null = null
      if (input.visitSlug != null) {
        const visit = await store.findVisitBySlug(input.orgId, input.visitSlug)
        if (visit == null || visit.patientId !== patient.id)
          return { patientId: patient.id, items: [] }
        visitId = visit.id
      }
      const rows = await store.listSessionsForPatient(
        input.orgId,
        patient.id,
        visitId,
        HISTORY_LIMIT,
      )
      const [dtos, screens] = await Promise.all([
        toDtos(input.orgId, rows),
        store.listScreens(rows.map((r) => r.id)),
      ])
      const items = dtos.map((session, i) => ({
        session,
        screens: screens
          .filter((s) => s.sessionId === rows[i]!.id)
          .sort((a, b) => a.seq - b.seq)
          .map(screenDto),
      }))
      return { patientId: patient.id, items }
    },
  }
  return service
}
