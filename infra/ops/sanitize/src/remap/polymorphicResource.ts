import type { AuditResourceRule, MapEntry } from '../map/mapSchema.js'
import { AUDIT_RESOURCE_DOMAINS } from './codebooks.js'
import { auditDomain } from './polymorphicShared.js'
import { BIN } from '../sql/valueMap.js'

export interface ResourceRules {
  zero: boolean
  keep: ReadonlySet<string>
  deleted: ReadonlySet<string>
  byType: ReadonlyMap<string, readonly AuditResourceRule[]>
}

export function resourceRules(
  entries: readonly MapEntry[],
  rules: readonly AuditResourceRule[],
): ResourceRules {
  const keep = new Set<string>()
  const byType = new Map<string, AuditResourceRule[]>()
  let zero = false
  for (const rule of rules) {
    if (rule.when_value === 'zero') {
      zero = true
      continue
    }
    const type = rule.resource_type
    if (type === undefined) continue
    if (rule.action === 'keep') {
      keep.add(type)
      continue
    }
    const list = byType.get(type)
    if (list === undefined) byType.set(type, [rule])
    else list.push(rule)
  }
  const deleted = new Set<string>()
  for (const entry of entries) {
    if (entry.class === 'delete_rows' && entry.column === undefined && entry.path === undefined) {
      deleted.add(entry.table)
    }
  }
  return { zero, keep, deleted, byType }
}

/** A piece of SQL with its bound values, in the order they appear. */
export interface Part {
  sql: string
  params: string[]
}

export const AUDIT_TYPE_SQL = `CREATE TABLE IF NOT EXISTS \`_sanitize_audit_type\` (
  \`resource_type\` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL,
  \`domain\` VARCHAR(64) NOT NULL,
  \`is_clear\` TINYINT NOT NULL,
  \`is_keep\` TINYINT NOT NULL,
  PRIMARY KEY (\`resource_type\`)
)`

export interface AuditTypeRow {
  type: string
  domain: string
  clear: boolean
  keep: boolean
}

/**
 * One row for every resource type a rule or the codebook names. A type with no row is unlisted:
 * it maps through `audit_unlisted` and is not kept, and it is cleared only when that domain is.
 */
export function auditTypeRows(rules: ResourceRules): AuditTypeRow[] {
  const names = new Set([
    ...Object.keys(AUDIT_RESOURCE_DOMAINS),
    ...rules.keep,
    ...rules.byType.keys(),
    ...rules.deleted,
  ])
  return [...names].sort().map((type) => {
    const domain = auditDomain(type)
    return {
      type,
      domain,
      clear: rules.deleted.has(type) || rules.deleted.has(domain),
      keep: rules.keep.has(type),
    }
  })
}

export interface LookupPlan {
  /** The rows this rule decides: its type, and its action or every action no named rule claims. */
  match: Part
  lookup: string
  elseLookup: string | undefined
}

/**
 * The lookup rule for each type and action, the way `lookupRule` chose it for one row: a rule
 * naming the action, else the rule with no action. Predicates are exclusive, so a row belongs to
 * one rule only. The first of two rules for the same action wins.
 */
export function lookupPlans(rules: ResourceRules): LookupPlan[] {
  const plans: LookupPlan[] = []
  for (const [type, list] of rules.byType) {
    const named = new Map<string, AuditResourceRule>()
    for (const rule of list) {
      if (rule.when_action !== undefined && !named.has(rule.when_action)) {
        named.set(rule.when_action, rule)
      }
    }
    for (const [action, rule] of named) {
      plans.push({
        match: {
          sql: `(c.\`resource_type\` ${BIN} = ? AND c.\`action\` ${BIN} = ?)`,
          params: [type, action],
        },
        lookup: rule.lookup ?? '',
        elseLookup: rule.else_lookup,
      })
    }
    const fallback = list.find((rule) => rule.when_action === undefined)
    if (fallback === undefined) continue
    const actions = [...named.keys()]
    const exclude =
      actions.length === 0
        ? ''
        : ` AND c.\`action\` ${BIN} NOT IN (${actions.map(() => '?').join(', ')})`
    plans.push({
      match: { sql: `(c.\`resource_type\` ${BIN} = ?${exclude})`, params: [type, ...actions] },
      lookup: fallback.lookup ?? '',
      elseLookup: fallback.else_lookup,
    })
  }
  return plans
}
