import { createLocationTagRequestSchema, patchLocationTagRequestSchema } from '@quiver/types'
import type { z } from 'zod'

export type IwmsWriteResource = 'location_tag'

export type IwmsWriteEntry = {
  resource: IwmsWriteResource
  createPath: string
  patchPath: (slug: string) => string
  createSchema: z.ZodType
  patchSchema: z.ZodType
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
