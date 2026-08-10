import { z } from 'zod'
import { isEntityStructureKey } from '../entityStructures.js'
import {
  countryField,
  isoDateField,
  slugField,
  taxIdFieldNullable,
  trimmedTextFieldNullable,
  withUsAddressNormalization,
} from './_fields.js'

const entityStructureField = z
  .string()
  .refine((v) => isEntityStructureKey(v), { message: 'entityStructure is not a valid key' })

const nameListField = z
  .array(z.string().trim().min(1, 'name entries must be non-empty').max(255))
  .max(20, 'at most 20 names')

const yearFoundedField = z
  .number()
  .int('yearFounded must be an integer')
  .min(1800, 'yearFounded must be >= 1800')
  .max(2100, 'yearFounded must be <= 2100')

const optionalNullableContactSlug = z.union([slugField, z.null()]).optional()
const optionalNullableNotes = z.union([z.string().max(10000), z.null()]).optional()
const optionalNullableNameList = z.union([nameListField, z.null()]).optional()
const optionalNullableEntityStructure = z.union([entityStructureField, z.null()]).optional()
const optionalNullableYearFounded = z.union([yearFoundedField, z.null()]).optional()
const optionalNullableDate = z.union([isoDateField, z.null()]).optional()

const patchOrgProfileShape = {
  legalNames: optionalNullableNameList,
  dbaNames: optionalNullableNameList,
  taxId: taxIdFieldNullable,
  entityStructure: optionalNullableEntityStructure,
  yearFounded: optionalNullableYearFounded,
  hqAddressLine1: trimmedTextFieldNullable(255),
  hqAddressLine2: trimmedTextFieldNullable(255),
  hqCity: trimmedTextFieldNullable(100),
  hqState: trimmedTextFieldNullable(100),
  hqPostalCode: trimmedTextFieldNullable(20),
  hqCountry: countryField.optional(),
  acquisitionDate: optionalNullableDate,
  notes: optionalNullableNotes,
  ownerContactSlug: optionalNullableContactSlug,
  primaryContactSlug: optionalNullableContactSlug,
  /** When operating as a Network, target practice in portfolio scope. */
  ownerPracticeSlug: optionalNullableContactSlug,
}

/**
 * PATCH /api/org-profile — at least one profile field; strict.
 * `ownerPracticeSlug` is write targeting only and does not count toward the required field.
 */
export const patchOrgProfileRequestSchema = withUsAddressNormalization(
  z
    .object(patchOrgProfileShape)
    .strict()
    .refine((v) => Object.keys(v).some((k) => k !== 'ownerPracticeSlug'), {
      message: 'At least one field is required',
    }),
  { countryKey: 'hqCountry', stateKey: 'hqState', postalKey: 'hqPostalCode' },
)

export const orgProfileFormSchema = withUsAddressNormalization(
  z.object({
    legalNames: z.array(z.object({ value: z.string() })),
    dbaNames: z.array(z.object({ value: z.string() })),
    taxId: taxIdFieldNullable,
    entityStructure: z.string().optional(),
    yearFounded: z.string().optional(),
    hqAddressLine1: trimmedTextFieldNullable(255),
    hqAddressLine2: trimmedTextFieldNullable(255),
    hqCity: trimmedTextFieldNullable(100),
    hqState: z.string().optional(),
    hqPostalCode: z.string().optional(),
    hqCountry: z.string().min(2, 'Country code').transform((s) => s.toUpperCase()),
    acquisitionDate: z.string().optional(),
    notes: z.string().optional(),
    ownerContactSlug: z.string().optional(),
    primaryContactSlug: z.string().optional(),
  }),
  { countryKey: 'hqCountry', stateKey: 'hqState', postalKey: 'hqPostalCode' },
)
