import { z } from 'zod'
import { isClinicTypeKey } from '../clinicTypes.js'
import { isDayOfWeekCode } from '../daysOfWeek.js'
import { isLocationTenureKey } from '../locationTenures.js'
import { isOperatingScheduleKey } from '../operatingSchedules.js'
import { isOperationalStatusKey } from '../operationalStatuses.js'
import { isUsTimeZoneId } from '../timeZones.js'
import { nameField, addressPartFieldWithDefaultNull, countryField, slugField } from './_fields.js'

const optionalNullableSlug = z.union([slugField, z.null()]).optional()

const locationTypeEnum = z.enum(['physical', 'virtual'])

const isoDateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD')

const hhMmField = z.string().regex(/^\d{2}:\d{2}$/, 'time must be HH:MM')

const nullableStringField = z.union([z.string(), z.null()]).optional()

const clinicTypeField = z
  .string()
  .refine((v) => isClinicTypeKey(v), { message: 'clinicType is not a valid clinic type' })

const tenureField = z
  .string()
  .refine((v) => isLocationTenureKey(v), { message: 'tenure is not a valid tenure' })

const operatingScheduleField = z.string().refine((v) => isOperatingScheduleKey(v), {
  message: 'operatingSchedule is not a valid operating schedule',
})

const operationalStatusField = z.string().refine((v) => isOperationalStatusKey(v), {
  message: 'operationalStatus is not a valid operational status',
})

const timeZoneField = z
  .string()
  .refine((v) => isUsTimeZoneId(v), { message: 'timeZone is not a supported US time zone' })

/** Clinics have <10 rooms; 999 is safely within `smallint unsigned`. */
const treatmentRoomCountField = z.number().int().min(0).max(999)

/** Well within `int unsigned`. */
const squareFootageField = z.number().int().min(0).max(10_000_000)

/** Up to 3 shifts × 7 days. */
const HOURS_ARRAY_MAX = 21

export const locationHoursEntrySchema = z
  .object({
    dayOfWeek: z
      .number()
      .int()
      .refine((n) => isDayOfWeekCode(n), { message: 'dayOfWeek must be 0–6' }),
    opensAt: hhMmField.nullable(),
    closesAt: hhMmField.nullable(),
    isClosed: z.boolean(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.isClosed) return
    if (v.opensAt == null) {
      ctx.addIssue({
        code: 'custom',
        message: 'opensAt is required when isClosed is false',
        path: ['opensAt'],
      })
    }
    if (v.closesAt == null) {
      ctx.addIssue({
        code: 'custom',
        message: 'closesAt is required when isClosed is false',
        path: ['closesAt'],
      })
    }
    if (v.opensAt != null && v.closesAt != null && !(v.opensAt < v.closesAt)) {
      ctx.addIssue({
        code: 'custom',
        message: 'opensAt must be before closesAt',
        path: ['closesAt'],
      })
    }
  })

const hoursArrayField = z.array(locationHoursEntrySchema).max(HOURS_ARRAY_MAX)

const createLocationShape = {
  name: nameField(255, 'name is required'),
  type: locationTypeEnum,
  addressLine1: addressPartFieldWithDefaultNull,
  addressLine2: addressPartFieldWithDefaultNull,
  city: addressPartFieldWithDefaultNull,
  state: addressPartFieldWithDefaultNull,
  postalCode: addressPartFieldWithDefaultNull,
  country: z.preprocess((v) => (v === undefined || v === null ? 'US' : v), countryField),
  phone: addressPartFieldWithDefaultNull,
  openedOn: isoDateField.nullable().optional(),
  clinicType: clinicTypeField.nullable().optional(),
  fax: addressPartFieldWithDefaultNull,
  website: addressPartFieldWithDefaultNull,
  taxId: addressPartFieldWithDefaultNull,
  squareFootage: squareFootageField.nullable().optional(),
  treatmentRoomCount: treatmentRoomCountField.nullable().optional(),
  internalCode: addressPartFieldWithDefaultNull,
  timeZone: timeZoneField.nullable().optional(),
  tenure: tenureField.nullable().optional(),
  hasMortgage: z.boolean().nullable().optional(),
  occupiedSince: isoDateField.nullable().optional(),
  operatingSchedule: operatingScheduleField.nullable().optional(),
  operationalStatus: operationalStatusField.nullable().optional(),
  acquiredDate: isoDateField.nullable().optional(),
  hours: hoursArrayField.optional(),
  /** When operating as a Network, target practice in portfolio scope. */
  ownerPracticeSlug: optionalNullableSlug.default(null),
}

/**
 * POST /api/locations — strict; `country` defaults to "US" (uppercased).
 */
export const createLocationRequestSchema = z.object(createLocationShape).strict()

const patchLocationShape = {
  name: nameField(255).optional(),
  type: locationTypeEnum.optional(),
  addressLine1: z.union([z.string(), z.null()]).optional(),
  addressLine2: z.union([z.string(), z.null()]).optional(),
  city: z.union([z.string(), z.null()]).optional(),
  state: z.union([z.string(), z.null()]).optional(),
  postalCode: z.union([z.string(), z.null()]).optional(),
  country: countryField.optional(),
  phone: z.union([z.string(), z.null()]).optional(),
  openedOn: isoDateField.nullable().optional(),
  clinicType: clinicTypeField.nullable().optional(),
  fax: nullableStringField,
  website: nullableStringField,
  taxId: nullableStringField,
  squareFootage: squareFootageField.nullable().optional(),
  treatmentRoomCount: treatmentRoomCountField.nullable().optional(),
  internalCode: nullableStringField,
  timeZone: timeZoneField.nullable().optional(),
  tenure: tenureField.nullable().optional(),
  hasMortgage: z.boolean().nullable().optional(),
  occupiedSince: isoDateField.nullable().optional(),
  operatingSchedule: operatingScheduleField.nullable().optional(),
  operationalStatus: operationalStatusField.nullable().optional(),
  acquiredDate: isoDateField.nullable().optional(),
  hours: hoursArrayField.optional(),
}

/**
 * PATCH /api/locations — at least one field; strict.
 * When `hours` is present it replaces all child rows; omitted leaves hours unchanged.
 */
export const patchLocationRequestSchema = z
  .object(patchLocationShape)
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })

/**
 * org-admin location dialog — strings/optional lines; `country` min length 2; submit handler maps to API.
 */
export const locationFormSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  type: z.enum(['physical', 'virtual']),
  addressLine1: z.string().optional(),
  addressLine2: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  postalCode: z.string().optional(),
  country: z.string().min(2, 'Country code'),
  phone: z.string().optional(),
  openedOn: z.string().optional(),
  clinicType: z.string().optional(),
  fax: z.string().optional(),
  website: z.string().optional(),
  taxId: z.string().optional(),
  squareFootage: z.string().optional(),
  treatmentRoomCount: z.string().optional(),
  internalCode: z.string().optional(),
  timeZone: z.string().optional(),
  tenure: z.string().optional(),
  hasMortgage: z.boolean().optional(),
  occupiedSince: z.string().optional(),
  operatingSchedule: z.string().optional(),
  operationalStatus: z.string().optional(),
  acquiredDate: z.string().optional(),
  /** Owning practice slug when creating from a Network portfolio session. */
  ownerPracticeSlug: z.string().optional(),
  /** Weekly hours rows (1–3 intervals per day); mapped to API `hours[]` on submit. */
  hours: z
    .array(
      z.object({
        dayOfWeek: z.number().int().min(0).max(6),
        opensAt: z.string(),
        closesAt: z.string(),
        isClosed: z.boolean(),
      }),
    )
    .max(21)
    .optional(),
})
