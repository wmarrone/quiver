import { PRICE_CONCESSION_ADJUSTMENT_TYPES } from '@quiver/definitions'

/** The shipped list. Tests replace this module to inject a type code. */
export function priceConcessionAdjustmentTypes(): readonly string[] {
  return PRICE_CONCESSION_ADJUSTMENT_TYPES
}
