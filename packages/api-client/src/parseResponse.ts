import type { ZodType } from 'zod'
import { ApiError } from './errors.js'

/**
 * Parse JSON with a Zod schema; throw ApiError on schema mismatch.
 */
export function parseWithSchema<T>(schema: ZodType<T>, data: unknown, label: string): T {
  const result = schema.safeParse(data)
  if (!result.success) {
    throw new ApiError({
      type: 'about:blank',
      title: 'Invalid response shape',
      status: 502,
      detail: `${label} failed schema validation: ${result.error.issues
        .slice(0, 3)
        .map((i) => i.message)
        .join('; ')}`,
    })
  }
  return result.data
}
