import { hmacHex } from '../hmac.js'

export interface IdPair {
  oldId: number
  newId: number
}

/** Keyed permutation: sort by HMAC(table, decimal id) and assign 1..N. */
export function permuteIds(table: string, oldIds: readonly number[], pepper: string): IdPair[] {
  const sorted = [...oldIds].sort((left, right) => {
    const a = hmacHex(pepper, [table, String(left)])
    const b = hmacHex(pepper, [table, String(right)])
    return a < b ? -1 : a > b ? 1 : 0
  })
  return sorted.map((oldId, index) => ({ oldId, newId: index + 1 }))
}

export function offsetOverflows(maxOldId: number, columnMax: number): boolean {
  return maxOldId > columnMax - maxOldId
}
