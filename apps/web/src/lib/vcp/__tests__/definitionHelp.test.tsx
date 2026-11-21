import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { render, screen } from '@testing-library/react'
import { DEFINITIONS, definitionById, leverPlainLanguage } from '@quiver/definitions'
import {
  ARCHIMEDES_LEVER_DEFINITIONS,
  emptyAdjustmentBuckets,
  type VcpPlannerActualsResponse,
} from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { ArchimedesHelpPane } from '@/components/vcp/ArchimedesHelpPane'
import { buildArchimedesPlanningMetricHelp } from '@/lib/vcp/archimedesPlanningMetricHelp'
import { LEVER_COACHING } from '@/lib/vcp/leverCoaching'

const MIN_LITERAL_LENGTH = 24

const webSrc = resolve(__dirname, '../../..')

describe('definition help', () => {
  it('reads lever help and planning help from the registry', () => {
    for (const lever of ARCHIMEDES_LEVER_DEFINITIONS) {
      expect(leverPlainLanguage(lever.key).length).toBeGreaterThan(0)
    }
    expect(buildArchimedesPlanningMetricHelp('showRate')).toBe(
      definitionById('vcp.show-rate').plainLanguage,
    )
    expect(buildArchimedesPlanningMetricHelp('testApptScheduled')).toContain(
      definitionById('vcp.test-appt-scheduled').plainLanguage,
    )
    expect(buildArchimedesPlanningMetricHelp('existingSeenRateCalibration')).toBe(
      definitionById('vcp.existing-seen-rate').plainLanguage,
    )
    expect(buildArchimedesPlanningMetricHelp('existingSeenRateCalibration')).toContain(
      'does not clamp',
    )
  })

  it('does not keep a second copy of the registry labels', () => {
    const help = readFileSync(resolve(webSrc, 'components/financial/FinancialKpiHelp.tsx'), 'utf8')
    const pane = readFileSync(resolve(webSrc, 'components/vcp/ArchimedesHelpPane.tsx'), 'utf8')
    const levers = readFileSync(
      resolve(webSrc, '../../../packages/types/src/archimedes/levers.ts'),
      'utf8',
    )
    expect(help).toContain('definitionById')
    expect(help).not.toContain("summary: '")
    expect(pane).toContain('leverPlainLanguage')
    expect(pane).not.toContain('item.help')
    expect(levers).not.toContain('help:')
  })

  it('does not hard-code a registry label or definition in web source', () => {
    const needles = DEFINITIONS.flatMap((item) =>
      [item.label, item.plainLanguage].filter((text) => text.length >= MIN_LITERAL_LENGTH),
    )
    const hits: string[] = []
    for (const file of sourceFiles(webSrc)) {
      const text = readFileSync(file, 'utf8')
      for (const needle of needles) {
        if (text.includes(needle)) hits.push(`${relative(webSrc, file)}: ${needle.slice(0, 60)}`)
      }
    }
    expect(hits).toEqual([])
  })

  it('shows each lever definition and its coaching line in the help pane', () => {
    render(
      <MemoryRouter>
        <ArchimedesHelpPane open onOpenChange={() => undefined} />
      </MemoryRouter>,
    )
    for (const lever of ARCHIMEDES_LEVER_DEFINITIONS) {
      expect(screen.getByText(leverPlainLanguage(lever.key))).toBeInTheDocument()
      const coaching = LEVER_COACHING[lever.key]
      if (coaching != null) expect(screen.getByText(coaching)).toBeInTheDocument()
    }
    const links = screen.getAllByRole('link', { name: 'Full definition' })
    expect(links.some((link) => link.getAttribute('href') === '/definitions#vcp.close-rate')).toBe(
      true,
    )
  })

  it('shows every window bucket in dollars', () => {
    const buckets = emptyAdjustmentBuckets()
    const atp = {
      ...buckets,
      price_concession: 150,
      write_off: 250,
      negotiated_rate: 350,
      other: 450,
    }
    const privateAtp = {
      ...buckets,
      price_concession: 550,
      write_off: 650,
      negotiated_rate: 750,
      other: 850,
    }
    const tpaFit = {
      ...buckets,
      price_concession: 950,
      write_off: 1050,
      negotiated_rate: 1150,
      other: 1250,
    }
    const tpaAddl = {
      ...buckets,
      price_concession: 1350,
      write_off: 1450,
      negotiated_rate: 1550,
      other: 1650,
    }
    render(
      <MemoryRouter>
        <ArchimedesHelpPane
          open
          onOpenChange={() => undefined}
          actuals={
            {
              breakdowns: { atp, privateAtp, tpaFit, tpaAddl },
              revenueMonthlySeries: [
                {
                  adjustmentBuckets: {
                    price_concession: 100,
                    write_off: 200,
                    negotiated_rate: 300,
                    other: 400,
                  },
                },
              ],
            } as unknown as VcpPlannerActualsResponse
          }
        />
      </MemoryRouter>,
    )
    const text = screen.getByText(/Window adjustment buckets/).textContent ?? ''
    expect(text).toContain(
      'Revenue $1.00 concession, $2.00 write-off, $3.00 negotiated rate, $4.00 other.',
    )
    expect(text).toContain(
      'ATP $1.50 concession, $2.50 write-off, $3.50 negotiated rate, $4.50 other.',
    )
    expect(text).toContain(
      'Private ATP $5.50 concession, $6.50 write-off, $7.50 negotiated rate, $8.50 other.',
    )
    expect(text).toContain(
      'Fitting fee $9.50 concession, $10.50 write-off, $11.50 negotiated rate, $12.50 other.',
    )
    expect(text).toContain(
      'Add-on $13.50 concession, $14.50 write-off, $15.50 negotiated rate, $16.50 other.',
    )
    expect(text).not.toContain('in cents')
    expect(text).not.toContain('1050')
    expect(text).not.toContain('1650')
  })

  it('keeps coaching out of registry definitions', () => {
    const text = DEFINITIONS.map((item) => item.plainLanguage).join('\n')
    for (const coaching of Object.values(LEVER_COACHING)) {
      if (coaching != null) expect(text).not.toContain(coaching)
    }
  })
})

function sourceFiles(dir: string): string[] {
  const files: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '__tests__') continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) files.push(...sourceFiles(path))
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) files.push(path)
  }
  return files
}
