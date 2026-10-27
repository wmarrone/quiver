import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFINITIONS, type DefinitionId } from '../catalog'
import { DELIVERED_DAY, ISSUED_AT, NOT_YET_REFLECTED, RETURNED_AT } from '../clocks'
import { FINANCIAL_PAGE_IDS, VCP_PAGE_IDS } from '../surfaces'
import { DEFINITION_ENTRY_KEYS, DEFINITION_OWNER } from '../schema'

const repoRoot = resolve(__dirname, '../../../..')
const packageSrc = resolve(__dirname, '..')

function sourceFiles(dir: string): string[] {
  const files: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === '__tests__') continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) files.push(...sourceFiles(path))
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) files.push(path)
  }
  return files
}

describe('definition schema', () => {
  it('gives every entry exactly the registry keys', () => {
    const expected = [...DEFINITION_ENTRY_KEYS].sort()
    for (const item of DEFINITIONS) {
      expect(Object.keys(item).sort(), item.id).toEqual(expected)
      expect(item.owner).toBe(DEFINITION_OWNER)
      expect(item.effectiveDate).toBe('2026-10-21')
      expect(item.version).toBe(1)
    }
  })

  it('uses stable slugs and descriptive text', () => {
    const ids = DEFINITIONS.map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const item of DEFINITIONS) {
      expect(item.id, item.id).toMatch(/^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/)
      expect(item.id, item.id).not.toMatch(/^\d+$/)
      expect(item.plainLanguage.trim().length, item.id).toBeGreaterThan(0)
      const imperative = /^(use|set|choose|test|try|raise|lower|keep|pick|do|don't|must|shall)\b/i
      for (const sentence of item.plainLanguage.split(/[.!?]+/)) {
        expect(sentence.trim(), item.id).not.toMatch(imperative)
      }
      expect(item.plainLanguage, item.id).not.toMatch(
        /usually|typically|recommended|lower is better|higher is better/i,
      )
    }
  })

  it('keeps rule, datapoint, and KPI id prefixes', () => {
    const kpiPrefixes = ['vcp.', 'financial.']
    for (const item of DEFINITIONS) {
      if (item.kind === 'rule') expect(item.id, item.id).toMatch(/^rule\./)
      if (item.kind === 'datapoint') expect(item.id, item.id).toMatch(/^datapoint\./)
      if (item.kind === 'kpi') {
        expect(
          kpiPrefixes.some((prefix) => item.id.startsWith(prefix)),
          item.id,
        ).toBe(true)
      }
    }
  })

  it('allows an empty field list only for a KPI calculated from other KPIs', () => {
    const byId = new Map(DEFINITIONS.map((item) => [item.id, item]))
    const calculated = DEFINITIONS.filter((item) => item.kind === 'kpi' && item.fields.length === 0)
    expect(calculated.map((item) => item.id)).toEqual(['financial.net-delivered'])
    for (const item of calculated) {
      expect(item.inputs.length, item.id).toBeGreaterThan(0)
      for (const input of item.inputs) {
        const source = byId.get(input)
        expect(source?.kind, `${item.id} -> ${input}`).toBe('kpi')
        expect(source?.fields.length, input).toBeGreaterThan(0)
      }
    }
  })

  it('rejects secret-shaped text in the registry source and generated docs', () => {
    const patterns: Array<[string, RegExp]> = [
      ['secret', /AKIA[0-9A-Z]{16}|-----BEGIN|api[_-]?key\s*[:=]|password\s*[:=]/i],
      ['arn', /arn:aws:/i],
      ['account id', /\b\d{12}\b/],
      ['uuid', /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i],
      ['email', /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i],
      ['url', /https?:\/\/|localhost|\.internal\b|amazonaws\.com/i],
      ['digit run', /\d{6,}/],
    ]
    const texts: Array<[string, string]> = sourceFiles(packageSrc).map((file) => [
      relative(repoRoot, file),
      readFileSync(file, 'utf8'),
    ])
    const metric = readFileSync(resolve(repoRoot, 'docs/metric-definitions.md'), 'utf8')
    texts.push(['docs/metric-definitions.md', metric])
    for (const relativePath of [
      'docs/vcp-planner-data-and-attribution.md',
      'docs/financial-month-to-date-architecture.md',
    ]) {
      const page = readFileSync(resolve(repoRoot, relativePath), 'utf8')
      const start = page.indexOf('<!-- definition-registry:start -->')
      const end = page.indexOf('<!-- definition-registry:end -->')
      texts.push([
        `${relativePath} registry`,
        start >= 0 && end > start ? page.slice(start, end) : page,
      ])
    }
    const hits: string[] = []
    for (const [label, text] of texts) {
      for (const [name, pattern] of patterns) {
        if (pattern.test(text)) hits.push(`${label} ${name}`)
      }
      for (const match of text.matchAll(/(?<![\w.@])@(?!link\b)[A-Za-z0-9._-]+(?![\w./])/g)) {
        if (match[0] !== '@mark-arrowaud') hits.push(`${label} handle ${match[0]}`)
      }
    }
    expect(hits).toEqual([])
  })

  it('pins the provisional set', () => {
    const provisional = DEFINITIONS.filter(
      (item) => item.reviewStatus === 'provisional-pending-sme',
    )
      .map((item) => item.id)
      .sort()
    expect(provisional).toEqual(
      [
        'datapoint.close-reversal',
        'datapoint.delivered-revenue',
        'datapoint.haid-delivered',
        'datapoint.haid-sale',
        'datapoint.hearing-aid-device-date',
        'datapoint.new-patient',
        'datapoint.price-concession',
        'datapoint.repurchase-opportunity',
        'financial.delivered',
        'financial.delivered-unverified',
        'rule.first-test-tie-break',
        'rule.new-patient-membership',
        'rule.price-concession-types',
        'rule.repurchase-opportunity',
        'rule.tested-not-sold',
        'vcp.atp',
        'vcp.avail-new',
        'vcp.booked-private-sold-tpa',
        'vcp.booked-tpa-sold-private',
        'vcp.close-rate',
        'vcp.ha-units',
        'vcp.new-patients',
        'vcp.opportunistic-closed',
        'vcp.opportunistic-share',
        'vcp.patient-opportunity',
        'vcp.private-atp',
        'vcp.repurchase-opportunity',
        'vcp.repurchase-rate',
        'vcp.repurchase-rate-monthly',
        'vcp.revenue-cents',
        'vcp.revenue-dollars',
        'vcp.revenue-per-hour',
        'vcp.tested-not-sold-count',
        'vcp.tpa-add-on',
        'vcp.tpa-fit-fee',
        'vcp.tpa-fit-rate',
        'vcp.tpa-new',
        'vcp.tpa-unit-percent',
        'vcp.tpa-units',
      ].sort(),
    )
  })

  it('pins the entries whose reported numbers still follow the old rule', () => {
    const pending = DEFINITIONS.filter((item) => item.plainLanguage.includes(NOT_YET_REFLECTED))
    expect(pending.map((item) => item.id).sort()).toEqual(
      [
        'datapoint.close-reversal',
        'datapoint.delivered-revenue',
        'datapoint.haid-delivered',
        'datapoint.haid-sale',
        'datapoint.hearing-aid-device-date',
        'datapoint.price-concession',
        'datapoint.repurchase-opportunity',
        'financial.delivered',
        'financial.delivered-unverified',
        'rule.price-concession-types',
        'rule.repurchase-opportunity',
        'rule.tested-not-sold',
        'vcp.atp',
        'vcp.avail-new',
        'vcp.booked-private-sold-tpa',
        'vcp.booked-tpa-sold-private',
        'vcp.close-rate',
        'vcp.ha-units',
        'vcp.opportunistic-closed',
        'vcp.opportunistic-share',
        'vcp.patient-opportunity',
        'vcp.private-atp',
        'vcp.repurchase-opportunity',
        'vcp.repurchase-rate',
        'vcp.repurchase-rate-monthly',
        'vcp.revenue-cents',
        'vcp.revenue-dollars',
        'vcp.revenue-per-hour',
        'vcp.tested-not-sold-count',
        'vcp.tpa-add-on',
        'vcp.tpa-fit-fee',
        'vcp.tpa-fit-rate',
        'vcp.tpa-unit-percent',
        'vcp.tpa-units',
      ].sort(),
    )
    for (const item of pending) {
      expect(item.reviewStatus, item.id).toBe('provisional-pending-sme')
    }
  })

  it('places every id on a generated page', () => {
    const placed = new Set<string>([...VCP_PAGE_IDS, ...FINANCIAL_PAGE_IDS])
    const missing = DEFINITIONS.filter((item) => !placed.has(item.id)).map((item) => item.id)
    expect(missing.sort()).toEqual([
      'datapoint.hearing-aid-device-date',
      'rule.hearing-aid-not-returned',
    ])
    expect(VCP_PAGE_IDS).not.toContain('datapoint.payment')
    expect(VCP_PAGE_IDS).not.toContain('datapoint.adjustment')
    for (const id of [
      'rule.countable-invoice',
      'rule.active-line',
      'rule.excluded-invoice-statuses',
    ]) {
      expect(FINANCIAL_PAGE_IDS).toContain(id)
    }
  })
})

const knownId: DefinitionId = 'vcp.close-rate'
void knownId

// @ts-expect-error unknown definition id
const unknownDefinitionId: DefinitionId = 'not-a-definition'
void unknownDefinitionId

describe('definition graph', () => {
  const byId = new Map<string, (typeof DEFINITIONS)[number]>(
    DEFINITIONS.map((item) => [item.id, item]),
  )

  it('points every input at an entry and has no cycles', () => {
    for (const item of DEFINITIONS) {
      for (const input of item.inputs) {
        expect(byId.has(input), `${item.id} -> ${input}`).toBe(true)
      }
    }
    const visiting = new Set<string>()
    const visited = new Set<string>()
    const walk = (id: string): void => {
      if (visited.has(id)) return
      expect(visiting.has(id), id).toBe(false)
      visiting.add(id)
      for (const input of byId.get(id)?.inputs ?? []) walk(input)
      visiting.delete(id)
      visited.add(id)
    }
    for (const item of DEFINITIONS) walk(item.id)
  })

  function reaches(id: string, target: string): boolean {
    const seen = new Set<string>()
    const stack = [id]
    while (stack.length > 0) {
      const current = stack.pop()
      if (current == null || seen.has(current)) continue
      seen.add(current)
      if (current === target && current !== id) return true
      stack.push(...(byId.get(current)?.inputs ?? []))
    }
    return false
  }

  const DELIVERED_DATAPOINTS = ['datapoint.delivered-revenue', 'datapoint.haid-delivered'] as const
  const PLANNER_MONEY_AND_UNITS = [
    'vcp.revenue-cents',
    'vcp.revenue-dollars',
    'vcp.revenue-per-hour',
    'vcp.atp',
    'vcp.private-atp',
    'vcp.tpa-fit-fee',
    'vcp.tpa-add-on',
    'vcp.ha-units',
    'vcp.tpa-units',
    'vcp.tpa-unit-percent',
  ] as const
  const CLOSE_WINDOW = [
    'vcp.close-rate',
    'vcp.tested-not-sold-count',
    'vcp.repurchase-rate',
    'vcp.repurchase-rate-monthly',
    'vcp.tpa-fit-rate',
    'vcp.booked-tpa-sold-private',
    'vcp.booked-private-sold-tpa',
    'vcp.opportunistic-closed',
  ] as const

  it('keeps planner money and units on delivery, and Invoiced on the service date', () => {
    for (const id of PLANNER_MONEY_AND_UNITS) {
      expect(
        DELIVERED_DATAPOINTS.some((target) => reaches(id, target)),
        id,
      ).toBe(true)
      expect(reaches(id, 'datapoint.revenue'), id).toBe(false)
    }
    for (const id of ['financial.invoiced', 'financial.upcoming-invoiced'] as const) {
      expect(reaches(id, 'datapoint.revenue'), id).toBe(true)
      for (const target of DELIVERED_DATAPOINTS) {
        expect(reaches(id, target), `${id} -> ${target}`).toBe(false)
      }
    }
  })

  it('shares one Delivered bucket date across the card and planner revenue', () => {
    for (const id of ['financial.delivered', 'datapoint.delivered-revenue', 'vcp.revenue-cents']) {
      expect(byId.get(id)?.bucketDate, id).toBe(DELIVERED_DAY)
    }
  })

  it('keeps the 90-day sale decision on the service date', () => {
    expect(byId.get('datapoint.haid-sale')?.bucketDate).toBe(ISSUED_AT)
    for (const id of CLOSE_WINDOW) {
      for (const target of DELIVERED_DATAPOINTS) {
        expect(reaches(id, target), `${id} -> ${target}`).toBe(false)
      }
    }
  })

  it('keeps a pending sentence on every return and repurchase consumer', () => {
    const missed = DEFINITIONS.filter(
      (item) =>
        (reaches(item.id, 'datapoint.close-reversal') ||
          reaches(item.id, 'rule.repurchase-opportunity')) &&
        !item.plainLanguage.includes(NOT_YET_REFLECTED),
    ).map((item) => item.id)
    expect(missed).toEqual([])
  })

  it('counts a close reversal in the return month and leaves the sale on the service date', () => {
    expect(byId.get('datapoint.close-reversal')?.bucketDate).toBe(RETURNED_AT)
    expect(byId.get('datapoint.haid-sale')?.bucketDate).toBe(ISSUED_AT)
    const minutesNotReversed = [
      'vcp.minutes-new-helped',
      'vcp.minutes-new-not-helped',
      'vcp.minutes-tpa-helped',
    ]
    const missed: string[] = []
    for (const item of DEFINITIONS) {
      if (item.kind !== 'kpi' || !reaches(item.id, 'datapoint.haid-sale')) continue
      const reversed = reaches(item.id, 'datapoint.close-reversal')
      if (minutesNotReversed.includes(item.id)) {
        if (reversed) missed.push(item.id)
      } else if (!reversed) {
        missed.push(item.id)
      }
    }
    expect(missed).toEqual([])
  })

  it('nets planner revenue and fees for price concessions, and leaves Invoiced and Delivered gross', () => {
    for (const id of [
      'vcp.revenue-cents',
      'vcp.revenue-dollars',
      'vcp.revenue-per-hour',
      'vcp.atp',
      'vcp.private-atp',
      'vcp.tpa-fit-fee',
      'vcp.tpa-add-on',
    ]) {
      expect(reaches(id, 'datapoint.price-concession'), id).toBe(true)
    }
    for (const id of ['financial.invoiced', 'financial.delivered'] as const) {
      expect(reaches(id, 'datapoint.price-concession'), id).toBe(false)
    }
  })

  it('traces every KPI to a datapoint or a rule', () => {
    for (const item of DEFINITIONS.filter((entry) => entry.kind === 'kpi')) {
      const seen = new Set<string>()
      const stack: string[] = [...item.inputs]
      let reached = false
      while (stack.length > 0) {
        const id = stack.pop()
        if (id == null || seen.has(id)) continue
        seen.add(id)
        const next = byId.get(id)
        if (next?.kind === 'datapoint' || next?.kind === 'rule') reached = true
        stack.push(...(next?.inputs ?? []))
      }
      expect(reached, item.id).toBe(true)
    }
  })
})

describe('import boundary', () => {
  it('keeps the registry free of database, env, and filesystem imports', () => {
    const forbidden = /typeorm|DataSource|process\.env|node:fs|from 'fs'/
    const hits: string[] = []
    for (const file of sourceFiles(packageSrc)) {
      const text = readFileSync(file, 'utf8')
      if (forbidden.test(text)) hits.push(relative(repoRoot, file))
    }
    expect(hits).toEqual([])
  })

  it('requires each named dependent to import the symbol that carries the rule', () => {
    const misses: string[] = []
    for (const item of DEFINITIONS) {
      const carriers = RULE_CARRIERS[item.id]
      if (item.dependents.length === 0) continue
      expect(carriers, item.id).toBeDefined()
      for (const dependent of item.dependents) {
        const file = join(repoRoot, dependent)
        const text = readFileSync(file, 'utf8')
        const ok = carriers?.some((carrier) => carries(text, carrier)) ?? false
        if (!ok) misses.push(`${item.id} ${dependent}`)
      }
    }
    expect(misses).toEqual([])
  })
})

type Carrier = {
  from?: '@quiver/definitions' | '@quiver/types'
  name: string
  /** The file that defines the symbol satisfies the check without importing it. */
  allowDefinition?: boolean
}

const RULE_CARRIERS: Record<string, readonly Carrier[]> = {
  'rule.excluded-invoice-statuses': [
    { from: '@quiver/definitions', name: 'EXCLUDED_INVOICE_STATUSES' },
    { from: '@quiver/definitions', name: 'countableInvoiceSql' },
  ],
  'rule.countable-invoice': [{ from: '@quiver/definitions', name: 'countableInvoiceSql' }],
  'rule.active-line': [{ from: '@quiver/definitions', name: 'activeLineSql' }],
  'rule.hearing-aid-line': [
    { from: '@quiver/definitions', name: 'haidLineSql' },
    { from: '@quiver/definitions', name: 'HEARING_AID_TYPE_CODE' },
  ],
  'rule.hearing-aid-not-returned': [{ name: 'notReturnedDevices', allowDefinition: true }],
  'rule.new-patient-sale-window': [
    { from: '@quiver/definitions', name: 'haidSaleWithinWindowJoinSql' },
    { from: '@quiver/definitions', name: 'withinNewPatientWindowSql' },
  ],
  'rule.testing-appointment': [
    { from: '@quiver/definitions', name: 'testingAppointmentTypeSql' },
    { name: 'upcomingOpportunityVisitsWhere' },
  ],
  'rule.first-test-tie-break': [{ name: 'firstQualifyingTestRankSql', allowDefinition: true }],
  'rule.tested-not-sold': [{ from: '@quiver/definitions', name: 'haidSaleWithinWindowJoinSql' }],
  'rule.new-patient-membership': [{ name: 'firstQualifyingTestRankSql', allowDefinition: true }],
  'rule.repurchase-opportunity': [
    { from: '@quiver/definitions', name: 'haidSaleWithinWindowJoinSql' },
    { name: 'patientIdsInRepurchaseCohortForEvents', allowDefinition: true },
  ],
  'rule.upcoming-opportunity-visit': [
    { from: '@quiver/definitions', name: 'testingAppointmentTypeSql' },
    { name: 'upcomingOpportunityVisitsWhere' },
  ],
  'rule.billing-queue-statuses': [
    { from: '@quiver/types', name: 'FINANCIAL_BILLING_QUEUE_STATUSES' },
  ],
  'rule.stuck-visit-statuses': [{ from: '@quiver/types', name: 'FINANCIAL_STUCK_VISIT_STATUSES' }],
  'rule.kept-visit-statuses': [{ name: 'HEARING_TEST_VISIT_STATUSES', allowDefinition: true }],
  'rule.device-product-types': [{ from: '@quiver/definitions', name: 'DEVICE_TYPE_CODES' }],
  'rule.serial-product-types': [{ from: '@quiver/definitions', name: 'SERIAL_TYPE_CODES' }],
  'rule.unattributed-location': [{ name: 'UNATTRIBUTED_LOCATION_ID' }],
  'rule.nonclinical-unit-grants': [{ from: '@quiver/definitions', name: 'definitionById' }],
}

function importedNames(text: string, from: string | undefined): Set<string> {
  const names = new Set<string>()
  const pattern = /import\s+(?:type\s+)?\{([\s\S]*?)\}\s+from\s+['"]([^'"]+)['"]/g
  for (const match of text.matchAll(pattern)) {
    if (from != null && match[2] !== from) continue
    for (const part of (match[1] ?? '').split(',')) {
      const name = part
        .trim()
        .replace(/^type\s+/, '')
        .split(/\s+as\s+/)[0]
        ?.trim()
      if (name) names.add(name)
    }
  }
  return names
}

function namesTheCarrier(text: string, carrier: Carrier): boolean {
  if (importedNames(text, carrier.from).has(carrier.name)) return true
  const reexport = new RegExp(
    `export\\s+\\{[\\s\\S]*?\\b${carrier.name}\\b[\\s\\S]*?\\}\\s+from\\s+['"][^'"]+['"]`,
  )
  return reexport.test(text)
}

function carries(text: string, carrier: Carrier): boolean {
  if (carrier.name === 'definitionById') {
    return (
      importedNames(text, carrier.from).has('definitionById') &&
      text.includes("definitionById('rule.nonclinical-unit-grants')")
    )
  }
  if (namesTheCarrier(text, carrier)) return true
  if (carrier.allowDefinition) {
    const defined = new RegExp(
      `(?:export\\s+)?(?:async\\s+)?function\\s+${carrier.name}\\b|export\\s+const\\s+${carrier.name}\\b`,
    )
    if (defined.test(text)) return true
  }
  return false
}
