import { MAPPING_IMPACT_KINDS } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { definitionById } from '../catalog.js'
import { MAPPING_IMPACT_RULES, computeMappingImpact } from '../mappingImpact.js'

describe('mapping impact graph (R11)', () => {
  it('resolves at least one existing rule node and at least one KPI for every mapping kind', () => {
    for (const kind of MAPPING_IMPACT_KINDS) {
      const ruleIds = MAPPING_IMPACT_RULES[kind]
      expect(ruleIds.length, `${kind} ruleIds`).toBeGreaterThan(0)
      for (const ruleId of ruleIds) {
        expect(definitionById(ruleId), `${kind} missing rule ${ruleId}`).toBeDefined()
      }
      const impact = computeMappingImpact(kind)
      expect(impact.kpis.length, `${kind} kpis`).toBeGreaterThan(0)
    }
  })

  it('maps adjustment_type to price-concession KPIs', () => {
    const impact = computeMappingImpact('adjustment_type')
    expect(impact.ruleIds).toEqual(['rule.price-concession-types'])
    expect(impact.datapoints.map((d) => d.id)).toContain('datapoint.price-concession')
    expect(impact.kpis.map((k) => k.id)).toContain('vcp.atp')
  })

  it('maps appointment_type to testing and booked-channel KPIs', () => {
    const impact = computeMappingImpact('appointment_type')
    expect(impact.ruleIds).toEqual(['rule.testing-appointment'])
    expect(impact.kpis.map((k) => k.id)).toContain('vcp.test-appt-scheduled')
  })

  it('maps fee to TPA fitting fee and TPA add-on KPIs', () => {
    const impact = computeMappingImpact('fee')
    expect(impact.ruleIds).toEqual(['rule.tpa-fee-role'])
    expect(impact.kpis.map((k) => k.id)).toEqual(
      expect.arrayContaining(['vcp.tpa-fit-fee', 'vcp.tpa-add-on']),
    )
  })

  it('maps ehr_staff_provider to provider hours datapoints and utilization KPIs', () => {
    const impact = computeMappingImpact('ehr_staff_provider')
    expect(impact.ruleIds).toEqual(['rule.ehr-staff-provider'])
    expect(impact.datapoints.map((d) => d.id)).toEqual(
      expect.arrayContaining([
        'datapoint.provider-hours-available',
        'datapoint.provider-hours-used',
      ]),
    )
    expect(impact.kpis.map((k) => k.id)).toEqual(
      expect.arrayContaining(['vcp.hours-available', 'vcp.used-provider-hours', 'vcp.utilization']),
    )
  })
})
