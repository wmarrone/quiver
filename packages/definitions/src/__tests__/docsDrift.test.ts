import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import prettier from 'prettier'
import { describe, expect, it } from 'vitest'
import { DEFINITIONS } from '../catalog'
import {
  financialDocEntries,
  REGISTRY_END,
  REGISTRY_START,
  renderMarkerSection,
  renderMetricDefinitionsMarkdown,
  vcpDocEntries,
} from '../docsText'

const repoRoot = resolve(__dirname, '../../../..')

async function formatted(path: string, text: string): Promise<string> {
  const config = await prettier.resolveConfig(path)
  return prettier.format(text, { ...config, parser: 'markdown' })
}

function registryRegion(text: string): string {
  const start = text.indexOf(REGISTRY_START)
  const end = text.indexOf(REGISTRY_END)
  expect(start).toBeGreaterThanOrEqual(0)
  expect(end).toBeGreaterThan(start)
  return text
    .slice(start + REGISTRY_START.length, end)
    .replace(/^\n/, '')
    .replace(/\s*$/, '')
}

describe('generated definition docs', () => {
  // Prettier plus the Tailwind plugin is well under a second locally and
  // crosses the 5s default when turbo runs the rest of the suite on CI.
  it('matches the registry catalog', async () => {
    const metricPath = resolve(repoRoot, 'docs/metric-definitions.md')
    const committed = readFileSync(metricPath, 'utf8')
    const expected = await formatted(
      metricPath,
      `${renderMetricDefinitionsMarkdown(DEFINITIONS)}\n`,
    )
    expect(committed).toBe(expected)
    expect(committed).not.toMatch(/AGENTS\.md|planning\/|\.cursor\//)
  }, 20_000)

  it('keeps each marker region equal to that page’s entries', async () => {
    const pages = [
      {
        relativePath: 'docs/vcp-planner-data-and-attribution.md',
        entries: vcpDocEntries(DEFINITIONS),
      },
      {
        relativePath: 'docs/financial-month-to-date-architecture.md',
        entries: financialDocEntries(DEFINITIONS),
      },
    ]
    for (const page of pages) {
      const path = resolve(repoRoot, page.relativePath)
      const text = readFileSync(path, 'utf8')
      if (page.relativePath.includes('vcp-planner')) {
        expect(text).toContain('### Booked and billed channel')
      }
      const wrapped = await formatted(
        path,
        `${REGISTRY_START}\n${renderMarkerSection(page.entries)}${REGISTRY_END}\n`,
      )
      expect(registryRegion(text), page.relativePath).toBe(registryRegion(wrapped))
      expect(page.entries.length, page.relativePath).toBeGreaterThan(0)
    }
  }, 20_000)
})
