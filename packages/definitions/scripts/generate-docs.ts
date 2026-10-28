import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import prettier from 'prettier'
import { DEFINITIONS } from '../src/catalog.ts'
import {
  financialDocEntries,
  REGISTRY_END,
  REGISTRY_START,
  renderMarkerSection,
  renderMetricDefinitionsMarkdown,
  vcpDocEntries,
} from '../src/docsText.ts'

const repoRoot = resolve(import.meta.dirname, '../../..')

async function formatMarkdown(path: string, text: string): Promise<string> {
  const config = await prettier.resolveConfig(path)
  return prettier.format(text, { ...config, parser: 'markdown' })
}

async function upsert(relativePath: string, section: string): Promise<void> {
  const path = resolve(repoRoot, relativePath)
  const block = `${REGISTRY_START}\n${section}${REGISTRY_END}\n`
  let text = readFileSync(path, 'utf8')
  const pattern = new RegExp(`${REGISTRY_START}[\\s\\S]*?${REGISTRY_END}\\n?`)
  if (pattern.test(text)) {
    text = text.replace(pattern, block)
  } else {
    if (!text.endsWith('\n')) text += '\n'
    text += `\n${block}`
  }
  writeFileSync(path, await formatMarkdown(path, text))
}

const metricPath = resolve(repoRoot, 'docs/metric-definitions.md')
writeFileSync(
  metricPath,
  await formatMarkdown(metricPath, `${renderMetricDefinitionsMarkdown(DEFINITIONS)}\n`),
)

await upsert(
  'docs/vcp-planner-data-and-attribution.md',
  renderMarkerSection(vcpDocEntries(DEFINITIONS)),
)
await upsert(
  'docs/financial-month-to-date-architecture.md',
  renderMarkerSection(financialDocEntries(DEFINITIONS)),
)
