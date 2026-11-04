import { activeLineSql, haidLineSql, sqlStringList } from './sql.js'
import { DEVICE_TYPE_CODES } from './rules.js'

/**
 * How a return's dollars are recorded. `pending-export` until a real export
 * confirms one of the other two. Dollars stay 0 so a negative line is not
 * reversed twice. Units and the close reversal still use `returned_at`.
 *
 * - `returned-at`: the original line's pre-tax amount reverses once on the return date.
 * - `negative-line`: the negative line already carries the dollars.
 */
export const RETURN_DOLLAR_MODE = 'pending-export' as
  | 'pending-export'
  | 'returned-at'
  | 'negative-line'

const ALIAS = /^[A-Za-z_][A-Za-z0-9_]*$/

export type DeliveryAliases = {
  line?: string
  invoice?: string
  visit?: string
}

function sqlAlias(name: string): string {
  if (!ALIAS.test(name)) throw new Error(`Not a SQL alias: ${name}`)
  return name
}

function names(input?: DeliveryAliases): { line: string; invoice: string; visit: string } {
  return {
    line: sqlAlias(input?.line ?? 'line'),
    invoice: sqlAlias(input?.invoice ?? 'invoice'),
    visit: sqlAlias(input?.visit ?? 'visit'),
  }
}

function deviceCodeList(): string {
  return sqlStringList(DEVICE_TYPE_CODES)
}

function notDeviceSql(line: string): string {
  return `(${line}.type_code IS NULL OR ${line}.type_code NOT IN (${deviceCodeList()}))`
}

/** A device line with a delivery stamp. No stamp means it is not revenue. */
export function deliveredDeviceBranchSql(input?: DeliveryAliases): string {
  const { line } = names(input)
  return `(${line}.type_code IN (${deviceCodeList()}) AND ${line}.delivered_at IS NOT NULL)`
}

/**
 * A service or fee on a completed visit. A visit that is not completed is not
 * delivered. A completed visit counts when it has a visit date or, when that
 * is null, a scheduled time (D1).
 */
export function deliveredServiceBranchSql(input?: DeliveryAliases): string {
  const { line, invoice, visit } = names(input)
  return `(
    ${notDeviceSql(line)}
    AND ${invoice}.visit_id IS NOT NULL
    AND ${visit}.status = 'completed'
    AND (${visit}.visit_anchor_date IS NOT NULL OR ${visit}.scheduled_at IS NOT NULL)
  )`
}

/** A non-device line with no visit and a service date. */
export function deliveredUnverifiedBranchSql(input?: DeliveryAliases): string {
  const { line, invoice } = names(input)
  return `(
    ${notDeviceSql(line)}
    AND ${invoice}.visit_id IS NULL
    AND ${invoice}.issued_at IS NOT NULL
  )`
}

/**
 * Calendar date of a delivered line, for SELECT and GROUP BY only.
 * Do not put this CASE in a WHERE clause; it cannot use an index.
 * A completed visit with no anchor uses DATE(scheduled_at) (D1).
 */
export function deliveredDateSql(input?: DeliveryAliases): string {
  const { line, invoice, visit } = names(input)
  return `CASE
    WHEN ${deliveredDeviceBranchSql(input)} THEN DATE(${line}.delivered_at)
    WHEN ${deliveredServiceBranchSql(input)} THEN COALESCE(${visit}.visit_anchor_date, DATE(${visit}.scheduled_at))
    WHEN ${deliveredUnverifiedBranchSql(input)} THEN DATE(${invoice}.issued_at)
    ELSE NULL
  END`
}

/**
 * Per-branch range predicate. Each window string is a comparison on a bare
 * column, built by the caller (`locationInstantWindowOr`).
 */
export function deliveredInWindowSql(
  windows: {
    device: string
    service: string
    serviceScheduledFallback: string
    unverified: string
  },
  input?: DeliveryAliases,
): string {
  const { visit } = names(input)
  return `(
    (${deliveredDeviceBranchSql(input)} AND (${windows.device}))
    OR (${deliveredServiceBranchSql(input)} AND ((${windows.service}) OR (${visit}.visit_anchor_date IS NULL AND (${windows.serviceScheduledFallback}))))
    OR (${deliveredUnverifiedBranchSql(input)} AND (${windows.unverified}))
  )`
}

/** Return date, or the exchange date when the line was not returned. */
export function returnedDateSql(input?: DeliveryAliases): string {
  const { line } = names(input)
  return `CASE
    WHEN ${line}.returned_at IS NOT NULL THEN DATE(${line}.returned_at)
    WHEN ${line}.exchanged_at IS NOT NULL THEN DATE(${line}.exchanged_at)
    ELSE NULL
  END`
}

/** Range predicate for a return, on bare `returned_at` / `exchanged_at` columns. */
export function returnedInWindowSql(
  windows: { returned: string; exchanged: string },
  input?: DeliveryAliases,
): string {
  const { line } = names(input)
  return `(
    (${line}.returned_at IS NOT NULL AND (${windows.returned}))
    OR (${line}.returned_at IS NULL AND ${line}.exchanged_at IS NOT NULL AND (${windows.exchanged}))
  )`
}

/** Line total less line tax. A null tax is zero. */
export function netLineCentsSql(input?: DeliveryAliases): string {
  const { line } = names(input)
  return `(${line}.total_amount_cents - COALESCE(${line}.line_tax_cents, 0))`
}

/**
 * Hearing-aid line that counts as a unit. A negative amount is dollars only
 * (a return recorded as its own line). A zero amount still counts, so a TPA
 * fitting's $0 hearing aid is a unit. A null quantity is not a unit. That
 * exclusion, and a line on a deactivated visit, are an accepted tradeoff
 * until a counter is stored (financial month-to-date architecture).
 */
export function unitEligibleHaidLineSql(lineAlias = 'line'): string {
  const line = sqlAlias(lineAlias)
  return `(${haidLineSql(line)} AND ${activeLineSql(line)} AND ${line}.quantity > 0 AND ${line}.total_amount_cents >= 0)`
}

/**
 * Dollar contribution of one return event, already signed. `0` while the
 * export check is open and when dollars ride on the negative line.
 */
export function returnDollarsCentsSql(
  mode: typeof RETURN_DOLLAR_MODE = RETURN_DOLLAR_MODE,
  input?: DeliveryAliases,
): string {
  if (mode === 'returned-at') return `(-1 * ${netLineCentsSql(input)})`
  return '0'
}
