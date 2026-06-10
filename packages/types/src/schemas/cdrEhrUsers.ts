import { z } from 'zod'

export const patchCdrEhrUserRequestSchema = z
  .object({
    isProvider: z.boolean({ error: 'isProvider must be a boolean' }),
  })
  .strict()
