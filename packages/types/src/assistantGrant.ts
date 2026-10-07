import { z } from 'zod'
import { slugField } from './schemas/_fields.js'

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
 * `get_practice` arguments. `practiceSlug` uses the public slug rule.
 * Anything else is rejected before composition.
 */
export const getPracticeInputSchema = z
  .object({
    practiceSlug: slugField.optional(),
  })
  .strict()

export type GetPracticeInput = z.infer<typeof getPracticeInputSchema>
