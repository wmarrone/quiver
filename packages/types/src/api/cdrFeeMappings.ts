import type { TpaFeeRoleKey } from '../tpaFeeRoles.js'

export type CdrFeeMappingRow = {
  description: string
  feeRole: TpaFeeRoleKey | null
  lineCount: number
  totalAmountCents: number
  avgAmountCents: number
}

export type CdrFeeMappingListResponse = {
  rows: readonly CdrFeeMappingRow[]
  mappedCount: number
  totalCount: number
}

/** Upsert or clear a fee-role mapping for a FEE line-item description. */
export type PutCdrFeeMappingRequest = {
  description: string
  /** Null clears the mapping (unmapped). */
  feeRole: TpaFeeRoleKey | null
}
