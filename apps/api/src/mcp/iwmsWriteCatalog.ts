import {
  createLocationTagRequestSchema,
  patchLocationTagRequestSchema,
  SLUG_MAX,
} from '@quiver/types'
import { z } from 'zod'

export type IwmsWriteResource = 'location_tag'

export type IwmsWriteEntry = {
  resource: IwmsWriteResource
  createPath: string
  patchPath: (slug: string) => string
  createSchema: typeof createLocationTagRequestSchema
  patchSchema: typeof patchLocationTagRequestSchema
}

/** Create and patch paths for assistant writes. QVR-125 widens this map. */
export const IWMS_WRITES: Record<IwmsWriteResource, IwmsWriteEntry> = {
  location_tag: {
    resource: 'location_tag',
    createPath: '/api/location-tags',
    patchPath: (slug) => `/api/location-tags/${slug}`,
    createSchema: createLocationTagRequestSchema,
    patchSchema: patchLocationTagRequestSchema,
  },
}

export const IWMS_WRITE_DATA_CAP_BYTES = 16 * 1024

const idempotencyKeyField = z
  .string()
  .regex(/^[A-Za-z0-9]{1,64}$/, 'idempotencyKey must be 1–64 alphanumeric characters')
  .optional()

/** Same slug rule the read tools use, so `tools/list` can still emit it. */
const practiceSlugField = z
  .string()
  .min(1, 'slug must be 1–24 alphanumeric characters')
  .max(SLUG_MAX, 'slug must be 1–24 alphanumeric characters')
  .regex(/^[a-z0-9]+$/i, 'slug must be 1–24 alphanumeric characters')
  .toLowerCase()

/**
 * One catalog entry is the only resource-to-schema map. The create and update
 * input schemas are that entry's route schemas. A second resource has to be
 * accepted here or the catalog test fails.
 */
const catalogEntry = Object.values(IWMS_WRITES)[0]!

export const createIwmsRecordInputSchema = z
  .object({
    resource: z.literal(catalogEntry.resource),
    data: catalogEntry.createSchema,
    idempotencyKey: idempotencyKeyField,
  })
  .strict()

export const updateIwmsRecordInputSchema = z
  .object({
    resource: z.literal(catalogEntry.resource),
    slug: practiceSlugField,
    data: catalogEntry.patchSchema,
  })
  .strict()

export type CreateIwmsRecordInput = z.infer<typeof createIwmsRecordInputSchema>
export type UpdateIwmsRecordInput = z.infer<typeof updateIwmsRecordInputSchema>
