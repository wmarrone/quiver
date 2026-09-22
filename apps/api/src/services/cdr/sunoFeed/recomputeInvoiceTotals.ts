import type { EntityManager } from 'typeorm'
import { IsNull } from 'typeorm'
import { CdrInvoice } from '../../../entities/CdrInvoice'
import { CdrLineItem } from '../../../entities/CdrLineItem'

/** Active-child sum. Call once per flushed chunk and at EOF — not per row. */
export async function recomputeInvoiceTotals(
  manager: EntityManager,
  orgId: number,
  invoiceIds: Iterable<string>,
): Promise<void> {
  const invoiceRepo = manager.getRepository(CdrInvoice)
  const lineRepo = manager.getRepository(CdrLineItem)
  for (const invoiceId of invoiceIds) {
    const lines = await lineRepo.find({
      where: { orgId, invoiceId, deactivatedAt: IsNull() },
      select: { totalAmountCents: true },
    })
    let sum = 0
    for (const line of lines) {
      if (line.totalAmountCents == null) continue
      const n = Number(line.totalAmountCents)
      if (Number.isFinite(n)) sum += n
    }
    const invoice = await invoiceRepo.findOne({ where: { id: invoiceId, orgId } })
    if (invoice == null) continue
    invoice.totalAmountCents = String(sum)
    await invoiceRepo.save(invoice)
  }
}
