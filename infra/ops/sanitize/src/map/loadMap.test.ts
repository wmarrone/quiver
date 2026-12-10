import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadMap, loadMapBytes } from './loadMap.js'

function fixture(generalizeLine: string): string {
  const extra = generalizeLine === '' ? '' : `\n    ${generalizeLine}`
  return `
map_version: 1
entries:
  - table: cdr_patient
    class: phi
    action: keep
    semantic_role: quasi_identifier
    identifies: patient
    notes: table class
  - table: cdr_patient
    column: date_of_birth
    action: keep
    semantic_role: quasi_identifier
    identifies: patient
    notes: date of birth${extra}
`
}

function nameFixture(action: string, extra: string): string {
  const line = extra === '' ? '' : `\n    ${extra}`
  return `
map_version: 1
entries:
  - table: cdr_patient
    class: phi
    action: keep
    semantic_role: direct_identifier
    identifies: patient
    notes: table class
  - table: cdr_patient
    column: given_name
    action: ${action}
    semantic_role: direct_identifier
    identifies: patient
    notes: person name${line}
`
}

const mapPath = fileURLToPath(new URL('../../classification-map.yaml', import.meta.url))

describe('loadMap', () => {
  it('loads map v23 with a format on every scrub_fake entry (QVR-19-AC28)', () => {
    const loaded = loadMap(mapPath)
    expect(loaded.map.map_version).toBe(23)
    const tables = new Set(loaded.map.entries.map((entry) => entry.table))
    expect(tables.has('staff_profile')).toBe(true)
    expect(tables.has('staff_license')).toBe(true)
    expect(tables.has('questionnaire_attestation')).toBe(true)
    expect(tables.has('cdr_visit_window_tick_lease')).toBe(true)
    expect(tables.has('cdr_intake_form_assignment')).toBe(true)
    expect(tables.has('cdr_intake_mapping_version')).toBe(true)
    expect(tables.has('cdr_intake_drift_event')).toBe(true)
    expect(tables.has('cdr_intake_snapshot')).toBe(true)
    expect(tables.has('cdr_intake_snapshot_link')).toBe(true)
    expect(tables.has('cdr_intake_sync_state')).toBe(true)
    expect(tables.has('cdr_intake_visit_day_lease')).toBe(true)
    expect(tables.has('attestation_review')).toBe(false)
    const rules = loaded.map.audit_resource_id ?? []
    expect(rules.map(({ notes: _notes, ...rule }) => rule)).toEqual([
      { resource_type: 'platform_setting', action: 'keep' },
      { when_value: 'zero', action: 'keep' },
      { resource_type: 'authorization', action: 'lookup', lookup: 'user' },
      { resource_type: 'financial_dashboard_worklist', action: 'lookup', lookup: 'org' },
      { resource_type: 'financial_dashboard_ledger', action: 'lookup', lookup: 'org' },
      { resource_type: 'financial_dashboard_opportunity_visits', action: 'lookup', lookup: 'org' },
      { resource_type: 'cdr_scheduled_harvest', action: 'lookup', lookup: 'org' },
      {
        resource_type: 'marketing_support_list_download',
        action: 'lookup',
        lookup: 'marketing_support_list_download_grant',
      },
      { resource_type: 'cdr_patient_device', action: 'lookup', lookup: 'cdr_patient' },
      {
        resource_type: 'scheduled_work_item',
        action: 'lookup',
        lookup: 'scheduled_work_item',
        else_lookup: 'org',
      },
      {
        resource_type: 'cdr_visit',
        when_action: 'cdr_visit.list',
        action: 'lookup',
        lookup: 'cdr_patient',
      },
      {
        resource_type: 'noah_es_connection',
        action: 'lookup',
        lookup: 'noah_es_connection',
        else_lookup: 'org',
      },
      {
        resource_type: 'cdr_intake_form_assignment',
        action: 'lookup',
        lookup: 'cdr_intake_form_assignment',
        else_lookup: 'org',
      },
    ])
    const cited: Record<string, readonly string[]> = {
      zero: ['marketingSupportListController.ts:176'],
      authorization: ['resolveNonclinicalScope.ts:218'],
      financial_dashboard_worklist: ['financialDashboardController.ts:158'],
      financial_dashboard_ledger: ['financialDashboardController.ts:220'],
      financial_dashboard_opportunity_visits: ['financialDashboardController.ts:265'],
      cdr_scheduled_harvest: ['scheduledHarvestJob.ts:238'],
      marketing_support_list_download: ['marketingGuestHandlers.ts:193'],
      cdr_patient_device: ['cdrPatientController.ts:583'],
      scheduled_work_item: ['scheduledWorkHandlers.ts:50', 'scheduledWorkQueue.ts:325'],
      cdr_visit: ['cdrPatientController.ts:481', 'CdrHarvestService.ts:2292'],
      noah_es_connection: ['noahEsConnectionService.ts:234', 'noahEsConnectionService.ts:220'],
    }
    for (const rule of rules) {
      const key = rule.when_value === 'zero' ? 'zero' : rule.resource_type
      for (const file of (key === undefined ? undefined : cited[key]) ?? []) {
        expect(rule.notes, key).toContain(file)
      }
    }
    const fakes = loaded.map.entries.filter((entry) => entry.action === 'scrub_fake')
    expect(fakes).toHaveLength(134)
    for (const entry of fakes) expect(entry.fake_format).toBeTruthy()
  })

  it('exposes generalize on date of birth and drops it when the field is removed (QVR-19-AC11)', () => {
    const loaded = loadMap(mapPath)
    const dob = loaded.map.entries.find(
      (entry) => entry.table === 'cdr_patient' && entry.column === 'date_of_birth',
    )
    expect(dob?.generalize).toBe('dob_month_cap90')
    expect(dob?.action).toBe('keep')
    const withField = loadMapBytes(Buffer.from(fixture('generalize: dob_month_cap90')))
    const without = loadMapBytes(Buffer.from(fixture('')))
    const withDob = withField.map.entries.find((entry) => entry.column === 'date_of_birth')
    const withoutDob = without.map.entries.find((entry) => entry.column === 'date_of_birth')
    expect(withDob?.generalize).toBe('dob_month_cap90')
    expect(withoutDob?.generalize).toBeUndefined()
  })

  it('changes the loaded action for given_name only after the YAML flip (QVR-19-AC4)', () => {
    const before = loadMap(mapPath).map.entries.find(
      (entry) => entry.table === 'cdr_patient' && entry.column === 'given_name',
    )
    expect(before?.action).toBe('scrub_fake')
    const scrubbed = loadMapBytes(Buffer.from(nameFixture('scrub_fake', 'fake_format: name_part')))
    const kept = loadMapBytes(Buffer.from(nameFixture('keep', '')))
    const scrubbedName = scrubbed.map.entries.find((entry) => entry.column === 'given_name')
    const keptName = kept.map.entries.find((entry) => entry.column === 'given_name')
    expect(scrubbedName?.action).toBe('scrub_fake')
    expect(keptName?.action).toBe('keep')
  })

  it('requires a reason for an orphan limit and has no root orphan list', () => {
    const limited = `
map_version: 1
entries:
  - table: audit_log
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: table class
  - table: audit_log
    column: resource_id
    action: structural_remap
    semantic_role: operational_metadata
    identifies: none
    notes: orphan limit
    remap_format: resource_id
    orphan_policy: clear
    orphan_limit: 2
`
    expect(() => loadMapBytes(Buffer.from(limited))).toThrow(/orphan_limit needs a reason/)
    const reasoned = limited.replace(
      'orphan_limit: 2',
      'orphan_limit: 2\n    reason: counted on the restored copy',
    )
    expect(loadMapBytes(Buffer.from(reasoned)).map.entries[1]?.reason).toBe(
      'counted on the restored copy',
    )
    expect(() =>
      loadMapBytes(Buffer.from(`orphan_policy:\n  - table: audit_log\n${limited}`)),
    ).toThrow(/orphan_policy/)
  })

  it('rejects an unknown fake_format before any AWS call', () => {
    const yaml = `
map_version: 1
entries:
  - table: cdr_patient
    column: email
    action: scrub_fake
    semantic_role: direct_identifier
    identifies: patient
    notes: bad format
    fake_format: email2
`
    expect(() => loadMapBytes(Buffer.from(yaml))).toThrow()
  })
})
