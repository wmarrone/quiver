import { AsyncLocalStorage } from 'node:async_hooks'
import type { QuarantineAction, QuarantineLedger, WhereFound } from './ledger.js'
import type { ReasonCode } from './reasons.js'

interface Scope {
  ledger: QuarantineLedger
  pepper: string
}

const store = new AsyncLocalStorage<Scope>()

export function runWithLedger<T>(
  ledger: QuarantineLedger,
  pepper: string,
  body: () => Promise<T>,
): Promise<T> {
  return store.run({ ledger, pepper }, body)
}

/** A write-time blank shares the scan ledger. No scope means the caller is outside a run. */
export function noteQuarantine(input: {
  table: string
  column: string
  reason: ReasonCode
  action: QuarantineAction
  where: WhereFound
  originalId: string
}): void {
  const scope = store.getStore()
  if (!scope) return
  scope.ledger.note({ ...input, pepper: scope.pepper })
}

/** Ends the serial phases for the report order. Buckets first noted after this are sorted. */
export function sealQuarantineOrder(): void {
  store.getStore()?.ledger.seal()
}
