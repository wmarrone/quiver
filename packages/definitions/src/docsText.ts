import { DATE_READING } from './clocks.js'
import { REMOVED_DEFINITION_IDS } from './removedDefinitionIds.js'
import type { DefinitionEntry } from './schema.js'
import { FINANCIAL_PAGE_IDS, VCP_PAGE_IDS } from './surfaces.js'

export const REGISTRY_START = '<!-- definition-registry:start -->'
export const REGISTRY_END = '<!-- definition-registry:end -->'

const VCP_PAGE_ID_SET = new Set<string>(VCP_PAGE_IDS)
const FINANCIAL_PAGE_ID_SET = new Set<string>(FINANCIAL_PAGE_IDS)

export function vcpDocEntries(entries: readonly DefinitionEntry[]): DefinitionEntry[] {
  return entries.filter((item) => VCP_PAGE_ID_SET.has(item.id))
}

export function financialDocEntries(entries: readonly DefinitionEntry[]): DefinitionEntry[] {
  return entries.filter((item) => FINANCIAL_PAGE_ID_SET.has(item.id))
}

export function markerBlock(item: DefinitionEntry): string {
  return [
    `<!-- definition: ${item.id} -->`,
    '',
    item.plainLanguage,
    '',
    `Bucket date: ${item.bucketDate}. Completion clock: ${item.completionClock}. Grain: ${item.grain}.`,
    '',
    `<!-- /definition: ${item.id} -->`,
  ].join('\n')
}

export function renderMarkerSection(entries: readonly DefinitionEntry[]): string {
  const blocks = entries.map((item) => `### ${item.label} (\`${item.id}\`)\n\n${markerBlock(item)}`)
  return ['## Registry entries', '', DATE_READING, '', blocks.join('\n\n'), ''].join('\n')
}

function formatSourcesLine(item: DefinitionEntry): string {
  if (item.sources.length === 0) {
    return item.inputs.length > 0 ? 'derived from inputs' : 'none'
  }
  return item.sources
    .map((s) => {
      const origin = s.origin === 'suno' ? 'Suno' : s.origin === 'noah' ? 'NOAH' : 'Quiver config'
      const ref =
        s.feedKind != null && s.csvColumns != null && s.csvColumns.length > 0
          ? ` (${s.feedKind}: ${s.csvColumns.join(', ')})`
          : s.csvColumns != null && s.csvColumns.length > 0
            ? ` (${s.csvColumns.join(', ')})`
            : s.apiFields != null && s.apiFields.length > 0
              ? ` (${s.apiFields.join(', ')})`
              : ''
      return `${origin} [${s.channel}]: ${s.area} · ${s.label}${ref}`
    })
    .join('; ')
}

export function renderMetricDefinitionsMarkdown(entries: readonly DefinitionEntry[]): string {
  const sections = (['rule', 'datapoint', 'kpi'] as const).map((kind) => {
    const rows = entries.filter((item) => item.kind === kind)
    const body = rows
      .map((item) =>
        [
          `## ${item.label} (\`${item.id}\`)`,
          '',
          `- Id: \`${item.id}\``,
          `- Kind: ${item.kind}`,
          `- Unit: ${item.unit}`,
          `- Axis: ${item.axis}`,
          `- Grain: ${item.grain}`,
          `- Bucket date: ${item.bucketDate}`,
          `- Completion clock: ${item.completionClock}`,
          `- Review: ${item.reviewStatus}`,
          `- Inputs: ${item.inputs.length === 0 ? 'none' : item.inputs.join(', ')}`,
          `- Sources: ${formatSourcesLine(item)}`,
          '',
          item.plainLanguage,
          '',
        ].join('\n'),
      )
      .join('\n')
    return `# ${kind === 'kpi' ? 'KPIs' : kind === 'datapoint' ? 'Datapoints' : 'Rules'}\n\n${body}`
  })
  const removed = REMOVED_DEFINITION_IDS.map((item) => {
    const instead = item.replacement == null ? 'removed' : `replaced by \`${item.replacement}\``
    return `- \`${item.id}\` (${item.oldLabel}), removed in version ${item.removedInVersion}, ${instead}.`
  }).join('\n')
  return [
    '# Metric definitions',
    '',
    'This page is generated from the definition registry. It is the catalog of KPIs, datapoints, and rules that the planner, the financial dashboards, and marketing hearing-aid checks share. The same catalog is on the Metric definitions screen and in the assistant tools.',
    '',
    DATE_READING,
    '',
    '# Removed ids',
    '',
    'These ids are gone. A request for one fails closed. There is no alias.',
    '',
    removed,
    '',
    sections.join('\n'),
  ].join('\n')
}
