import { IsNull, type DataSource } from 'typeorm'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrPatientMeasure } from '../../entities/CdrPatientMeasure'
import { CdrVisit } from '../../entities/CdrVisit'
import { activeMeasureSql } from '../cdr/activeMeasure'
import { isActivePatient } from '../cdr/activePatient'
import { resolveVisitCalendarDate } from '../cdr/visitAnchorDate'
import { resolveCivilTimeZone } from '../time/civilDate'
import type {
  UnaidedResultsAudiogramMeasureRow,
  UnaidedResultsStore,
  UnaidedResultsVisitContext,
} from './unaidedResultsStore'

const MAX_ACTIVE_AUDIOGRAM_ROWS = 50

/**
 * TypeORM implementation of the read-only `UnaidedResultsStore` (QVR-224).
 * Reads projected `CdrPatientMeasure` rows only.
 */
export function createTypeormUnaidedResultsStore(dataSource: DataSource): UnaidedResultsStore {
  return {
    async resolveLiveVisit(
      orgId: number,
      patientSlug: string,
      visitSlug: string,
    ): Promise<UnaidedResultsVisitContext | null> {
      const patient = await dataSource.getRepository(CdrPatient).findOne({
        where: { orgId, slug: patientSlug },
      })
      if (patient == null || !isActivePatient(patient)) return null

      const visit = await dataSource.getRepository(CdrVisit).findOne({
        where: { orgId, slug: visitSlug, patientId: patient.id, deactivatedAt: IsNull() },
        relations: { location: true },
      })
      if (visit == null) return null

      const timeZone = resolveCivilTimeZone(visit.location?.timeZone)
      const anchorAt = visit.visitAnchorAt ?? visit.scheduledAt ?? visit.startedAt ?? null
      const visitDate = resolveVisitCalendarDate(visit.visitAnchorDate, anchorAt, timeZone)

      return {
        patientId: patient.id,
        patientSlug: patient.slug,
        visitId: String(visit.id),
        visitSlug: visit.slug,
        visitDate,
        timeZone,
      }
    },

    async listActiveAudiogramMeasures(
      orgId: number,
      patientId: number,
    ): Promise<UnaidedResultsAudiogramMeasureRow[]> {
      const rows = await dataSource
        .getRepository(CdrPatientMeasure)
        .createQueryBuilder('measure')
        .select([
          'measure.id',
          'measure.slug',
          'measure.observedAt',
          'measure.noahSource',
          'measure.data',
        ])
        .where('measure.orgId = :orgId', { orgId })
        .andWhere('measure.patientId = :patientId', { patientId })
        .andWhere('measure.typeCode = :typeCode', { typeCode: 'AUDG' })
        .andWhere(activeMeasureSql('measure'))
        .orderBy('measure.observedAt', 'DESC')
        .addOrderBy('measure.id', 'DESC')
        .take(MAX_ACTIVE_AUDIOGRAM_ROWS)
        .getMany()

      return rows.map((row) => ({
        id: String(row.id),
        slug: row.slug,
        observedAt: row.observedAt,
        noahSource: row.noahSource,
        data: row.data,
      }))
    },
  }
}
