import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  FINANCIAL_FORECAST_DEAD_VISIT_STATUSES,
  FINANCIAL_FORECAST_HEARING_TEST_KEYS,
  isFinancialForecastOpportunity,
} from '../financialForecastOpportunity'

const liveStatuses = [
  'draft',
  'confirmed',
  'unconfirmed',
  'arrived',
  'ready',
  'completed',
  'no_show',
  null,
] as const

describe('isFinancialForecastOpportunity', () => {
  it('includes Suno true even on fitting', () => {
    expect(
      isFinancialForecastOpportunity({
        isOpportunity: true,
        quiverAppointmentTypeKey: 'fitting',
        status: 'confirmed',
      }),
    ).toBe(true)
  })

  it('includes false or null when the type is VCP testing or test_and_fit', () => {
    for (const key of FINANCIAL_FORECAST_HEARING_TEST_KEYS) {
      for (const isOpportunity of [false, null] as const) {
        expect(
          isFinancialForecastOpportunity({
            isOpportunity,
            quiverAppointmentTypeKey: key,
            status: 'confirmed',
          }),
        ).toBe(true)
      }
    }
  })

  it('excludes false or null on fitting, other, or unmapped type', () => {
    for (const key of ['fitting', 'other', null] as const) {
      for (const isOpportunity of [false, null] as const) {
        expect(
          isFinancialForecastOpportunity({
            isOpportunity,
            quiverAppointmentTypeKey: key,
            status: 'confirmed',
          }),
        ).toBe(false)
      }
    }
  })

  it('excludes canceled and rescheduled even when flagged true or mapped', () => {
    for (const status of FINANCIAL_FORECAST_DEAD_VISIT_STATUSES) {
      expect(
        isFinancialForecastOpportunity({
          isOpportunity: true,
          quiverAppointmentTypeKey: 'testing',
          status,
        }),
      ).toBe(false)
    }
  })

  it('keeps draft and the other live statuses', () => {
    for (const status of liveStatuses) {
      expect(
        isFinancialForecastOpportunity({
          isOpportunity: true,
          quiverAppointmentTypeKey: null,
          status,
        }),
      ).toBe(true)
      expect(
        isFinancialForecastOpportunity({
          isOpportunity: false,
          quiverAppointmentTypeKey: 'testing',
          status,
        }),
      ).toBe(true)
    }
  })
})

describe('forecast query uses the shared rule', () => {
  it('queryOpportunityVisits applies applyFinancialForecastOpportunityWhere', () => {
    const src = readFileSync(join(__dirname, '../financialMonthToDateService.ts'), 'utf8')
    expect(src).toContain('applyFinancialForecastOpportunityWhere')
    expect(src).toContain('CdrAppointmentType')
    expect(src).toContain('apt.id = visit.appointmentTypeId')
    expect(src).not.toContain('visit.isOpportunity = :opp')
  })
})
