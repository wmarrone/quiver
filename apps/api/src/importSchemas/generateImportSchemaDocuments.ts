import { z } from 'zod'
import { equipmentImportRowSchema, locationImportRowSchema } from '@quiver/types'

/** Generate import-row JSON Schema documents from Zod (input IO). */
export function generateImportSchemaDocuments(): {
  locations: unknown
  equipment: unknown
} {
  return {
    locations: z.toJSONSchema(locationImportRowSchema, { io: 'input' }),
    equipment: z.toJSONSchema(equipmentImportRowSchema, { io: 'input' }),
  }
}

export function formatImportSchemaJson(doc: unknown): string {
  return `${JSON.stringify(doc, null, 2)}\n`
}
