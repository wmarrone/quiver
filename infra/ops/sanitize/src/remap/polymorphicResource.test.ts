import { describe, expect, it } from 'vitest'
import type { AuditResourceRule, MapEntry } from '../map/mapSchema.js'
import { auditTypeRows, lookupPlans, resourceRules } from './polymorphicResource.js'

const rule = (partial: Partial<AuditResourceRule>): AuditResourceRule => ({
  action: 'lookup',
  notes: 'fixture',
  ...partial,
})

const deleteRows = (table: string, extra: Partial<MapEntry> = {}): MapEntry => ({
  table,
  action: 'delete_rows',
  class: 'delete_rows',
  semantic_role: 'operational_metadata',
  identifies: 'none',
  notes: 'fixture',
  ...extra,
})

describe('resource rules', () => {
  it('sorts the rules into zero, keep, deleted and lookups, and ignores a rule with no type', () => {
    const rules = resourceRules(
      [
        deleteRows('org'),
        deleteRows('audit_log', { column: 'resource_id' }),
        deleteRows('document', { path: '$.a' }),
      ],
      [
        rule({ action: 'keep', when_value: 'zero' }),
        rule({ action: 'keep', resource_type: 'platform_setting' }),
        rule({ action: 'keep' }),
        rule({ resource_type: 'cdr_visit', lookup: 'cdr_patient', when_action: 'cdr_visit.list' }),
        rule({ resource_type: 'cdr_visit', lookup: 'org' }),
      ],
    )
    expect(rules.zero).toBe(true)
    expect([...rules.keep]).toEqual(['platform_setting'])
    expect([...rules.deleted]).toEqual(['org'])
    expect(rules.byType.get('cdr_visit')).toHaveLength(2)
    expect(resourceRules([], []).zero).toBe(false)
  })

  it('lists every type the codebook, a keep or a deletion names, with its flags', () => {
    const rows = auditTypeRows(
      resourceRules(
        [deleteRows('org'), deleteRows('assistant_oauth_grant')],
        [rule({ action: 'keep', resource_type: 'platform_setting' })],
      ),
    )
    const byType = new Map(rows.map((row) => [row.type, row]))
    expect(byType.get('organization')).toMatchObject({ domain: 'org', clear: true, keep: false })
    expect(byType.get('assistant_oauth_grant')).toMatchObject({ clear: true })
    expect(byType.get('platform_setting')).toMatchObject({
      clear: false,
      keep: true,
    })
    expect(rows.map((row) => row.type)).toEqual([...rows.map((row) => row.type)].sort())
  })

  it('makes one exclusive predicate per named action and one for the rest', () => {
    const plans = lookupPlans(
      resourceRules(
        [],
        [
          rule({
            resource_type: 'cdr_visit',
            lookup: 'cdr_patient',
            when_action: 'cdr_visit.list',
          }),
          rule({ resource_type: 'cdr_visit', lookup: 'ignored', when_action: 'cdr_visit.list' }),
          rule({ resource_type: 'cdr_visit', lookup: 'org', else_lookup: 'user' }),
          rule({ resource_type: 'authorization', lookup: 'user' }),
          rule({ resource_type: 'only_named', lookup: 'org', when_action: 'a' }),
        ],
      ),
    )
    const named = plans.find((plan) => plan.lookup === 'cdr_patient')
    expect(named?.match.params).toEqual(['cdr_visit', 'cdr_visit.list'])
    expect(plans.some((plan) => plan.lookup === 'ignored')).toBe(false)
    const rest = plans.find((plan) => plan.lookup === 'org' && plan.elseLookup === 'user')
    expect(rest?.match.sql).toContain('NOT IN (?)')
    expect(rest?.match.params).toEqual(['cdr_visit', 'cdr_visit.list'])
    const plain = plans.find((plan) => plan.lookup === 'user')
    expect(plain?.match.sql).not.toContain('NOT IN')
    expect(plans.filter((plan) => plan.match.params[0] === 'only_named')).toHaveLength(1)
  })
})
