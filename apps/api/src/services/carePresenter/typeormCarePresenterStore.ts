import { In, IsNull, type DataSource } from 'typeorm'
import { CarePresenterScreenShown } from '../../entities/CarePresenterScreenShown'
import { CarePresenterSession } from '../../entities/CarePresenterSession'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrVisit } from '../../entities/CdrVisit'
import { User } from '../../entities/User'
import {
  DuplicateOpenSessionError,
  type CarePresenterStore,
  type PresenterPatientRow,
  type PresenterScreenRow,
  type PresenterSessionRow,
  type PresenterUserRow,
  type PresenterVisitRow,
} from './carePresenterStore'

const MYSQL_DUPLICATE_ENTRY = 'ER_DUP_ENTRY'

function sessionRow(e: CarePresenterSession): PresenterSessionRow {
  return {
    id: e.id,
    slug: e.slug,
    orgId: e.orgId,
    patientId: e.patientId,
    visitId: String(e.visitId),
    presenterUserId: e.presenterUserId,
    actingAsUserId: e.actingAsUserId,
    startedAt: e.startedAt,
    lastSeenAt: e.lastSeenAt,
    suspendedAt: e.suspendedAt,
    endedAt: e.endedAt,
    endReason: e.endReason,
  }
}

function screenRow(e: CarePresenterScreenShown): PresenterScreenRow {
  return {
    seq: e.seq,
    sessionId: e.sessionId,
    screenKey: e.screenKey,
    isTestScreen: e.isTestScreen,
    readiness: e.readiness,
    shownAt: e.shownAt,
    hiddenAt: e.hiddenAt,
  }
}

function patientRow(e: CdrPatient): PresenterPatientRow {
  return {
    id: e.id,
    slug: e.slug,
    givenName: e.givenName,
    familyName: e.familyName,
    dateOfBirth: e.dateOfBirth,
  }
}

function visitRow(e: CdrVisit): PresenterVisitRow {
  return {
    id: String(e.id),
    slug: e.slug,
    patientId: e.patientId,
    scheduledAt: e.visitAnchorAt ?? e.scheduledAt ?? e.startedAt,
    timeZone: e.location?.timeZone ?? null,
    appointmentTypeKey: e.appointmentType?.quiverAppointmentTypeKey ?? null,
  }
}

function isDuplicateEntry(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err != null &&
    ((err as { code?: unknown }).code === MYSQL_DUPLICATE_ENTRY ||
      (err as { driverError?: { code?: unknown } }).driverError?.code === MYSQL_DUPLICATE_ENTRY)
  )
}

export function createTypeormCarePresenterStore(dataSource: DataSource): CarePresenterStore {
  const sessions = () => dataSource.getRepository(CarePresenterSession)
  const screens = () => dataSource.getRepository(CarePresenterScreenShown)
  const visitRelations = { location: true, appointmentType: true } as const

  return {
    async findPatientBySlug(orgId, slug) {
      const e = await dataSource
        .getRepository(CdrPatient)
        .findOne({ where: { orgId, slug, deactivatedAt: IsNull() } })
      return e == null ? null : patientRow(e)
    },

    async findPatientsByIds(orgId, ids) {
      if (ids.length === 0) return []
      const rows = await dataSource
        .getRepository(CdrPatient)
        .find({ where: { orgId, id: In(ids) } })
      return rows.map(patientRow)
    },

    async findVisitBySlug(orgId, slug) {
      const e = await dataSource
        .getRepository(CdrVisit)
        .findOne({ where: { orgId, slug, deactivatedAt: IsNull() }, relations: visitRelations })
      return e == null ? null : visitRow(e)
    },

    async findVisitsByIds(orgId, ids) {
      if (ids.length === 0) return []
      const rows = await dataSource
        .getRepository(CdrVisit)
        .find({ where: { orgId, id: In(ids) }, relations: visitRelations })
      return rows.map(visitRow)
    },

    async findUsersByIds(ids): Promise<PresenterUserRow[]> {
      if (ids.length === 0) return []
      const rows = await dataSource.getRepository(User).find({ where: { id: In(ids) } })
      return rows.map((u) => ({
        id: u.id,
        slug: u.slug,
        firstName: u.firstName,
        lastName: u.lastName,
      }))
    },

    async findSessionBySlug(orgId, slug) {
      const e = await sessions().findOne({ where: { orgId, slug, deactivatedAt: IsNull() } })
      return e == null ? null : sessionRow(e)
    },

    async findOpenSessionForUser(orgId, userId) {
      const e = await sessions().findOne({
        where: { orgId, presenterUserId: userId, endedAt: IsNull(), deactivatedAt: IsNull() },
      })
      return e == null ? null : sessionRow(e)
    },

    async listOpenSessions(orgId) {
      const rows = await sessions().find({
        where: { orgId, endedAt: IsNull(), deactivatedAt: IsNull() },
      })
      return rows.map(sessionRow)
    },

    async listOpenSessionsForUser(userId) {
      const rows = await sessions().find({
        where: { presenterUserId: userId, endedAt: IsNull(), deactivatedAt: IsNull() },
      })
      return rows.map(sessionRow)
    },

    async listSessionsForPatient(orgId, patientId, visitId, limit) {
      const qb = sessions()
        .createQueryBuilder('s')
        .where('s.org_id = :orgId', { orgId })
        .andWhere('s.patient_id = :patientId', { patientId })
        .andWhere('s.deactivated_at IS NULL')
      if (visitId != null) {
        qb.andWhere(
          '(s.visit_id = :visitId OR EXISTS (SELECT 1 FROM care_presenter_screen_shown x WHERE x.session_id = s.id AND x.visit_id = :visitId))',
          { visitId },
        )
      }
      const rows = await qb.orderBy('s.started_at', 'DESC').take(limit).getMany()
      return rows.map(sessionRow)
    },

    async insertSession(row) {
      try {
        const saved = await sessions().save(
          sessions().create({
            orgId: row.orgId,
            patientId: row.patientId,
            visitId: row.visitId,
            presenterUserId: row.presenterUserId,
            actingAsUserId: row.actingAsUserId ?? null,
            startedAt: row.startedAt,
            lastSeenAt: row.startedAt,
          }),
        )
        const fresh = await sessions().findOneByOrFail({ id: saved.id })
        return sessionRow(fresh)
      } catch (err) {
        if (isDuplicateEntry(err)) throw new DuplicateOpenSessionError()
        throw err
      }
    },

    async touchSession(id, patch) {
      await sessions().update(
        { id },
        {
          lastSeenAt: patch.lastSeenAt,
          ...(patch.suspendedAt !== undefined ? { suspendedAt: patch.suspendedAt } : {}),
          ...(patch.visitId !== undefined ? { visitId: patch.visitId } : {}),
        },
      )
    },

    async endSessionIfOpen(id, endedAt, reason, expect) {
      return dataSource.transaction(async (em) => {
        const qb = em
          .createQueryBuilder()
          .update(CarePresenterSession)
          .set({ endedAt, endReason: reason })
          .where('id = :id AND ended_at IS NULL', { id })
        if (expect != null) {
          qb.andWhere('last_seen_at = :lastSeenAt', { lastSeenAt: expect.lastSeenAt })
          if (expect.suspendedAt == null) qb.andWhere('suspended_at IS NULL')
          else qb.andWhere('suspended_at = :suspendedAt', { suspendedAt: expect.suspendedAt })
        }
        const result = await qb.execute()
        if ((result.affected ?? 0) !== 1) return false
        await em
          .createQueryBuilder()
          .update(CarePresenterScreenShown)
          .set({ hiddenAt: endedAt })
          .where('session_id = :id AND hidden_at IS NULL', { id })
          .execute()
        return true
      })
    },

    async findOpenScreens(sessionIds) {
      if (sessionIds.length === 0) return []
      const rows = await screens().find({
        where: { sessionId: In(sessionIds), hiddenAt: IsNull() },
      })
      return rows.map(screenRow)
    },

    async hideOpenScreen(sessionId, hiddenAt) {
      return dataSource.transaction(async (em) => {
        const locked = await em
          .getRepository(CarePresenterSession)
          .createQueryBuilder('s')
          .setLock('pessimistic_write')
          .where('s.id = :id', { id: sessionId })
          .getOne()
        if (locked == null || locked.endedAt != null) return { kind: 'not_active' as const }
        const repo = em.getRepository(CarePresenterScreenShown)
        const open = await repo.findOne({
          where: { sessionId, hiddenAt: IsNull() },
          order: { seq: 'DESC' },
        })
        if (open == null) return { kind: 'ok' as const, screen: null }
        open.hiddenAt = hiddenAt
        const saved = await repo.save(open)
        return { kind: 'ok' as const, screen: screenRow(saved) }
      })
    },

    async showScreen(row) {
      return dataSource.transaction(async (em) => {
        // The session row lock is what serializes concurrent commands for one session.
        const locked = await em
          .getRepository(CarePresenterSession)
          .createQueryBuilder('s')
          .setLock('pessimistic_write')
          .where('s.id = :id', { id: row.sessionId })
          .getOne()
        if (locked == null || locked.endedAt != null) return { kind: 'not_active' as const }
        const repo = em.getRepository(CarePresenterScreenShown)
        const open = await repo.findOne({
          where: { sessionId: row.sessionId, hiddenAt: IsNull() },
          order: { seq: 'DESC' },
        })
        if (open != null && open.screenKey === row.screenKey) {
          return { kind: 'ok' as const, screen: screenRow(open), deduped: true }
        }
        if (open != null)
          await repo.update(
            { sessionId: row.sessionId, hiddenAt: IsNull() },
            { hiddenAt: row.shownAt },
          )
        const last = await repo.findOne({
          where: { sessionId: row.sessionId },
          order: { seq: 'DESC' },
        })
        const saved = await repo.save(
          repo.create({
            sessionId: row.sessionId,
            orgId: row.orgId,
            visitId: row.visitId,
            seq: (last?.seq ?? 0) + 1,
            screenKey: row.screenKey,
            isTestScreen: row.isTestScreen,
            readiness: row.readiness,
            shownAt: row.shownAt,
          }),
        )
        return { kind: 'ok' as const, screen: screenRow(saved), deduped: false }
      })
    },

    async listScreens(sessionIds) {
      if (sessionIds.length === 0) return []
      const rows = await screens().find({
        where: { sessionId: In(sessionIds) },
        order: { seq: 'ASC' },
      })
      return rows.map(screenRow)
    },
  }
}
