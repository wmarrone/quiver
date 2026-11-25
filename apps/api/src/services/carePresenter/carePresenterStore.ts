/**
 * Persistence port for presenter sessions (R3: the service owns the rules, the store owns the SQL).
 * Every lookup takes the org id, so an unscoped query cannot be expressed (R3.3). The one named
 * exception is `listOpenSessionsForUser`, below.
 */

export interface PresenterSessionRow {
  id: number
  slug: string
  orgId: number
  patientId: number
  visitId: string
  presenterUserId: number
  actingAsUserId: number | null
  startedAt: Date
  lastSeenAt: Date
  suspendedAt: Date | null
  endedAt: Date | null
  endReason: string | null
}

export interface PresenterScreenRow {
  seq: number
  sessionId: number
  screenKey: string
  isTestScreen: boolean
  readiness: string
  shownAt: Date
  hiddenAt: Date | null
}

export interface PresenterPatientRow {
  id: number
  slug: string
  givenName: string | null
  familyName: string | null
  dateOfBirth: string | null
}

export interface PresenterVisitRow {
  id: string
  slug: string
  patientId: number
  scheduledAt: Date | null
  /** IANA zone of the visit location, when it has one. */
  timeZone: string | null
  appointmentTypeKey: string | null
}

export interface PresenterUserRow {
  id: number
  slug: string
  firstName: string
  lastName: string
}

export interface NewPresenterSession {
  orgId: number
  patientId: number
  visitId: string
  presenterUserId: number
  /** Null when the session was not started under act-as. */
  actingAsUserId?: number | null
  startedAt: Date
}

export interface NewPresenterScreen {
  sessionId: number
  orgId: number
  visitId: string
  screenKey: string
  isTestScreen: boolean
  readiness: string
  shownAt: Date
}

/** A second open session for the same user in the same org (the unique key fired). */
export class DuplicateOpenSessionError extends Error {
  constructor() {
    super('The user already has an open presenter session')
    this.name = 'DuplicateOpenSessionError'
  }
}

export interface CarePresenterStore {
  findPatientBySlug(orgId: number, slug: string): Promise<PresenterPatientRow | null>
  findPatientsByIds(orgId: number, ids: number[]): Promise<PresenterPatientRow[]>
  findVisitBySlug(orgId: number, slug: string): Promise<PresenterVisitRow | null>
  findVisitsByIds(orgId: number, ids: string[]): Promise<PresenterVisitRow[]>
  findUsersByIds(ids: number[]): Promise<PresenterUserRow[]>

  findSessionBySlug(orgId: number, slug: string): Promise<PresenterSessionRow | null>
  findOpenSessionForUser(orgId: number, userId: number): Promise<PresenterSessionRow | null>
  listOpenSessions(orgId: number): Promise<PresenterSessionRow[]>
  /**
   * The caller's own open sessions in every org. A named exception to R3.3: it exists only so a
   * session left open in one org (a crash) is finalized when the same user acts in another, and it
   * is keyed by the signed-in user, never by anything the client supplies.
   */
  listOpenSessionsForUser(userId: number): Promise<PresenterSessionRow[]>
  listSessionsForPatient(
    orgId: number,
    patientId: number,
    visitId: string | null,
    limit: number,
  ): Promise<PresenterSessionRow[]>
  /** Throws `DuplicateOpenSessionError` when the user already has an open session. */
  insertSession(row: NewPresenterSession): Promise<PresenterSessionRow>
  touchSession(
    id: number,
    patch: { lastSeenAt: Date; suspendedAt?: Date | null; visitId?: string },
  ): Promise<void>
  /**
   * Ends the session only if it is still open and unchanged since it was read, and hides its open
   * screen at the same instant. Returns false when someone else got there first.
   */
  endSessionIfOpen(
    id: number,
    endedAt: Date,
    reason: string,
    expect?: { lastSeenAt: Date; suspendedAt: Date | null },
  ): Promise<boolean>

  findOpenScreens(sessionIds: number[]): Promise<PresenterScreenRow[]>
  /**
   * Makes `row.screenKey` the live screen, atomically: locks the session, returns `not_active` if
   * it has ended, treats the key already being live as a no-op (`deduped`), and otherwise hides the
   * open screen and appends the next `seq`. One call is one transaction, so two quick commands
   * cannot compute the same `seq` or interleave.
   */
  showScreen(
    row: NewPresenterScreen,
  ): Promise<{ kind: 'ok'; screen: PresenterScreenRow; deduped: boolean } | { kind: 'not_active' }>
  /**
   * Closes the open shown-screens row without appending one, so time the wall was not live is not
   * counted. Null when nothing was open.
   */
  hideOpenScreen(
    sessionId: number,
    hiddenAt: Date,
  ): Promise<{ kind: 'ok'; screen: PresenterScreenRow | null } | { kind: 'not_active' }>
  listScreens(sessionIds: number[]): Promise<PresenterScreenRow[]>
}
