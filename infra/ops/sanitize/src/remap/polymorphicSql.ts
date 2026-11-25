import type { MapEntry } from '../map/mapSchema.js'
import {
  idText,
  queryRows,
  quoteIdent,
  type LiveSchema,
  type SqlConn,
} from '../schema-coverage/liveSchema.js'
import { inTransaction } from '../sql/paging.js'
import { BIN } from '../sql/valueMap.js'
import { permutationOf } from './assignSurrogates.js'
import { emptyMapAbort, type OrphanTally } from './orphanPolicy.js'
import {
  AUDIT_TYPE_SQL,
  auditTypeRows,
  lookupPlans,
  type LookupPlan,
  type Part,
  type ResourceRules,
} from './polymorphicResource.js'
import {
  checkOrphanWrite,
  missingDomain,
  orphanDecision,
  orphanTally,
  type PolyScope,
} from './polymorphicShared.js'

/** One set of rows with one way to find its new id: a lookup rule, or the type's own domain. */
interface Target {
  joins: Part
  rows: Part
  next: string
  orphan: string
}

const none: Part = { sql: '1 = 1', params: [] }

function all(parts: readonly Part[]): Part {
  return {
    sql: parts.map((part) => `(${part.sql})`).join(' AND '),
    params: parts.flatMap((part) => part.params),
  }
}

function anyOf(parts: readonly Part[]): Part {
  return {
    sql: parts.map((part) => `(${part.sql})`).join(' OR '),
    params: parts.flatMap((part) => part.params),
  }
}

async function loadAuditTypes(conn: SqlConn, rules: ResourceRules): Promise<void> {
  await conn.query(AUDIT_TYPE_SQL)
  await conn.query('DELETE FROM `_sanitize_audit_type`')
  const rows = auditTypeRows(rules)
  await inTransaction(conn, async () => {
    for (let start = 0; start < rows.length; start += 500) {
      const slice = rows.slice(start, start + 500)
      const params: (string | number)[] = []
      for (const row of slice) {
        params.push(row.type, row.domain, row.clear ? 1 : 0, row.keep ? 1 : 0)
      }
      await conn.query(
        `INSERT INTO \`_sanitize_audit_type\` (\`resource_type\`, \`domain\`, \`is_clear\`, \`is_keep\`) VALUES ${slice.map(() => '(?, ?, ?, ?)').join(', ')}`,
        params,
      )
    }
  })
}

function lookupTarget(plan: LookupPlan, handled: Part): Target {
  const joins = [
    `LEFT JOIN \`_sanitize_idmap\` AS ml ON ml.table_name = ? AND ml.old_id = c.\`resource_id\``,
  ]
  const params = [plan.lookup]
  if (plan.elseLookup !== undefined) {
    joins.push(
      `LEFT JOIN \`_sanitize_idmap\` AS me ON me.table_name = ? AND me.old_id = c.\`resource_id\``,
    )
    params.push(plan.elseLookup)
  }
  const hasElse = plan.elseLookup !== undefined
  return {
    joins: { sql: joins.join(' '), params },
    rows: all([handled, plan.match]),
    next: hasElse ? 'COALESCE(ml.new_id, me.new_id)' : 'ml.new_id',
    orphan: hasElse ? 'ml.old_id IS NULL AND me.old_id IS NULL' : 'ml.old_id IS NULL',
  }
}

const MAP_JOIN: Part = {
  sql: "LEFT JOIN `_sanitize_idmap` AS m ON m.table_name = COALESCE(t.`domain`, 'audit_unlisted') AND m.old_id = c.`resource_id`",
  params: [],
}

interface Plan {
  from: (table: string) => string
  clear: Part
  lookups: Target[]
  map: Target
}

function planFor(rules: ResourceRules): Plan {
  const unlistedClear = rules.deleted.has('audit_unlisted') ? 1 : 0
  const clear: Part = {
    sql: `c.\`resource_id\` IS NOT NULL AND COALESCE(t.\`is_clear\`, ${unlistedClear}) = 1`,
    params: [],
  }
  const handled = all([
    { sql: 'c.`resource_id` IS NOT NULL', params: [] },
    { sql: `NOT (COALESCE(t.\`is_clear\`, ${unlistedClear}) = 1)`, params: [] },
    rules.zero ? { sql: 'c.`resource_id` <> 0', params: [] } : none,
    { sql: 'COALESCE(t.`is_keep`, 0) = 0', params: [] },
  ])
  const plans = lookupPlans(rules)
  const mapRows =
    plans.length === 0
      ? handled
      : all([
          handled,
          {
            sql: `NOT (${anyOf(plans.map((plan) => plan.match)).sql})`,
            params: anyOf(plans.map((plan) => plan.match)).params,
          },
        ])
  return {
    from: (table) =>
      `${quoteIdent(table)} AS c LEFT JOIN \`_sanitize_audit_type\` AS t ON t.\`resource_type\` = c.\`resource_type\` ${BIN}`,
    clear,
    lookups: plans.map((plan) => lookupTarget(plan, handled)),
    map: { joins: MAP_JOIN, rows: mapRows, next: 'm.new_id', orphan: 'm.old_id IS NULL' },
  }
}

async function countRows(conn: SqlConn, sql: string, params: string[]): Promise<number> {
  const rows = await queryRows(conn, sql, params)
  return Number(rows[0]?.orphan_count ?? 0)
}

async function insertUnlisted(conn: SqlConn, pairs: Map<string, string>): Promise<void> {
  const rows = [...pairs]
  for (let start = 0; start < rows.length; start += 5000) {
    const slice = rows.slice(start, start + 5000)
    const params: string[] = []
    for (const [oldId, newId] of slice) params.push('audit_unlisted', oldId, newId)
    await conn.query(
      'INSERT INTO `_sanitize_idmap` (`table_name`, `old_id`, `new_id`) VALUES ' +
        slice.map(() => '(?, ?, ?)').join(', ') +
        ' ON DUPLICATE KEY UPDATE `new_id` = VALUES(`new_id`)',
      params,
    )
  }
}

/** The ids the permutation needs: every id of a type the codebook does not list. */
async function permuteUnlisted(
  conn: SqlConn,
  entry: MapEntry,
  plan: Plan,
  pepper: string,
): Promise<void> {
  const rows = await queryRows(
    conn,
    `SELECT DISTINCT c.\`resource_id\` AS id FROM ${plan.from(entry.table)}
      WHERE ${plan.map.rows.sql} AND COALESCE(t.\`domain\`, 'audit_unlisted') = 'audit_unlisted'`,
    plan.map.rows.params,
  )
  const ids = rows.map((row) => idText(row.id))
  await insertUnlisted(conn, permutationOf(pepper, 'audit_unlisted', ids))
}

/** Stops when a listed domain has no id map at all but a row needs it. Lookup rules never stop. */
async function checkMissingMaps(
  conn: SqlConn,
  entry: MapEntry,
  plan: Plan,
  scope: PolyScope,
): Promise<void> {
  const missing = await queryRows(
    conn,
    `SELECT COALESCE(t.\`domain\`, 'audit_unlisted') AS domain, COUNT(*) AS orphan_count
      FROM ${plan.from(entry.table)} ${plan.map.joins.sql}
      WHERE ${plan.map.rows.sql} AND ${plan.map.orphan}
      GROUP BY COALESCE(t.\`domain\`, 'audit_unlisted')`,
    [...plan.map.joins.params, ...plan.map.rows.params],
  )
  for (const row of missing) {
    const domain = String(row.domain)
    const loaded = await countRows(
      conn,
      'SELECT COUNT(*) AS orphan_count FROM `_sanitize_idmap` WHERE `table_name` = ?',
      [domain],
    )
    if (missingDomain(scope, domain, loaded)) emptyMapAbort(entry.table, entry.column ?? '')
  }
}

async function orphanCount(
  conn: SqlConn,
  entry: MapEntry,
  plan: Plan,
  targets: readonly Target[],
): Promise<number> {
  let total = 0
  for (const target of targets) {
    total += await countRows(
      conn,
      `SELECT COUNT(*) AS orphan_count FROM ${plan.from(entry.table)} ${target.joins.sql}
        WHERE ${target.rows.sql} AND ${target.orphan}`,
      [...target.joins.params, ...target.rows.params],
    )
  }
  return total
}

type Action = 'clear' | 'delete_row' | 'none'

/** Clear or delete the rows no map could place, then write the new id into the rest. */
async function writeTarget(
  conn: SqlConn,
  entry: MapEntry,
  plan: Plan,
  target: Target,
  action: Action,
): Promise<void> {
  const column = quoteIdent(entry.column ?? '')
  const params = [...target.joins.params, ...target.rows.params]
  const from = `${plan.from(entry.table)} ${target.joins.sql} WHERE ${target.rows.sql}`
  if (action === 'clear') {
    await conn.query(
      `UPDATE ${plan.from(entry.table)} ${target.joins.sql} SET c.${column} = NULL WHERE ${target.rows.sql} AND ${target.orphan}`,
      params,
    )
  } else if (action === 'delete_row') {
    await conn.query(`DELETE c FROM ${from} AND ${target.orphan}`, params)
  }
  await conn.query(
    `UPDATE ${plan.from(entry.table)} ${target.joins.sql} SET c.${column} = ${target.next} WHERE ${target.rows.sql} AND NOT (${target.orphan})`,
    params,
  )
}

export async function remapResourceColumn(
  conn: SqlConn,
  entry: MapEntry,
  pepper: string,
  scope: PolyScope,
  hasForeignKey: boolean,
  rules: ResourceRules,
  schema?: LiveSchema,
): Promise<OrphanTally[]> {
  const column = entry.column
  if (column === undefined) return []
  await loadAuditTypes(conn, rules)
  const plan = planFor(rules)
  await permuteUnlisted(conn, entry, plan, pepper)
  await checkMissingMaps(conn, entry, plan, scope)
  const targets = [...plan.lookups, plan.map]
  const orphans = await orphanCount(conn, entry, plan, targets)
  const cleared = await countRows(
    conn,
    `SELECT COUNT(*) AS orphan_count FROM ${plan.from(entry.table)} WHERE ${plan.clear.sql}`,
    plan.clear.params,
  )
  const action = orphanDecision(entry, scope, orphans, hasForeignKey)
  checkOrphanWrite(entry, cleared, 'clear', schema)
  checkOrphanWrite(entry, orphans, action, schema)
  const orphanWrite = orphans === 0 ? 'none' : action
  for (const target of targets) await writeTarget(conn, entry, plan, target, orphanWrite)
  if (cleared > 0) {
    await conn.query(
      `UPDATE ${plan.from(entry.table)} SET c.${quoteIdent(column)} = NULL WHERE ${plan.clear.sql}`,
      plan.clear.params,
    )
  }
  const tallies: OrphanTally[] = []
  const clearedTally = orphanTally(entry, cleared, 'clear')
  const dangling = orphanTally(entry, orphans, action)
  if (clearedTally !== undefined) tallies.push(clearedTally)
  if (dangling !== undefined) tallies.push(dangling)
  return tallies
}
