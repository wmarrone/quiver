import { z } from 'zod'
import { isValidNpi, NPI_INVALID_MESSAGE } from '../npi.js'

const npiNumberField = z
  .custom<string | null>(
    (val) => {
      if (val === null) return true
      return isValidNpi(val)
    },
    { message: NPI_INVALID_MESSAGE },
  )
  .transform((val) => (val === null ? null : val.trim()))

/**
 * PATCH /api/staff/:userSlug/profile — strict.
 * `null` clears NPI. `""` and whitespace-only strings are rejected with `"NPI is not valid"`.
 * Web forms convert blank input to `null` before sending PATCH.
 */
export const patchStaffProfileRequestSchema = z
  .object({
    npiNumber: npiNumberField.optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })
