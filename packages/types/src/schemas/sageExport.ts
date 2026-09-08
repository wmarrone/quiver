import { z } from 'zod'

export const putSageExportAllowlistRequestSchema = z
  .object({
    orgSlugs: z.array(z.string().min(1).max(24)).max(500),
  })
  .strict()

export type PutSageExportAllowlistRequestInput = z.infer<typeof putSageExportAllowlistRequestSchema>
