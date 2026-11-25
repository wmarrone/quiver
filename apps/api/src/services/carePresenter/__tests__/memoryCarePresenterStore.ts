import {
  DuplicateOpenSessionError,
  type CarePresenterStore,
  type PresenterPatientRow,
  type PresenterScreenRow,
  type PresenterSessionRow,
  type PresenterUserRow,
  type PresenterVisitRow,
} from '../carePresenterStore'

/** Synthetic fixtures only. Names and dates are made up. */
export interface MemoryFixtures {
  patients: Array<PresenterPatientRow & { orgId: number }>
  visits: Array<PresenterVisitRow & { orgId: number }>
  users: PresenterUserRow[]
}

/** In-memory twin of the TypeORM store. Enforces one open session per user per org like the DB key does. */
export function createMemoryCarePresenterStore(fx: MemoryFixtures): CarePresenterStore & {
  sessions: PresenterSessionRow[]
  screens: Array<PresenterScreenRow & { visitId: string }>
} {
  const sessions: PresenterSessionRow[] = []
  const screens: Array<PresenterScreenRow & { visitId: string }> = []
  let nextId = 1
  const strip = <T extends { orgId?: number }>(row: T): Omit<T, 'orgId'> => {
    const { orgId: _orgId, ...rest } = row
    return rest
  }
  return {
    sessions,
    screens,
    async findPatientBySlug(orgId, slug) {
      const p = fx.patients.find((x) => x.orgId === orgId && x.slug === slug)
      return p == null ? null : strip(p)
    },
    async findPatientsByIds(orgId, ids) {
      return fx.patients.filter((x) => x.orgId === orgId && ids.includes(x.id)).map(strip)
    },
    async findVisitBySlug(orgId, slug) {
      const v = fx.visits.find((x) => x.orgId === orgId && x.slug === slug)
      return v == null ? null : strip(v)
    },
    async findVisitsByIds(orgId, ids) {
      return fx.visits.filter((x) => x.orgId === orgId && ids.includes(x.id)).map(strip)
    },
    async findUsersByIds(ids) {
      return fx.users.filter((u) => ids.includes(u.id))
    },
    async findSessionBySlug(orgId, slug) {
      const s = sessions.find((x) => x.orgId === orgId && x.slug === slug)
      return s == null ? null : { ...s }
    },
    async findOpenSessionForUser(orgId, userId) {
      const s = sessions.find(
        (x) => x.orgId === orgId && x.presenterUserId === userId && x.endedAt == null,
      )
      return s == null ? null : { ...s }
    },
    async listOpenSessions(orgId) {
      return sessions.filter((x) => x.orgId === orgId && x.endedAt == null).map((s) => ({ ...s }))
    },
    async listOpenSessionsForUser(userId) {
      return sessions
        .filter((x) => x.presenterUserId === userId && x.endedAt == null)
        .map((s) => ({ ...s }))
    },
    async listSessionsForPatient(orgId, patientId, visitId, limit) {
      return sessions
        .filter(
          (s) =>
            s.orgId === orgId &&
            s.patientId === patientId &&
            (visitId == null ||
              s.visitId === visitId ||
              screens.some((x) => x.sessionId === s.id && x.visitId === visitId)),
        )
        .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
        .slice(0, limit)
        .map((s) => ({ ...s }))
    },
    async insertSession(row) {
      if (
        sessions.some(
          (s) =>
            s.orgId === row.orgId && s.presenterUserId === row.presenterUserId && s.endedAt == null,
        )
      ) {
        throw new DuplicateOpenSessionError()
      }
      const id = nextId++
      const created: PresenterSessionRow = {
        id,
        slug: slug24(`sess${id}`),
        orgId: row.orgId,
        patientId: row.patientId,
        visitId: row.visitId,
        presenterUserId: row.presenterUserId,
        actingAsUserId: row.actingAsUserId ?? null,
        startedAt: row.startedAt,
        lastSeenAt: row.startedAt,
        suspendedAt: null,
        endedAt: null,
        endReason: null,
      }
      sessions.push(created)
      return { ...created }
    },
    async touchSession(id, patch) {
      const s = sessions.find((x) => x.id === id)
      if (s == null) return
      s.lastSeenAt = patch.lastSeenAt
      if (patch.suspendedAt !== undefined) s.suspendedAt = patch.suspendedAt
      if (patch.visitId !== undefined) s.visitId = patch.visitId
    },
    async endSessionIfOpen(id, endedAt, reason, expect) {
      const s = sessions.find((x) => x.id === id)
      if (s == null || s.endedAt != null) return false
      if (
        expect != null &&
        (s.lastSeenAt.getTime() !== expect.lastSeenAt.getTime() ||
          (s.suspendedAt?.getTime() ?? null) !== (expect.suspendedAt?.getTime() ?? null))
      ) {
        return false
      }
      s.endedAt = endedAt
      s.endReason = reason
      for (const sc of screens)
        if (sc.sessionId === id && sc.hiddenAt == null) sc.hiddenAt = endedAt
      return true
    },
    async findOpenScreens(sessionIds) {
      return screens.filter((x) => sessionIds.includes(x.sessionId) && x.hiddenAt == null)
    },
    async showScreen(row) {
      const session = sessions.find((x) => x.id === row.sessionId)
      if (session == null || session.endedAt != null) return { kind: 'not_active' }
      const open = screens.filter((x) => x.sessionId === row.sessionId && x.hiddenAt == null).at(-1)
      if (open != null && open.screenKey === row.screenKey) {
        return { kind: 'ok', screen: open, deduped: true }
      }
      if (open != null) open.hiddenAt = row.shownAt
      const created = {
        seq: screens.filter((x) => x.sessionId === row.sessionId).length + 1,
        sessionId: row.sessionId,
        screenKey: row.screenKey,
        isTestScreen: row.isTestScreen,
        readiness: row.readiness,
        shownAt: row.shownAt,
        hiddenAt: null,
        visitId: row.visitId,
      }
      screens.push(created)
      return { kind: 'ok', screen: created, deduped: false }
    },
    async hideOpenScreen(sessionId, hiddenAt) {
      const session = sessions.find((x) => x.id === sessionId)
      if (session == null || session.endedAt != null) return { kind: 'not_active' }
      const open = screens.filter((x) => x.sessionId === sessionId && x.hiddenAt == null).at(-1)
      if (open == null) return { kind: 'ok', screen: null }
      open.hiddenAt = hiddenAt
      return { kind: 'ok', screen: open }
    },
    async listScreens(sessionIds) {
      return screens.filter((x) => sessionIds.includes(x.sessionId))
    },
  }
}

/** Public slugs are 24 lowercase alphanumeric characters. */
export const slug24 = (name: string): string => name.padEnd(24, '0')

export const PRESENTER_ORG = 3
export const PRESENTER_USER = 2

/** One patient with two visits on the same day and one on another day, plus a second org's data. */
export function presenterFixtures(): MemoryFixtures {
  const day1 = new Date('2026-03-10T15:00:00Z')
  const day1Later = new Date('2026-03-10T19:00:00Z')
  const day2 = new Date('2026-03-12T15:00:00Z')
  const visit = (
    id: string,
    slug: string,
    patientId: number,
    at: Date,
    orgId = PRESENTER_ORG,
  ): MemoryFixtures['visits'][number] => ({
    id,
    slug,
    orgId,
    patientId,
    scheduledAt: at,
    timeZone: 'America/Chicago',
    appointmentTypeKey: null,
  })
  return {
    patients: [
      {
        id: 10,
        orgId: PRESENTER_ORG,
        slug: slug24('patone'),
        givenName: 'Test',
        familyName: 'Patient',
        dateOfBirth: '1950-01-02',
      },
      {
        id: 11,
        orgId: PRESENTER_ORG,
        slug: slug24('pattwo'),
        givenName: 'Other',
        familyName: 'Person',
        dateOfBirth: '1960-03-04',
      },
      {
        id: 90,
        orgId: 99,
        slug: slug24('foreign'),
        givenName: 'Far',
        familyName: 'Away',
        dateOfBirth: '1970-05-06',
      },
    ],
    visits: [
      visit('100', slug24('visitone'), 10, day1),
      visit('101', slug24('visittwo'), 10, day1Later),
      visit('102', slug24('visitthree'), 10, day2),
      visit('110', slug24('visitother'), 11, day1),
      visit('900', slug24('visitforeign'), 90, day1, 99),
    ],
    users: [
      { id: PRESENTER_USER, slug: slug24('userone'), firstName: 'Pat', lastName: 'Provider' },
      { id: 4, slug: slug24('usertwo'), firstName: 'Sam', lastName: 'Staff' },
      { id: 77, slug: slug24('actas'), firstName: 'Ada', lastName: 'Target' },
    ],
  }
}
