import { z } from 'zod'
import { DEFINITION_KINDS, DEFINITION_SURFACES } from './api/definitions.js'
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

/**
 * `get_practice` arguments. Anything else is rejected before composition.
 */
export const getPracticeInputSchema = z
  .object({
    practiceSlug: practiceSlugField.optional(),
  })
  .strict()

export type GetPracticeInput = z.infer<typeof getPracticeInputSchema>

/** `list_practices` takes no arguments. A `practiceSlug` is rejected. */
export const listPracticesInputSchema = z.object({}).strict()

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
  })
  .strict()

export type GetDefinitionInput = z.infer<typeof getDefinitionInputSchema>
