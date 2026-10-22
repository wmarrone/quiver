import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { render, screen } from '@testing-library/react'
import { DEFINITIONS, definitionById, leverPlainLanguage } from '@quiver/definitions'
import { ARCHIMEDES_LEVER_DEFINITIONS } from '@quiver/types'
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
      'residual solve',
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
