import { asRow, cellText, type SqlConn } from '../sqlConn.js'
import { SmokeFailure } from './smokeFailure.js'

const ORG_SQL = `SELECT p.org_id AS org_id, COUNT(*) AS n
FROM cdr_patient_measure m
INNER JOIN cdr_patient p ON p.id = m.patient_id
WHERE JSON_CONTAINS_PATH(m.data, 'one', '$.ears[*].tonePoints')
  AND p.given_name IS NOT NULL AND CHAR_LENGTH(TRIM(p.given_name)) > 0
GROUP BY p.org_id
ORDER BY n DESC
LIMIT 1`

const ROW_SQL = `SELECT m.id AS id, m.data AS data, p.given_name AS given_name
FROM cdr_patient_measure m
INNER JOIN cdr_patient p ON p.id = m.patient_id
WHERE p.org_id = ?
  AND JSON_CONTAINS_PATH(m.data, 'one', '$.ears[*].tonePoints')
  AND p.given_name IS NOT NULL AND CHAR_LENGTH(TRIM(p.given_name)) > 0
ORDER BY m.id
LIMIT 20`

const AFTER_SQL = `SELECT m.data AS data, p.given_name AS given_name
FROM cdr_patient_measure m
INNER JOIN cdr_patient p ON p.id = m.patient_id
WHERE m.id = ?`

export interface PracticeRow {
  id: unknown
  numbers: number[]
  givenName: string
}

export interface PracticeWalk {
  countBefore: number
  orgId: unknown
  rows: PracticeRow[]
}

function parseJson(value: unknown): unknown {
  if (typeof value === 'string') return JSON.parse(value) as unknown
  return value
}

export function collectAudiogramNumbers(value: unknown, out: number[] = []): number[] {
  if (Array.isArray(value)) {
    for (const item of value) collectAudiogramNumbers(item, out)
    return out
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if ((key === 'frequencyHz' || key === 'levelDb') && typeof child === 'number') out.push(child)
      else collectAudiogramNumbers(child, out)
    }
  }
  return out
}

function toImage(row: unknown): PracticeRow {
  const record = asRow(row)
  const given = cellText(record.given_name) ?? ''
  return {
    id: record.id,
    numbers: collectAudiogramNumbers(parseJson(record.data)),
    givenName: given,
  }
}

async function measureCount(conn: SqlConn): Promise<number> {
  const rows = await conn.query('SELECT COUNT(*) AS n FROM cdr_patient_measure')
  const value = asRow(rows[0]).n
  return typeof value === 'number' ? value : Number(value)
}

export async function capturePracticeWalk(conn: SqlConn): Promise<PracticeWalk> {
  const countBefore = await measureCount(conn)
  const orgs = await conn.query(ORG_SQL)
  const orgId = asRow(orgs[0]).org_id
  if (orgId === undefined) throw new SmokeFailure('no practice-walk row')
  const rows = await conn.query(ROW_SQL, [orgId])
  if (rows.length === 0) throw new SmokeFailure('no practice-walk row')
  return { countBefore, orgId, rows: rows.map(toImage) }
}

function numbersEqual(left: readonly number[], right: readonly number[]): boolean {
  if (left.length !== right.length) return false
  return left.every((value, index) => value === right[index])
}

async function mappedId(conn: SqlConn, oldId: unknown): Promise<unknown> {
  const rows = await conn.query(
    'SELECT new_id AS new_id FROM _sanitize_idmap WHERE table_name = ? AND old_id = ?',
    ['cdr_patient_measure', oldId],
  )
  const id = asRow(rows[0]).new_id
  if (id === undefined) throw new SmokeFailure('smoke fail cdr_patient_measure.id count=1')
  return id
}

export async function assertPracticeWalk(conn: SqlConn, image: PracticeWalk): Promise<void> {
  const after = await measureCount(conn)
  if (after !== image.countBefore) throw new SmokeFailure('smoke fail cdr_patient_measure count=1')
  for (const row of image.rows) {
    const current = await conn.query(AFTER_SQL, [await mappedId(conn, row.id)])
    const got = toImage({ ...asRow(current[0]), id: row.id })
    if (!numbersEqual(got.numbers, row.numbers))
      throw new SmokeFailure('smoke fail cdr_patient_measure.data frequencyHz')
    if (got.givenName === row.givenName)
      throw new SmokeFailure('smoke fail cdr_patient.given_name count=1')
  }
}
