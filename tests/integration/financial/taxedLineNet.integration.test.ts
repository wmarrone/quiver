import { afterAll, expect, it } from 'vitest'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrPayment } from '../../../apps/api/src/entities/CdrPayment'
import { loadFinancialCatalog } from '../../../apps/api/src/services/financial/financialCatalog'
import { listFinancialLedger } from '../../../apps/api/src/services/financial/financialLedgers'
import { FinancialMonthToDateService } from '../../../apps/api/src/services/financial/financialMonthToDateService'
import { VcpOrgRollupService } from '../../../apps/api/src/services/vcp/vcpOrgRollupService'
import { describeDb } from '../setup'
import { deleteDeliveryFixtures, seedDeliveryPractice, seedInvoice } from '../vcp/deliveryFixture'

const AS_OF = new Date('2026-09-20T16:00:00.000Z')
const ISSUED = new Date('2026-09-15T15:00:00.000Z')
const UPCOMING = new Date('2026-09-25T15:00:00.000Z')

describeDb('integration: a taxed line is pre-tax on every invoiced surface', () => {
  afterAll(deleteDeliveryFixtures)

  it('shows 10000 on Invoiced, Upcoming, the billing queue and the ledgers, and keeps tax in Collected', async () => {
    const fx = await seedDeliveryPractice('taxed-line')
    const billed = await seedInvoice(fx, {
      issuedAt: ISSUED,
      status: 'ready_to_bill',
      lines: [{ typeCode: 'HAID', cents: 11_000, taxCents: 1_000, description: 'Taxed aid' }],
    })
    await seedInvoice(fx, {
      issuedAt: UPCOMING,
      lines: [{ typeCode: 'HAID', cents: 11_000, taxCents: 1_000, description: 'Upcoming aid' }],
    })
    const payment = new CdrPayment()
    payment.orgId = fx.org.id
    payment.patientId = fx.patient.id
    payment.invoiceId = billed.invoiceId
    payment.lineItemId = billed.lineIds[0]!
    payment.locationId = fx.location.id
    payment.sourceCaptureId = fx.captureId
    payment.paidAt = ISSUED
    payment.amountCents = '11000'
    payment.transactionType = 'payment'
    payment.deactivatedAt = null
    await AppDataSource.getRepository(CdrPayment).save(payment)

    const financial = new FinancialMonthToDateService(AppDataSource)
    const month = await financial.getMonthToDate(fx.org.id, 'practice', { asOf: AS_OF })
    const forecast = await financial.getForecast(fx.org.id, 'practice', { asOf: AS_OF })
    expect(month.totals.invoicedCents).toBe('10000')
    expect(month.totals.collectedCents).toBe('11000')
    expect(sumCents(forecast.billingQueue)).toBe(10_000)
    expect(sumCents(forecast.upcomingInvoiced)).toBe(10_000)

    const catalog = await loadFinancialCatalog(
      AppDataSource,
      new VcpOrgRollupService(AppDataSource),
      fx.org.id,
      AS_OF,
    )
    const page = { page: 1, pageSize: 50, order: 'DESC' as const, all: true }
    const invoiced = await listFinancialLedger(
      AppDataSource,
      catalog,
      'https://app.example.test',
      { ...page, kind: 'invoiced' },
      AS_OF,
      'practice',
    )
    const upcoming = await listFinancialLedger(
      AppDataSource,
      catalog,
      'https://app.example.test',
      { ...page, kind: 'upcoming-invoiced' },
      AS_OF,
      'practice',
    )
    const queue = await listFinancialLedger(
      AppDataSource,
      catalog,
      'https://app.example.test',
      { ...page, kind: 'billing-queue' },
      AS_OF,
      'practice',
    )
    expect(invoiced.items.map((row) => row.amountCents)).toEqual(['10000'])
    expect(invoiced.items[0]?.children.map((child) => child.amountCents)).toEqual(['10000'])
    expect(upcoming.items.map((row) => row.amountCents)).toEqual(['10000'])
    expect(queue.items.map((row) => row.amountCents)).toEqual(['10000'])
    expect(queue.items[0]?.children.map((child) => child.amountCents)).toEqual(['10000'])
  })
})

function sumCents(rows: ReadonlyArray<{ invoicedCents: string }>): number {
  return rows.reduce((sum, row) => sum + Number(row.invoicedCents), 0)
}
