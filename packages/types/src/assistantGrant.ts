import { z } from 'zod'
import { DEFINITION_KINDS, DEFINITION_SURFACES } from './api/definitions.js'
import { kpiHistoryClassSchema, kpiHistoryDomainSchema } from './api/kpiHistory.js'
import { DOCUMENT_HOST_TYPES, type DocumentHostTypeKey } from './documentHostTypes.js'
import { EQUIPMENT_CATEGORIES, type EquipmentCategoryKey } from './equipmentCategories.js'
import { LOCATION_TYPES } from './locationType.js'
import { SLUG_MAX } from './schemas/_fields.js'

/**
 * Assistants the settings page has setup steps for. An allowlisted callback that is not
 * a known assistant is `other` and gets generic steps.
 */
export const ASSISTANT_CONNECTOR_KINDS = ['claude', 'grok_bot', 'other'] as const

export const assistantConnectorKindSchema = z.enum(ASSISTANT_CONNECTOR_KINDS)

export type AssistantConnectorKind = z.infer<typeof assistantConnectorKindSchema>

/** One allowlisted connector. `name` is the label its consent page shows. */
export const assistantConnectorSchema = z
  .object({
    kind: assistantConnectorKindSchema,
    name: z.string(),
  })
  .strict()

export type AssistantConnector = z.infer<typeof assistantConnectorSchema>

/** Cookie session status for the signed-in user's assistant grant. No ciphertext or token. */
export const assistantGrantResponseSchema = z.discriminatedUnion('enabled', [
  z
    .object({
      enabled: z.literal(false),
    })
    .strict(),
  z
    .object({
      enabled: z.literal(true),
      status: z.enum(['none', 'connected', 'revoked']),
      slug: z.string().nullable(),
      connectedAt: z.string().nullable(),
      /**
       * `assistant` when a connector holds a token. `settings` when the grant came from the
       * settings sign-in check, which gives no assistant access. Null unless `connected`.
       */
      connectedVia: z.enum(['assistant', 'settings']).nullable(),
      /** False for a platform-org user, who cannot connect an assistant. */
      canConnect: z.boolean(),
      /** The MCP server URL a user pastes into an assistant. */
      mcpUrl: z.string(),
      /** Connectors this environment allowlists, in allowlist order. Empty means none. */
      connectors: z.array(assistantConnectorSchema),
      /** Null when there is no grant row. `read_write` is the consent tick. */
      accessLevel: z.enum(['read', 'read_write']).nullable(),
    })
    .strict(),
])

export type AssistantGrantResponse = z.infer<typeof assistantGrantResponseSchema>

/**
 * `practiceSlug` only. Same 1–24 alphanumeric rule as a public slug, then
 * lowercased here. This is not `slugField`: that schema stays shared and
 * case-insensitive. `.toLowerCase()` is a Zod overwrite, so `tools/list`
 * can still emit the schema.
 */
const practiceSlugField = z
  .string()
  .min(1, 'slug must be 1–24 alphanumeric characters')
  .max(SLUG_MAX, 'slug must be 1–24 alphanumeric characters')
  .regex(/^[a-z0-9]+$/i, 'slug must be 1–24 alphanumeric characters')
  .toLowerCase()

/** Acting organization. Same slug rule as `practiceSlug`. Omitted means the default org. */
export const orgSlugField = practiceSlugField

/**
 * `get_practice` arguments. Anything else is rejected before composition.
 */
export const getPracticeInputSchema = z
  .object({
    practiceSlug: practiceSlugField.optional(),
    orgSlug: orgSlugField.optional(),
  })
  .strict()

export type GetPracticeInput = z.infer<typeof getPracticeInputSchema>

/** `list_practices` takes an optional acting org. A `practiceSlug` is rejected. */
export const listPracticesInputSchema = z
  .object({
    orgSlug: orgSlugField.optional(),
  })
  .strict()

export type ListPracticesInput = z.infer<typeof listPracticesInputSchema>

const listPracticeSchema = z
  .object({
    slug: z.string(),
    name: z.string(),
    id: z.number(),
  })
  .strict()

/** Projected `list_practices` body. Each practice has exactly these three keys. */
export const listPracticesOutputSchema = z
  .object({
    practices: z.array(listPracticeSchema),
  })
  .strict()

export type ListPracticesOutput = z.infer<typeof listPracticesOutputSchema>

/** `list_definitions` filters. Extra keys are rejected. */
export const listDefinitionsInputSchema = z
  .object({
    kind: z.enum(DEFINITION_KINDS).optional(),
    surface: z.enum(DEFINITION_SURFACES).optional(),
    query: z.string().trim().min(1).max(80).optional(),
    orgSlug: orgSlugField.optional(),
    domain: kpiHistoryDomainSchema.optional(),
    kpiClass: kpiHistoryClassSchema.optional(),
  })
  .strict()

export type ListDefinitionsInput = z.infer<typeof listDefinitionsInputSchema>

/** `get_definition` takes one catalog id. */
export const getDefinitionInputSchema = z
  .object({
    id: z
      .string()
      .max(80)
      .regex(/^[a-z]+\.[a-z0-9-]+$/),
    orgSlug: orgSlugField.optional(),
  })
  .strict()

export type GetDefinitionInput = z.infer<typeof getDefinitionInputSchema>

const orgScopeNodeId = z
  .string()
  .regex(/^(?:root|granted|(?:network|practice|ou|loc|unattributed):[a-z0-9]+(?:-[a-z0-9]+)*)$/)

/** `get_kpi_scope_tree` arguments. Anything else is rejected before composition. */
export const getKpiScopeTreeInputSchema = z
  .object({
    orgSlug: orgSlugField.optional(),
  })
  .strict()

export type GetKpiScopeTreeInput = z.infer<typeof getKpiScopeTreeInputSchema>

/**
 * `get_kpi_history` arguments. `kpiIds` is the catalog tuple from the one
 * group list. `pageSize` is not an argument.
 */
export function getKpiHistoryInputSchema(kpiIds: readonly [string, ...string[]]) {
  return z
    .object({
      orgSlug: orgSlugField.optional(),
      nodes: z.array(orgScopeNodeId).min(1).max(40).optional(),
      months: z.number().int().min(1).max(240).optional(),
      endMonth: z
        .string()
        .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
        .optional(),
      includeCurrentMonth: z.boolean().optional(),
      includeBreakdown: z.boolean().optional(),
      kpiIds: z
        .array(z.enum(kpiIds))
        .min(1)
        .max(kpiIds.length)
        .superRefine((ids, ctx) => {
          if (new Set(ids).size !== ids.length) {
            ctx.addIssue({ code: 'custom', message: 'duplicate kpiId' })
          }
        })
        .optional(),
      domain: kpiHistoryDomainSchema.optional(),
      kpiClass: kpiHistoryClassSchema.optional(),
      cursor: z
        .string()
        .regex(/^[A-Za-z0-9_-]{1,256}$/)
        .optional(),
    })
    .strict()
}

export type GetKpiHistoryInput = z.infer<ReturnType<typeof getKpiHistoryInputSchema>>

/**
 * IWMS resources an assistant can list. `org_profile` has no slug route.
 * Query keys are the only filters each route already accepts.
 */
export const IWMS_LIST_RESOURCES = [
  'location',
  'operating_unit',
  'location_tag',
  'org_profile',
  'contact',
  'vendor',
  'equipment',
  'vendor_contract',
  'ops_license',
  'document',
] as const

export type IwmsListResource = (typeof IWMS_LIST_RESOURCES)[number]

export const IWMS_GET_RESOURCES = [
  'location',
  'operating_unit',
  'location_tag',
  'contact',
  'vendor',
  'equipment',
  'vendor_contract',
  'ops_license',
  'document',
] as const

export type IwmsGetResource = (typeof IWMS_GET_RESOURCES)[number]

const equipmentCategoryKeys = EQUIPMENT_CATEGORIES.map((row) => row.key) as [
  EquipmentCategoryKey,
  ...EquipmentCategoryKey[],
]

const documentHostTypeKeys = DOCUMENT_HOST_TYPES.filter((row) => row.key !== 'staff').map(
  (row) => row.key,
) as [Exclude<DocumentHostTypeKey, 'staff'>, ...Exclude<DocumentHostTypeKey, 'staff'>[]]

export const IWMS_RESOURCE_QUERY_KEYS = {
  location: ['type', 'includeDeactivated'],
  operating_unit: ['includeDeactivated'],
  location_tag: ['includeDeactivated'],
  org_profile: ['ownerPracticeSlug'],
  contact: ['includeDeactivated'],
  vendor: ['includeDeactivated'],
  equipment: ['category', 'includeDeactivated'],
  vendor_contract: ['includeDeactivated'],
  ops_license: ['includeDeactivated'],
  document: ['includeDeactivated', 'scope', 'hostType', 'hostSlug', 'ownerPracticeSlug'],
} as const satisfies Record<IwmsListResource, readonly string[]>

const IWMS_FILTER_KEYS = [
  'includeDeactivated',
  'type',
  'category',
  'scope',
  'hostType',
  'hostSlug',
  'ownerPracticeSlug',
] as const

export const listIwmsRecordsInputSchema = z
  .object({
    resource: z.enum(IWMS_LIST_RESOURCES),
    orgSlug: orgSlugField.optional(),
    includeDeactivated: z.boolean().optional(),
    type: z.enum(LOCATION_TYPES).optional(),
    category: z.enum(equipmentCategoryKeys).optional(),
    scope: z.literal('org').optional(),
    hostType: z.enum(documentHostTypeKeys).optional(),
    hostSlug: practiceSlugField.optional(),
    ownerPracticeSlug: practiceSlugField.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const allowed = new Set<string>(IWMS_RESOURCE_QUERY_KEYS[value.resource])
    for (const key of IWMS_FILTER_KEYS) {
      if (value[key] !== undefined && !allowed.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'This filter is not accepted for the resource',
        })
      }
    }
  })

export type ListIwmsRecordsInput = z.infer<typeof listIwmsRecordsInputSchema>

export const getIwmsRecordInputSchema = z
  .object({
    resource: z.enum(IWMS_GET_RESOURCES),
    slug: practiceSlugField,
    includeDeactivated: z.boolean().optional(),
    orgSlug: orgSlugField.optional(),
  })
  .strict()

export type GetIwmsRecordInput = z.infer<typeof getIwmsRecordInputSchema>
