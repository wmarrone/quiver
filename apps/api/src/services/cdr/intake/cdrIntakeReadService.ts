import {
  type ImportedIntakeSnapshotDto,
  type IntakeDiscrepancy,
  type ParsedUnmatchedIntakesListQuery,
  type PatientIntakeChartResponse,
  type PatientIntakeForVisitResponse,
  type UnmatchedIntakeListResponse,
  type UnmatchedIntakeReason,
  type UnmatchedIntakeRow,
} from '@quiver/types'
import { IsNull, Not, type DataSource } from 'typeorm'
import { CdrIntakeFormAssignment } from '../../../entities/CdrIntakeFormAssignment'
import { CdrIntakeMappingVersion } from '../../../entities/CdrIntakeMappingVersion'
import { CdrIntakeSnapshot } from '../../../entities/CdrIntakeSnapshot'
import { CdrIntakeSnapshotLink } from '../../../entities/CdrIntakeSnapshotLink'
import { CdrPatient } from '../../../entities/CdrPatient'
import { CdrVisit } from '../../../entities/CdrVisit'
import { Location } from '../../../entities/Location'
import {
  evaluateIntakeDemographicDiscrepancies,
  evaluateIntakeDemographicDiscrepanciesWithRecordValues,
} from './intakeDiscrepancyEvaluator'
import { retryUnlinkedCutoff } from './intakePatientLinker'
import { resolveVisitEndCutoff, selectSnapshotForVisit } from './visitEndCutoff'

type LoadedPatientSnapshotRow = {
  readonly snapshot: CdrIntakeSnapshot
  readonly mappingVersionNumber: number
  readonly visitId: string | null
  readonly visitSlug: string | null
}

async function isAssignmentActiveForOrg(dataSource: DataSource, orgId: number): Promise<boolean> {
  const count = await dataSource.getRepository(CdrIntakeFormAssignment).count({
    where: {
      orgId,
      deletedAt: IsNull(),
      activeMappingVersionId: Not(IsNull()),
    },
  })
  return count > 0
}

export type RawLinkedSnapshotRow = {
  readonly snapshot_id_key?: string | number | null
  readonly s_id?: string | number | null
  readonly mv_version_number?: number | string | null
  readonly link_visit_id?: string | number | null
  readonly visit_slug?: string | null
}

/**
 * Pairs TypeORM `getRawAndEntities()` output strictly by `snapshot.id` and fails
 * loudly if the joined mapping version row is missing (Bob SF3).
 */
export function pairLinkedSnapshotRows(
  entities: readonly CdrIntakeSnapshot[],
  rawRows: readonly RawLinkedSnapshotRow[],
): LoadedPatientSnapshotRow[] {
  const rawBySnapshotId = new Map<string, RawLinkedSnapshotRow>()
  for (const raw of rawRows) {
    const key = raw.snapshot_id_key ?? raw.s_id
    if (key != null && !rawBySnapshotId.has(String(key))) {
      rawBySnapshotId.set(String(key), raw)
    }
  }

  return entities.map((snapshot) => {
    const raw = rawBySnapshotId.get(String(snapshot.id))
    const rawVer = raw?.mv_version_number
    const parsedVer = rawVer != null ? Number(rawVer) : Number.NaN
    if (!Number.isInteger(parsedVer) || parsedVer < 1) {
      throw new Error(`Missing mapping version for intake snapshot ${snapshot.slug}`)
    }
    return {
      snapshot,
      mappingVersionNumber: parsedVer,
      visitId: raw?.link_visit_id != null ? String(raw.link_visit_id) : null,
      visitSlug: raw?.visit_slug != null ? String(raw.visit_slug) : null,
    }
  })
}

async function loadLinkedSnapshotsForPatient(
  dataSource: DataSource,
  orgId: number,
  patientId: number,
): Promise<LoadedPatientSnapshotRow[]> {
  const rows = await dataSource
    .createQueryBuilder(CdrIntakeSnapshot, 's')
    .innerJoin(CdrIntakeSnapshotLink, 'l', 'l.snapshot_id = s.id')
    .leftJoin(CdrIntakeMappingVersion, 'mv', 'mv.id = s.mapping_version_id')
    .leftJoin(CdrVisit, 'v', 'v.id = l.visit_id')
    .select('s')
    .addSelect('mv.version_number', 'mv_version_number')
    .addSelect('l.visit_id', 'link_visit_id')
    .addSelect('v.slug', 'visit_slug')
    .where('s.org_id = :orgId', { orgId })
    .andWhere('l.org_id = :orgId', { orgId })
    .andWhere('l.patient_id = :patientId', { patientId })
    .orderBy('s.submitted_at', 'DESC')
    .addOrderBy('s.snapshot_version', 'DESC')
    .getRawAndEntities()

  return pairLinkedSnapshotRows(rows.entities, rows.raw as RawLinkedSnapshotRow[])
}

function toSnapshotDto(input: {
  readonly row: LoadedPatientSnapshotRow
  readonly patientSlug: string
  readonly discrepancies: IntakeDiscrepancy[]
}): ImportedIntakeSnapshotDto {
  const { snapshot, mappingVersionNumber, visitSlug } = input.row
  return {
    snapshotSlug: snapshot.slug,
    patientSlug: input.patientSlug,
    visitSlug,
    snapshotVersion: snapshot.snapshotVersion,
    source: 'suno',
    sourceFormId: snapshot.sunoFormId,
    submittedAt: snapshot.submittedAt.toISOString(),
    importedAt: snapshot.importedAt.toISOString(),
    definitionSlug: snapshot.definitionSlug,
    definitionVersion: snapshot.definitionVersion,
    mappingVersion: String(mappingVersionNumber),
    header: {
      submittedName: snapshot.submittedName,
      submittedEmail: snapshot.submittedEmail,
    },
    answers: snapshot.answersJson,
    sectionVerification: snapshot.sectionVerificationJson,
    conceptVerification: snapshot.conceptVerificationJson,
    discrepancies: input.discrepancies,
    completeness: snapshot.completenessJson,
    dssi11: snapshot.dssi11Json,
    importedConsents: snapshot.importedConsentsJson,
    unmappedAnswers: snapshot.unmappedAnswersJson,
  }
}

export type PatientIntakeReadResult =
  | { readonly kind: 'not_found' }
  | {
      readonly kind: 'ok'
      readonly patientId: number
      readonly body: PatientIntakeChartResponse
    }

export async function getPatientIntakeForChart(
  dataSource: DataSource,
  input: { readonly orgId: number; readonly patientSlug: string },
): Promise<PatientIntakeReadResult> {
  const patient = await dataSource.getRepository(CdrPatient).findOne({
    where: { orgId: input.orgId, slug: input.patientSlug, deactivatedAt: IsNull() },
  })
  if (patient == null) return { kind: 'not_found' }

  const [assignmentActive, rows] = await Promise.all([
    isAssignmentActiveForOrg(dataSource, input.orgId),
    loadLinkedSnapshotsForPatient(dataSource, input.orgId, patient.id),
  ])

  // FLO221P-1: deactivating an assignment never hides existing snapshots.
  if (!assignmentActive && rows.length === 0) {
    return {
      kind: 'ok',
      patientId: patient.id,
      body: {
        status: 'not_connected',
        assignmentActive: false,
        snapshots: [],
      },
    }
  }

  // FLO221P-3: compute live demographic discrepancies ONLY on snapshots[0] (latest).
  const snapshots = rows.map((row, index) =>
    toSnapshotDto({
      row,
      patientSlug: patient.slug,
      discrepancies:
        index === 0
          ? evaluateIntakeDemographicDiscrepancies(row.snapshot.answersJson, patient)
          : [],
    }),
  )

  return {
    kind: 'ok',
    patientId: patient.id,
    body: {
      status: 'connected',
      assignmentActive,
      snapshots,
    },
  }
}

export type PatientVisitIntakeReadResult =
  | { readonly kind: 'not_found' }
  | {
      readonly kind: 'ok'
      readonly patientId: number
      readonly visitId: string
      readonly body: PatientIntakeForVisitResponse
    }

export async function getPatientIntakeForVisit(
  dataSource: DataSource,
  input: {
    readonly orgId: number
    readonly patientSlug: string
    readonly visitSlug: string
  },
): Promise<PatientVisitIntakeReadResult> {
  const patient = await dataSource.getRepository(CdrPatient).findOne({
    where: { orgId: input.orgId, slug: input.patientSlug, deactivatedAt: IsNull() },
  })
  if (patient == null) return { kind: 'not_found' }

  const visit = await dataSource.getRepository(CdrVisit).findOne({
    where: {
      orgId: input.orgId,
      patientId: patient.id,
      slug: input.visitSlug,
      deactivatedAt: IsNull(),
    },
  })
  if (visit == null) return { kind: 'not_found' }

  const [assignmentActive, rows, location] = await Promise.all([
    isAssignmentActiveForOrg(dataSource, input.orgId),
    loadLinkedSnapshotsForPatient(dataSource, input.orgId, patient.id),
    visit.locationId != null
      ? dataSource.getRepository(Location).findOne({
          where: { id: visit.locationId, orgId: input.orgId },
          select: { id: true, timeZone: true },
        })
      : Promise.resolve(null),
  ])

  if (!assignmentActive && rows.length === 0) {
    return {
      kind: 'ok',
      patientId: patient.id,
      visitId: visit.id,
      body: {
        status: 'not_connected',
        assignmentActive: false,
        snapshot: null,
        discrepanciesChecked: false,
        latestSubmittedAt: null,
      },
    }
  }

  const latestSubmittedAt = rows[0]?.snapshot.submittedAt.toISOString() ?? null
  const cutoff = resolveVisitEndCutoff(visit, location?.timeZone ?? null)
  const selected = selectSnapshotForVisit({
    snapshots: rows.map((row) => ({
      id: row.snapshot.id,
      sunoSubmissionId: row.snapshot.sunoSubmissionId,
      snapshotVersion: row.snapshot.snapshotVersion,
      submittedAt: row.snapshot.submittedAt,
      visitId: row.visitId,
      row,
    })),
    visitId: visit.id,
    cutoff,
  })

  if (selected == null) {
    return {
      kind: 'ok',
      patientId: patient.id,
      visitId: visit.id,
      body: {
        status: 'connected',
        assignmentActive,
        snapshot: null,
        discrepanciesChecked: false,
        latestSubmittedAt,
        discrepancyRecordValues: {},
      },
    }
  }

  // FLO221P-3 & QVR-222 AC 2: return discrepancies + matching recordValues ONLY when
  // the selected snapshot is the patient's latest; always return latestSubmittedAt.
  const isLatestForPatient = rows[0]?.snapshot.id === selected.row.snapshot.id
  const evaluated = isLatestForPatient
    ? evaluateIntakeDemographicDiscrepanciesWithRecordValues(
        selected.row.snapshot.answersJson,
        patient,
      )
    : { discrepancies: [], recordValues: {} }

  return {
    kind: 'ok',
    patientId: patient.id,
    visitId: visit.id,
    body: {
      status: 'connected',
      assignmentActive,
      snapshot: toSnapshotDto({
        row: selected.row,
        patientSlug: patient.slug,
        discrepancies: evaluated.discrepancies,
      }),
      discrepanciesChecked: isLatestForPatient,
      latestSubmittedAt,
      discrepancyRecordValues: evaluated.recordValues,
    },
  }
}

const SORT_COLUMN_BY_KEY: Record<ParsedUnmatchedIntakesListQuery['sort'], string> = {
  originalSubmittedAt: 's.original_submitted_at',
  submittedAt: 's.submitted_at',
  importedAt: 's.imported_at',
}

/**
 * Single shared subquery selecting the latest snapshot version of every unmatched
 * Suno submission for an org (excluding any submission with any linked version).
 * Shared by both the count query and list query so badge count and rows never drift (Bob SF2).
 */
function buildUnmatchedSubmissionsSubquery(orgId: number): {
  readonly sql: string
  readonly params: readonly [number, number]
} {
  return {
    sql: `
      SELECT s2.suno_submission_id, MAX(s2.snapshot_version) AS max_ver
        FROM cdr_intake_snapshot s2
        JOIN cdr_intake_snapshot_link l2 ON l2.snapshot_id = s2.id
       WHERE s2.org_id = ?
         AND l2.org_id = ?
       GROUP BY s2.suno_submission_id
      HAVING SUM(CASE WHEN l2.patient_id IS NOT NULL THEN 1 ELSE 0 END) = 0
    `,
    params: [orgId, orgId],
  }
}

/**
 * Per-submission Unmatched intake queue (FLO221P2-1, FLO221P-1, FLO221P-6, Q221-F2).
 *
 * - Returns ONE row per unmatched Suno submission `(org_id, suno_submission_id)`,
 *   showing its latest snapshot version.
 * - Counts waiting time from `originalSubmittedAt` and flags `retryExpired` when
 *   a `patient_not_synced` row is past the 30-day automatic retry window.
 * - Never includes clinical answers (`answers_json`, `dssi11_json`, consents, etc.).
 */
export async function listUnmatchedIntakesForOrg(
  dataSource: DataSource,
  input: {
    readonly orgId: number
    readonly query: ParsedUnmatchedIntakesListQuery
    readonly now?: Date
  },
): Promise<UnmatchedIntakeListResponse> {
  const now = input.now ?? new Date()
  const cutoff = retryUnlinkedCutoff(now)
  const assignmentActive = await isAssignmentActiveForOrg(dataSource, input.orgId)
  const unmatchedSubquery = buildUnmatchedSubmissionsSubquery(input.orgId)

  const countRows = (await dataSource.query(
    `
    SELECT COUNT(*) AS cnt
      FROM (${unmatchedSubquery.sql}) unmatched_subs
    `,
    [...unmatchedSubquery.params],
  )) as Array<{ cnt: string | number }>

  const total = Number(countRows[0]?.cnt ?? 0)
  if (!assignmentActive && total === 0) {
    return {
      status: 'not_connected',
      assignmentActive: false,
      items: [],
      page: input.query.page,
      pageSize: input.query.limit,
      total: 0,
    }
  }

  if (total === 0) {
    return {
      status: 'connected',
      assignmentActive,
      items: [],
      page: input.query.page,
      pageSize: input.query.limit,
      total: 0,
    }
  }

  const sortCol = SORT_COLUMN_BY_KEY[input.query.sort]
  const sortDir = input.query.order === 'desc' ? 'DESC' : 'ASC'
  const offset = (input.query.page - 1) * input.query.limit

  const rawRows = (await dataSource.query(
    `
    SELECT
      s.slug AS snapshotSlug,
      s.suno_submission_id AS sunoSubmissionId,
      s.suno_patient_id AS sunoPatientId,
      s.suno_form_id AS sunoFormId,
      s.snapshot_version AS snapshotVersion,
      s.submitted_name AS submittedName,
      s.submitted_email AS submittedEmail,
      s.original_submitted_at AS originalSubmittedAt,
      s.submitted_at AS submittedAt,
      s.imported_at AS importedAt,
      l.unmatched_reason AS unmatchedReason
    FROM cdr_intake_snapshot s
    JOIN cdr_intake_snapshot_link l ON l.snapshot_id = s.id
    JOIN (${unmatchedSubquery.sql}) latest
      ON latest.suno_submission_id = s.suno_submission_id
     AND latest.max_ver = s.snapshot_version
    WHERE s.org_id = ?
      AND l.org_id = ?
      AND l.patient_id IS NULL
    ORDER BY ${sortCol} ${sortDir}, s.id ASC
    LIMIT ? OFFSET ?
    `,
    [...unmatchedSubquery.params, input.orgId, input.orgId, input.query.limit, offset],
  )) as Array<{
    snapshotSlug: string
    sunoSubmissionId: string
    sunoPatientId: string | null
    sunoFormId: string
    snapshotVersion: number | string
    submittedName: string | null
    submittedEmail: string | null
    originalSubmittedAt: Date | string
    submittedAt: Date | string
    importedAt: Date | string
    unmatchedReason: UnmatchedIntakeReason | null
  }>

  const items: UnmatchedIntakeRow[] = rawRows.map((row) => {
    const originalDate =
      row.originalSubmittedAt instanceof Date
        ? row.originalSubmittedAt
        : new Date(row.originalSubmittedAt)
    const submittedDate =
      row.submittedAt instanceof Date ? row.submittedAt : new Date(row.submittedAt)
    const importedDate = row.importedAt instanceof Date ? row.importedAt : new Date(row.importedAt)
    const reason: UnmatchedIntakeReason =
      row.unmatchedReason === 'missing_patient_id' ? 'missing_patient_id' : 'patient_not_synced'

    return {
      snapshotSlug: row.snapshotSlug,
      sunoSubmissionId: row.sunoSubmissionId,
      sunoPatientId: row.sunoPatientId,
      sunoFormId: row.sunoFormId,
      snapshotVersion: Number(row.snapshotVersion),
      submittedName: row.submittedName,
      submittedEmail: row.submittedEmail,
      originalSubmittedAt: originalDate.toISOString(),
      submittedAt: submittedDate.toISOString(),
      importedAt: importedDate.toISOString(),
      unmatchedReason: reason,
      retryExpired: reason === 'patient_not_synced' && originalDate.getTime() < cutoff.getTime(),
    }
  })

  return {
    status: 'connected',
    assignmentActive,
    items,
    page: input.query.page,
    pageSize: input.query.limit,
    total,
  }
}
