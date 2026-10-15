import { z } from 'zod'
import {
  NOAH_DELETED_LIST_DEFAULT_PAGE_SIZE,
  NOAH_DELETED_LIST_MAX_PAGE_SIZE,
  NOAH_DELETED_LIST_MAX_WINDOW,
  type OffsetPageResponse,
} from './offsetPage.js'

export const noahDeletedOccurredAtSourceSchema = z.enum(['noah', 'received'])
export type NoahDeletedOccurredAtSource = z.infer<typeof noahDeletedOccurredAtSourceSchema>

const clock = {
  occurredAt: z.string().min(1),
  occurredAtSource: noahDeletedOccurredAtSourceSchema,
}

export const noahDeletedPatientItemSchema = z.object({
  kind: z.literal('deleted_patient'),
  patientSlug: z.string(),
  noahOnly: z.boolean(),
  deletedAt: z.string(),
  ...clock,
})

export const noahDeletedActionItemSchema = z.object({
  kind: z.literal('deleted_action'),
  patientSlug: z.string(),
  measureSlug: z.string(),
  removedAt: z.string(),
  ...clock,
})

export const noahDeletedAliasItemSchema = z.object({
  kind: z.literal('merged_alias'),
  patientSlug: z.string(),
  survivorPatientSlug: z.string(),
  mergedAt: z.string(),
  ...clock,
})

export const noahDeletedListItemSchema = z.discriminatedUnion('kind', [
  noahDeletedPatientItemSchema,
  noahDeletedActionItemSchema,
  noahDeletedAliasItemSchema,
])

export type NoahDeletedListItem = z.infer<typeof noahDeletedListItemSchema>
export type NoahDeletedListResponse = OffsetPageResponse<NoahDeletedListItem>

export const noahDeletedListResponseSchema = z.object({
  items: z.array(noahDeletedListItemSchema),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative(),
})

export const noahDeletedChartResponseSchema = z.object({
  items: z.array(z.union([noahDeletedActionItemSchema, noahDeletedAliasItemSchema])),
})

export type NoahDeletedChartResponse = z.infer<typeof noahDeletedChartResponseSchema>

export const noahDeletedListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce
      .number()
      .int()
      .min(1)
      .max(NOAH_DELETED_LIST_MAX_PAGE_SIZE)
      .default(NOAH_DELETED_LIST_DEFAULT_PAGE_SIZE),
  })
  .refine((query) => query.page * query.pageSize <= NOAH_DELETED_LIST_MAX_WINDOW, {
    message: 'page window exceeds 10000',
  })

export type NoahDeletedListQuery = z.infer<typeof noahDeletedListQuerySchema>
