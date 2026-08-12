import { z } from 'zod'
import { isClinicTypeKey } from '../clinicTypes.js'
import { isDayOfWeekCode } from '../daysOfWeek.js'
import { isLocationTenureKey } from '../locationTenures.js'
import { isOperatingScheduleKey } from '../operatingSchedules.js'
import { isOperationalStatusKey } from '../operationalStatuses.js'
import { isPhoneTypeKey } from '../phoneTypes.js'
import { isUsTimeZoneId } from '../timeZones.js'
import {
  countryField,
  faxFieldNullable,
  faxFieldWithDefaultNull,
  isoDateField,
  nameField,
  optionalNullableEmail,
  phoneExtFieldNullable,
  phoneExtFieldWithDefaultNull,
  phoneFieldNullable,
  phoneFieldWithDefaultNull,
  slugField,
  taxIdFieldNullable,
  taxIdFieldWithDefaultNull,
  trimmedIdentifierFieldNullable,
  trimmedIdentifierFieldWithDefaultNull,
  trimmedTextFieldNullable,
  trimmedTextFieldWithDefaultNull,
  urlFieldNullable,
  urlFieldWithDefaultNull,
  withPhoneExtPromotion,
  withUsAddressNormalization,
} from './_fields.js'

const optionalNullableSlug = z.union([slugField, z.null()]).optional()

const locationTypeEnum = z.enum(['physical', 'virtual'])

const hhMmField = z.string().regex(/^\d{2}:\d{2}$/, 'time must be HH:MM')

const clinicTypeField = z
  .string()
  .refine((v) => isClinicTypeKey(v), { message: 'clinicType is not a valid clinic type' })

const phoneTypeField = z
  .string()
  .refine((v) => isPhoneTypeKey(v), { message: 'phoneType is not a valid phone type' })

const optionalNullablePhoneType = z.union([phoneTypeField, z.null()]).optional()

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
  addressLine1: trimmedTextFieldWithDefaultNull(255),
  addressLine2: trimmedTextFieldWithDefaultNull(255),
  city: trimmedTextFieldWithDefaultNull(100),
  /** Free text at field level; US codes enforced via withUsAddressNormalization. */
  state: trimmedTextFieldWithDefaultNull(100),
  postalCode: trimmedTextFieldWithDefaultNull(20),
  country: z.preprocess((v) => (v === undefined || v === null ? 'US' : v), countryField),
  phone: phoneFieldWithDefaultNull,
  phoneExt: phoneExtFieldWithDefaultNull,
  phoneType: optionalNullablePhoneType.default(null),
  email: optionalNullableEmail.default(null),
  openedOn: isoDateField.nullable().optional(),
  clinicType: clinicTypeField.nullable().optional(),
  fax: faxFieldWithDefaultNull,
  website: urlFieldWithDefaultNull(512),
  taxId: taxIdFieldWithDefaultNull,
  squareFootage: squareFootageField.nullable().optional(),
  treatmentRoomCount: treatmentRoomCountField.nullable().optional(),
  internalCode: trimmedIdentifierFieldWithDefaultNull(64),
  timeZone: timeZoneField.nullable().optional(),
  tenure: tenureField.nullable().optional(),
  hasMortgage: z.boolean().nullable().optional(),
  occupiedSince: isoDateField.nullable().optional(),
  operatingSchedule: operatingScheduleField.nullable().optional(),
  operationalStatus: operationalStatusField.nullable().optional(),
  acquiredDate: isoDateField.nullable().optional(),
  hours: hoursArrayField.optional(),
  operatingUnitSlug: optionalNullableSlug.default(null),
  tagSlugs: z.array(slugField).max(100).optional(),
  /** When operating as a Network, target practice in portfolio scope. */
  ownerPracticeSlug: optionalNullableSlug.default(null),
}

/**
 * POST /api/locations — strict; `country` defaults to "US" (uppercased).
 */
export const createLocationRequestSchema = withPhoneExtPromotion(
  withUsAddressNormalization(z.object(createLocationShape).strict(), {
    stateKey: 'state',
    postalKey: 'postalCode',
  }),
)

const patchLocationShape = {
  name: nameField(255).optional(),
  type: locationTypeEnum.optional(),
  addressLine1: trimmedTextFieldNullable(255),
  addressLine2: trimmedTextFieldNullable(255),
  city: trimmedTextFieldNullable(100),
  state: trimmedTextFieldNullable(100),
  postalCode: trimmedTextFieldNullable(20),
  country: countryField.optional(),
  phone: phoneFieldNullable,
  phoneExt: phoneExtFieldNullable,
  phoneType: optionalNullablePhoneType,
  email: optionalNullableEmail,
  openedOn: isoDateField.nullable().optional(),
  clinicType: clinicTypeField.nullable().optional(),
  fax: faxFieldNullable,
  website: urlFieldNullable(512),
  taxId: taxIdFieldNullable,
  squareFootage: squareFootageField.nullable().optional(),
  treatmentRoomCount: treatmentRoomCountField.nullable().optional(),
  internalCode: trimmedIdentifierFieldNullable(64),
  timeZone: timeZoneField.nullable().optional(),
  tenure: tenureField.nullable().optional(),
  hasMortgage: z.boolean().nullable().optional(),
  occupiedSince: isoDateField.nullable().optional(),
  operatingSchedule: operatingScheduleField.nullable().optional(),
  operationalStatus: operationalStatusField.nullable().optional(),
  acquiredDate: isoDateField.nullable().optional(),
  hours: hoursArrayField.optional(),
  operatingUnitSlug: optionalNullableSlug,
  tagSlugs: z.array(slugField).max(100).optional(),
}

/**
 * PATCH /api/locations — at least one field; strict.
 * When `hours` is present it replaces all child rows; omitted leaves hours unchanged.
 * When `tagSlugs` is present it replaces all tag assignments; omitted leaves tags unchanged.
 */
export const patchLocationRequestSchema = withPhoneExtPromotion(
  withUsAddressNormalization(
    z
      .object(patchLocationShape)
      .strict()
      .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' }),
    { stateKey: 'state', postalKey: 'postalCode' },
  ),
)

/**
 * org-admin location dialog — strings/optional lines; `country` min length 2; submit handler maps to API.
 * Empty strings normalize to null for phone/address/url/tax fields.
 */
export const locationFormSchema = withPhoneExtPromotion(
  withUsAddressNormalization(
    z.object({
      name: nameField(255, 'Name is required'),
      type: z.enum(['physical', 'virtual']),
      addressLine1: trimmedTextFieldNullable(255),
      addressLine2: trimmedTextFieldNullable(255),
      city: trimmedTextFieldNullable(100),
      state: z.string().optional(),
      postalCode: z.string().optional(),
      country: z.string().min(2, 'Country code').transform((s) => s.toUpperCase()),
      phone: phoneFieldNullable,
      phoneExt: phoneExtFieldNullable,
      phoneType: z
        .string()
        .optional()
        .refine((v) => v == null || v === '' || isPhoneTypeKey(v), {
          message: 'phoneType is not a valid phone type',
        }),
      email: optionalNullableEmail,
      openedOn: z.string().optional(),
      clinicType: z.string().optional(),
      fax: faxFieldNullable,
      website: urlFieldNullable(512),
      taxId: taxIdFieldNullable,
      squareFootage: z.string().optional(),
      treatmentRoomCount: z.string().optional(),
      internalCode: trimmedIdentifierFieldNullable(64),
      timeZone: z.string().optional(),
      tenure: z.string().optional(),
      hasMortgage: z.boolean().optional(),
      occupiedSince: z.string().optional(),
      operatingSchedule: z.string().optional(),
      operationalStatus: z.string().optional(),
      acquiredDate: z.string().optional(),
      /** Owning practice slug when creating from a Network portfolio session. */
      ownerPracticeSlug: z.string().optional(),
      operatingUnitSlug: z.string().optional(),
      tagSlugs: z.array(z.string()).optional(),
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
    }),
    { stateKey: 'state', postalKey: 'postalCode' },
  ),
)
