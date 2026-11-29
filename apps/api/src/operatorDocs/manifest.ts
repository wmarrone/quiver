import type { OperatorDocGroup } from '@quiver/types'

/**
 * Explicit allowlist of repo docs exposed to platform operators via
 * `GET /api/operator-docs`. Adding a doc requires a deliberate entry here
 * (and a `pnpm docs:sync` to copy content into `apps/api/content/operator-docs/`).
 *
 * Subfolders under `docs/` (`dev/`, `iam/`, `registry/`) are never listed.
 */
export type { OperatorDocGroup }

export type OperatorDocManifestEntry = {
  /** URL/API slug (kebab-case, no path separators). */
  readonly slug: string
  readonly title: string
  /** Path relative to the repo `docs/` directory (root-level `.md` only). */
  readonly sourceFile: string
  readonly group: OperatorDocGroup
}

export const OPERATOR_DOC_GROUPS: readonly {
  readonly key: OperatorDocGroup
  readonly label: string
}[] = [
  { key: 'platform', label: 'Platform' },
  { key: 'identity', label: 'Identity & access' },
  { key: 'clinical', label: 'Clinical' },
  { key: 'integrations', label: 'Integrations & CDR' },
  { key: 'operations', label: 'Operations' },
  { key: 'reference', label: 'Reference' },
] as const

export const OPERATOR_DOCS_MANIFEST: readonly OperatorDocManifestEntry[] = [
  {
    slug: 'persona-capabilities',
    title: 'Capabilities by persona',
    sourceFile: 'persona-capabilities.md',
    group: 'platform',
  },
  {
    slug: 'features-roles-and-shells',
    title: 'Features, roles, and shells',
    sourceFile: 'features-roles-and-shells.md',
    group: 'platform',
  },
  {
    slug: 'org-multi-capacity-and-lifecycle',
    title: 'Org multi-capacity and lifecycle',
    sourceFile: 'org-multi-capacity-and-lifecycle.md',
    group: 'platform',
  },
  {
    slug: 'guest-workflow-platform',
    title: 'Guest workflow platform',
    sourceFile: 'guest-workflow-platform.md',
    group: 'platform',
  },
  {
    slug: 'questionnaire-platform',
    title: 'Questionnaire platform',
    sourceFile: 'questionnaire-platform.md',
    group: 'platform',
  },
  {
    slug: 'iwms-operations-and-portfolio-scoping',
    title: 'IWMS operations & portfolio scoping',
    sourceFile: 'iwms-operations-and-portfolio-scoping.md',
    group: 'platform',
  },
  {
    slug: 'identity-and-auth-architecture',
    title: 'Identity & auth — architecture',
    sourceFile: 'identity-and-auth-architecture.md',
    group: 'identity',
  },
  {
    slug: 'identity-and-auth-operations',
    title: 'Identity & auth — operations',
    sourceFile: 'identity-and-auth-operations.md',
    group: 'identity',
  },
  {
    slug: 'assistant-mcp-architecture',
    title: 'Assistant MCP — architecture',
    sourceFile: 'assistant-mcp-architecture.md',
    group: 'identity',
  },
  {
    slug: 'assistant-mcp-operations',
    title: 'Assistant MCP — operations',
    sourceFile: 'assistant-mcp-operations.md',
    group: 'identity',
  },
  {
    slug: 'bullseye-clinical',
    title: 'Bullseye — clinical',
    sourceFile: 'bullseye-clinical.md',
    group: 'clinical',
  },
  {
    slug: 'bullseye-engineering',
    title: 'Bullseye — engineering',
    sourceFile: 'bullseye-engineering.md',
    group: 'clinical',
  },
  {
    slug: 'arrow-speech-index-clinical',
    title: 'Arrow Speech Index — clinical',
    sourceFile: 'arrow-speech-index-clinical.md',
    group: 'clinical',
  },
  {
    slug: 'arrow-speech-index-engineering',
    title: 'Arrow Speech Index — engineering',
    sourceFile: 'arrow-speech-index-engineering.md',
    group: 'clinical',
  },
  {
    slug: 'clinical-data-repository-architecture',
    title: 'CDR — architecture',
    sourceFile: 'clinical-data-repository-architecture.md',
    group: 'integrations',
  },
  {
    slug: 'clinical-data-repository-operations',
    title: 'CDR — operations',
    sourceFile: 'clinical-data-repository-operations.md',
    group: 'integrations',
  },
  {
    slug: 'cdr-ingest-and-clinical-review-operations',
    title: 'CDR ingest & clinical review — operations',
    sourceFile: 'cdr-ingest-and-clinical-review-operations.md',
    group: 'integrations',
  },
  {
    slug: 'suno-cdr-patient-sync',
    title: 'Suno CDR patient sync',
    sourceFile: 'suno-cdr-patient-sync.md',
    group: 'integrations',
  },
  {
    slug: 'suno-file-feed-architecture',
    title: 'Suno file feed — architecture',
    sourceFile: 'suno-file-feed-architecture.md',
    group: 'integrations',
  },
  {
    slug: 'noah-kb-export-import',
    title: 'NOAH KB export/import',
    sourceFile: 'noah-kb-export-import.md',
    group: 'integrations',
  },
  {
    slug: 'noah-es-connection-operations',
    title: 'NOAH ES connection — operations',
    sourceFile: 'noah-es-connection-operations.md',
    group: 'integrations',
  },
  {
    slug: 'care-presenter-architecture',
    title: 'Arrow Care presenter mode — architecture',
    sourceFile: 'care-presenter-architecture.md',
    group: 'clinical',
  },
  {
    slug: 'care-presenter-operations',
    title: 'Arrow Care presenter mode — operations',
    sourceFile: 'care-presenter-operations.md',
    group: 'clinical',
  },
  {
    slug: 'noah-clinical-measures',
    title: 'NOAH clinical measures',
    sourceFile: 'noah-clinical-measures.md',
    group: 'integrations',
  },
  {
    slug: 'sftp-relay-operations',
    title: 'SFTP file relay — operations',
    sourceFile: 'sftp-relay-operations.md',
    group: 'operations',
  },
  {
    slug: 'sanitized-data-operations',
    title: 'Sanitized data — operations',
    sourceFile: 'sanitized-data-operations.md',
    group: 'operations',
  },
  {
    slug: 'operational-documents-storage',
    title: 'Operational documents storage',
    sourceFile: 'operational-documents-storage.md',
    group: 'operations',
  },
  {
    slug: 'documents-fetch-evidence-operations',
    title: 'Documents fetch evidence',
    sourceFile: 'documents-fetch-evidence-operations.md',
    group: 'operations',
  },
  {
    slug: 'external-credentials',
    title: 'External credentials (IWMS)',
    sourceFile: 'external-credentials.md',
    group: 'operations',
  },
  {
    slug: 'vcp-planner-data-and-attribution',
    title: 'VCP Planner — data sources and attribution',
    sourceFile: 'vcp-planner-data-and-attribution.md',
    group: 'operations',
  },
  {
    slug: 'adjustment-type-mapping-operations',
    title: 'Adjustment type mapping',
    sourceFile: 'adjustment-type-mapping-operations.md',
    group: 'operations',
  },
  {
    slug: 'background-processes',
    title: 'Background processes',
    sourceFile: 'background-processes.md',
    group: 'operations',
  },
  {
    slug: 'kpi-history-architecture',
    title: 'KPI history',
    sourceFile: 'kpi-history-architecture.md',
    group: 'operations',
  },
  {
    slug: 'kpi-history-operations',
    title: 'KPI history — operations',
    sourceFile: 'kpi-history-operations.md',
    group: 'operations',
  },
  {
    slug: 'financial-month-to-date-architecture',
    title: 'Financial month-to-date — architecture',
    sourceFile: 'financial-month-to-date-architecture.md',
    group: 'operations',
  },
  {
    slug: 'financial-month-to-date-operations',
    title: 'Financial month-to-date — operations',
    sourceFile: 'financial-month-to-date-operations.md',
    group: 'operations',
  },
  {
    slug: 'marketing-support-lists-architecture',
    title: 'Marketing support lists — architecture',
    sourceFile: 'marketing-support-lists-architecture.md',
    group: 'operations',
  },
  {
    slug: 'marketing-support-lists-operations',
    title: 'Marketing support lists — operations',
    sourceFile: 'marketing-support-lists-operations.md',
    group: 'operations',
  },
  {
    slug: 'metric-definitions',
    title: 'Metric definitions',
    sourceFile: 'metric-definitions.md',
    group: 'reference',
  },
  {
    slug: 'secrets-and-encryption',
    title: 'Secrets and encryption',
    sourceFile: 'secrets-and-encryption.md',
    group: 'reference',
  },
] as const

const BY_SLUG = new Map(OPERATOR_DOCS_MANIFEST.map((e) => [e.slug, e]))

export function getOperatorDocBySlug(slug: string): OperatorDocManifestEntry | undefined {
  return BY_SLUG.get(slug)
}
