import { z } from 'zod'
import { SLUG_MAX } from './schemas/_fields.js'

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
