import { z } from 'zod'

export const attachLocationEhrLinkSchema = z
  .object({
    ehrId: z.string().trim().min(1).max(128).optional(),
    sourceLocationSlug: z.string().trim().min(1).max(24).optional(),
  })
  .strict()
  .refine((v) => v.ehrId != null || v.sourceLocationSlug != null, {
    message: 'ehrId or sourceLocationSlug is required',
  })

export type AttachLocationEhrLinkBody = z.infer<typeof attachLocationEhrLinkSchema>

export const mergeLocationSchema = z
  .object({
    survivorSlug: z.string().trim().min(1).max(24),
  })
  .strict()

export type MergeLocationBody = z.infer<typeof mergeLocationSchema>
