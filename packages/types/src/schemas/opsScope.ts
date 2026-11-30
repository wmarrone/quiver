import { z } from 'zod'

const ownerPracticeSlugQuery = z.string().trim().min(1, 'ownerPracticeSlug must not be empty')

/**
 * `GET /api/ops-scope/assignable-master-data`. `networkWide` is a query string, so only
 * the literal `"true"` is accepted; there is no coercion that would turn `"false"` into true.
 */
export const assignableMasterDataQuerySchema = z
  .object({
    ownerPracticeSlug: ownerPracticeSlugQuery.optional(),
    networkWide: z.literal('true').optional(),
  })
  .strict()
  .refine((q) => q.ownerPracticeSlug == null || q.networkWide == null, {
    message: 'Send ownerPracticeSlug or networkWide, not both',
  })

/** `GET /api/org-profile/assignable-contacts`. */
export const assignableProfileContactsQuerySchema = z
  .object({ ownerPracticeSlug: ownerPracticeSlugQuery.optional() })
  .strict()
