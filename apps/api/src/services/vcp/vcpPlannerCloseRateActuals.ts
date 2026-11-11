import { haidSaleWithinWindowJoinSql, type SqlFragment } from '@quiver/definitions'
import type { TrailingMonthWindow } from './vcpTrailingWindow'

/** A new patient's close: the HAID sale join on `wnp.first_test_date`. */
export function newPatientSaleJoin(window: TrailingMonthWindow): SqlFragment {
  return haidSaleWithinWindowJoinSql({
    testAlias: 'wnp',
    testDateColumn: 'first_test_date',
    salesThroughDateExclusive: window.salesThroughDateExclusive,
  })
}
