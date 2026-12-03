import type { IncomingMessage, ServerResponse } from 'node:http'
import { FINANCIAL_KPI_HELP, REMOVED_DEFINITION_IDS } from '@quiver/definitions'
import { describe, expect, it } from 'vitest'
import { createDefinitionsController } from '../../controllers/definitionsController'
import type { Principal } from '../../types/principal'
import { executeGetDefinition } from '../getDefinitionTool'
import { executeListDefinitions } from '../listDefinitionsTool'

const ALLOWED_SNAKE = new Set([
  'visit_anchor_date',
  'issued_at',
  'paid_at',
  'delivered_at',
  'adjusted_at',
  'returned_at',
  'exchanged_at',
  'scheduled_at',
  'no_show',
  'hearing_aid',
  'test_and_fit',
  // Documented Suno CSV feed kinds, column headers, and Partner API fields in source provenance (QVR-280)
  'line_item',
  'sale_discarded_at',
  'sale_service_date',
  'item_discarded_at',
  'item_type',
  'item_returned_at',
  'item_exchanged_at',
  'item_delivered_at',
  'item_amount',
  'item_tax_amount',
  'item_quantity',
  'amount_adjusted',
  'appointment_type',
  'appointment_status',
  'appointment_date',
  'appointment_start_time',
  'appointment_end_time',
  'appointment_discarded_at',
  'is_opportunity',
  'hearing_test_conducted',
  'clinic_id',
  'patient_id',
  'patient_discarded_at',
  'adjustment_discarded_at',
  'adjustment_date',
  'sale_id',
  'sale_item_id',
  'payment_amount',
  'payment_date',
  'payment_discarded_at',
  'refund_date',
  'refund_discarded_at',
  'managed_care_plan',
  'is_provider',
  'is_audiologist',
  'user_type',
  'start_moment',
  'end_moment',
  'default_duration',
  'purchase_date',
])

function catalogBody(): unknown {
  let body: unknown
  const res = {
    status() {
      return this
    },
    json(value: unknown) {
      body = value
    },
  }
  createDefinitionsController().list({} as never, res as never, () => undefined)
  return body
}

function stamp(req: IncomingMessage): void {
  ;(req as IncomingMessage & { principal?: Principal }).principal = {
    effectiveOrgId: 4,
    effectiveOrgSlug: 'home',
  } as Principal
}

function respond(body: unknown) {
  return (req: IncomingMessage, res: ServerResponse) => {
    stamp(req)
    res.statusCode = 200
    res.end(JSON.stringify(body))
  }
}

function unexpectedTokens(value: unknown): string[] {
  const text = JSON.stringify(value)
  expect(text).not.toMatch(/\bSELECT\b/)
  expect(text).not.toMatch(/\bJOIN\b/)
  expect(text).not.toMatch(/rpt_|cdr_/)
  const tokens = text.match(/\b[a-z]+(?:_[a-z0-9]+)+\b/g) ?? []
  return [...new Set(tokens)].filter((token) => !ALLOWED_SNAKE.has(token)).sort()
}

describe('definition tool output', () => {
  const body = catalogBody()
  const base = {
    authorization: 'Bearer tok',
    remoteAddress: '203.0.113.8',
    actingOrgId: null,
    effectiveActingOrgId: 1,
  }

  it('keeps snake_case to the closed allowlist', async () => {
    const listed = await executeListDefinitions({
      ...base,
      input: {},
      handle: respond(body),
    })
    expect(listed.kind).toBe('ok')
    expect(unexpectedTokens(listed.kind === 'ok' ? listed.body : null)).toEqual([])
    const items = (body as { items: Array<{ id: string }> }).items
    for (const item of items) {
      const one = await executeGetDefinition({
        ...base,
        input: { id: item.id },
        handle: respond(body),
      })
      expect(one.kind, item.id).toBe('ok')
      expect(unexpectedTokens(one.kind === 'ok' ? one.body : null), item.id).toEqual([])
    }
  })

  it('returns the registry help for the three financial KPIs', async () => {
    for (const id of [
      'financial.invoiced',
      'financial.delivered',
      'financial.collected',
    ] as const) {
      const one = await executeGetDefinition({
        ...base,
        input: { id },
        handle: respond(body),
      })
      expect(one.kind).toBe('ok')
      if (one.kind !== 'ok') return
      const item = one.body as {
        helpTitle?: string
        helpText?: string
        kpi?: { historySource: string }
      }
      expect(item.helpTitle).toBe(FINANCIAL_KPI_HELP[id]?.title)
      expect(item.helpText).toBe(FINANCIAL_KPI_HELP[id]?.text)
      expect(item.kpi?.historySource).toBe('monthly-snapshot')
    }
    const queue = await executeGetDefinition({
      ...base,
      input: { id: 'financial.billing-queue' },
      handle: respond(body),
    })
    expect(queue.kind).toBe('ok')
    if (queue.kind !== 'ok') return
    expect((queue.body as { kpi?: { historySource: string } }).kpi?.historySource).toBe(
      'live-as-of',
    )
    const removed = await executeGetDefinition({
      ...base,
      input: {
        id: REMOVED_DEFINITION_IDS.find((item) => item.replacement === 'vcp.revenue-cents')?.id,
      },
      handle: respond(body),
    })
    expect(removed).toEqual({ kind: 'invalid', detail: 'No definition has that id.' })
  })
})
