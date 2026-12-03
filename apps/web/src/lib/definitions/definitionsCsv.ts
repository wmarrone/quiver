import { downloadTextFile } from '@/components/import/parseTsv'
import {
  buildDefinitionGraph,
  focusMembershipsById,
  type DefinitionGraph,
} from '@quiver/definitions'
import type {
  DefinitionListItem,
  DefinitionSourceBinding,
  DefinitionsListResponse,
} from '@quiver/types'

export const DEFINITIONS_CSV_COLUMNS = [
  'id',
  'kind',
  'label',
  'reviewStatus',
  'surfaces',
  'unit',
  'axis',
  'grain',
  'bucketDate',
  'completionClock',
  'effectiveDate',
  'version',
  'domain',
  'kpiClass',
  'direction',
  'poolingKind',
  'inputs',
  'dependents',
  'downstreamKpiCount',
  'focusSets',
  'fields',
  'sources',
  'plainLanguage',
] as const

const FORMULA_LEAD = /^[ \t\r\n]*[=+\-@]/

function csvCell(value: string | number | null | undefined): string {
  let cell = value == null ? '' : String(value).normalize('NFKC')
  if (FORMULA_LEAD.test(cell)) {
    cell = `'${cell}`
  }
  if (/[",\r\n]/.test(cell)) {
    cell = `"${cell.replaceAll('"', '""')}"`
  }
  return cell
}

export function definitionsCsvFilename(definitionVersion: number): string {
  return `quiver-metric-definitions-v${definitionVersion}.csv`
}

function formatSourceBindingForCsv(binding: DefinitionSourceBinding): string {
  const originLabel =
    binding.origin === 'suno' ? 'Suno' : binding.origin === 'noah' ? 'NOAH' : 'Quiver config'
  const detailParts: string[] = []
  if (binding.feedKind != null && binding.csvColumns != null && binding.csvColumns.length > 0) {
    detailParts.push(`${binding.feedKind}: ${binding.csvColumns.join(', ')}`)
  } else if (binding.csvColumns != null && binding.csvColumns.length > 0) {
    detailParts.push(binding.csvColumns.join(', '))
  }
  if (binding.apiFields != null && binding.apiFields.length > 0) {
    detailParts.push(binding.apiFields.join(', '))
  }
  const detail = detailParts.length > 0 ? ` [${detailParts.join(' | ')}]` : ''
  return `${originLabel} (${binding.channel}): ${binding.area} / ${binding.label}${detail}`
}

/**
 * Serialize every definition in the response to an RFC 4180 UTF-8-BOM CSV,
 * regardless of any active map filters.
 */
export function definitionsToCsv(
  response: DefinitionsListResponse,
  graph?: DefinitionGraph<DefinitionListItem>,
): string {
  const resolvedGraph = graph ?? buildDefinitionGraph(response.items)
  const membershipsById = focusMembershipsById(response.focusSets, resolvedGraph.byId)
  const header = DEFINITIONS_CSV_COLUMNS.join(',')

  const rows = response.items.map((item) => {
    const dependents = resolvedGraph.directDependents(item.id).map((dep) => dep.id)
    const downstreamKpiCount = resolvedGraph.downstreamImpact(item.id).kpis.length
    const focusSetLabels = (membershipsById.get(item.id) ?? []).map(
      (m) => `${m.focusSetLabel} #${m.rank} ${m.itemLabel}`,
    )

    const values: Array<string | number | null | undefined> = [
      item.id,
      item.kind,
      item.label,
      item.reviewStatus,
      item.surfaces.join('; '),
      item.unit,
      item.axis,
      item.grain,
      item.bucketDate,
      item.completionClock,
      item.effectiveDate,
      item.version,
      item.kpi?.domain ?? '',
      item.kpi?.kpiClass ?? '',
      item.kpi?.direction ?? '',
      item.kpi?.poolingKind ?? '',
      item.inputs.join('; '),
      dependents.join('; '),
      downstreamKpiCount,
      focusSetLabels.join('; '),
      item.fields.join('; '),
      (item.sources ?? []).length > 0
        ? (item.sources ?? []).map(formatSourceBindingForCsv).join('; ')
        : item.inputs.length > 0
          ? 'derived from inputs'
          : '',
      item.plainLanguage,
    ]
    return values.map(csvCell).join(',')
  })

  return `\uFEFF${header}\r\n${rows.join('\r\n')}\r\n`
}

export function downloadDefinitionsCsv(
  response: DefinitionsListResponse,
  graph?: DefinitionGraph<DefinitionListItem>,
): void {
  downloadTextFile(
    definitionsCsvFilename(response.definitionVersion),
    definitionsToCsv(response, graph),
    'text/csv',
  )
}
