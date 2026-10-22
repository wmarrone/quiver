import { QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS } from '@quiver/types'
import {
  EXCLUDED_INVOICE_STATUSES,
  HEARING_AID_TYPE_CODE,
  NEW_PATIENT_WINDOW_DAYS,
} from './rules.js'

/**
 * SQL text plus its positional binds, in placeholder order. Fragments use database
 * column names (snake_case), so they work in hand-written SQL and in TypeORM
 * QueryBuilder conditions alike.
 */
export type SqlFragment = {
  readonly sql: string
  readonly binds: readonly unknown[]
}

const SQL_LITERAL = /^[A-Za-z0-9_]+$/

/** Quoted list of catalog codes. Only for constants; never pass request input. */
export function sqlStringList(values: readonly string[]): string {
  if (values.length === 0) throw new Error('sqlStringList needs at least one value')
  return values
    .map((value) => {
      if (!SQL_LITERAL.test(value)) throw new Error(`Not a catalog code: ${value}`)
      return `'${value}'`
    })
    .join(', ')
}

/** An invoice that counts: not deactivated, and not draft or canceled. */
export function countableInvoiceSql(invoiceAlias = 'invoice'): string {
  return `(${invoiceAlias}.deactivated_at IS NULL AND (${invoiceAlias}.status IS NULL OR ${invoiceAlias}.status NOT IN (${sqlStringList(EXCLUDED_INVOICE_STATUSES)})))`
}

/** A line that counts. Its invoice must also pass {@link countableInvoiceSql}. */
export function activeLineSql(lineAlias = 'line'): string {
  return `${lineAlias}.deactivated_at IS NULL`
}

export function haidLineSql(lineAlias = 'line'): string {
  return `${lineAlias}.type_code = '${HEARING_AID_TYPE_CODE}'`
}

/**
 * A testing appointment: its appointment type maps to VCP testing or test_and_fit. Show
 * rate, appointment outcomes, the qualifying-test union and upcoming opportunity visits
 * all read this one rule.
 */
export function testingAppointmentTypeSql(appointmentTypeAlias = 'apt'): string {
  return `${appointmentTypeAlias}.quiver_appointment_type_key IN (${sqlStringList(QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS)})`
}

/** `value` falls on the test day or within the following new-patient window. */
export function withinNewPatientWindowSql(valueExpr: string, testDateExpr: string): SqlFragment {
  return {
    sql: `${valueExpr} >= ${testDateExpr} AND ${valueExpr} < DATE_ADD(${testDateExpr}, INTERVAL ? DAY)`,
    binds: [NEW_PATIENT_WINDOW_DAYS],
  }
}

export type HaidSaleWithinWindowOptions = {
  /** Row alias that carries `org_id`, `patient_id` and the test date column. */
  testAlias: string
  testDateColumn: string
  /** Day after the as-of date. A sale on or after it does not count yet. */
  salesThroughDateExclusive: string
  /** Extra invoice condition, for example the managed-care check. */
  invoiceCondition?: string
}

/**
 * Joins `invoice` and `line` to a test row when the patient bought a hearing aid on a
 * countable invoice within the new-patient window and on or before the as-of date.
 * Close rate, tested-not-sold, channel closes, repurchase, opportunistic testing and
 * visit-time "helped" all use this one join, so they agree on what a sale is.
 */
export function haidSaleWithinWindowJoinSql(options: HaidSaleWithinWindowOptions): SqlFragment {
  const { testAlias, testDateColumn, salesThroughDateExclusive, invoiceCondition } = options
  const window = withinNewPatientWindowSql('invoice.issued_at', `${testAlias}.${testDateColumn}`)
  const extra = invoiceCondition != null ? `AND ${invoiceCondition}` : ''
  return {
    sql: `
      INNER JOIN cdr_invoice invoice ON invoice.org_id = ${testAlias}.org_id
        AND invoice.patient_id = ${testAlias}.patient_id
        AND ${countableInvoiceSql('invoice')}
        AND ${window.sql}
        AND invoice.issued_at < ?
        ${extra}
      INNER JOIN cdr_line_item line ON line.invoice_id = invoice.id
        AND line.org_id = invoice.org_id
        AND ${activeLineSql('line')}
        AND ${haidLineSql('line')}`,
    binds: [...window.binds, salesThroughDateExclusive],
  }
}
