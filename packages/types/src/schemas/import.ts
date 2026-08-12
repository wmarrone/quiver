import { z } from 'zod'
import { isClinicTypeKey } from '../clinicTypes.js'
import { isEquipmentCategoryKey } from '../equipmentCategories.js'
import { isEquipmentConditionKey } from '../equipmentConditions.js'
import { isLocationTenureKey } from '../locationTenures.js'
import { isOperatingScheduleKey } from '../operatingSchedules.js'
import { isOperationalStatusKey } from '../operationalStatuses.js'
import { isPhoneTypeKey } from '../phoneTypes.js'
import { isUsTimeZoneId } from '../timeZones.js'
import { slugField } from './_fields.js'
import { refineCategoryTypeAndCalibration } from './equipment.js'

export const IMPORT_ROW_MAX = 500

/** Spreadsheet cell → boolean; empty → null. */
const cellBoolean = z.preprocess((v) => {
  if (v === undefined) return undefined
  if (v === null) return null
  if (typeof v === 'boolean') return v
  if (typeof v === 'number') {
    if (v === 1) return true
    if (v === 0) return false
    return v
  }
  if (typeof v !== 'string') return v
  const t = v.trim().toLowerCase()
  if (t.length === 0) return null
  if (['true', 'yes', '1', 'y'].includes(t)) return true
  if (['false', 'no', '0', 'n'].includes(t)) return false
  return v
}, z.union([z.boolean(), z.null()]).optional())

/** Spreadsheet cell → non-negative int; empty → null. */
function cellInt(max: number) {
  return z.preprocess((v) => {
    if (v === undefined) return undefined
    if (v === null) return null
    if (typeof v === 'number' && Number.isInteger(v)) return v
    if (typeof v !== 'string') return v
    const t = v.trim()
    if (t.length === 0) return null
    if (!/^\d+$/.test(t)) return v
    return Number(t)
  }, z.union([z.number().int().min(0).max(max), z.null()]).optional())
}

/** Trimmed string cell; empty → null. Keeps raw for normalizers in the service. */
const cellString = z.preprocess((v) => {
  if (v === undefined) return undefined
  if (v === null) return null
  if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') return v
  const t = String(v).trim()
  return t.length === 0 ? null : t
}, z.union([z.string(), z.null()]).optional())

const locationTypeEnum = z.enum(['physical', 'virtual'])

/**
 * Paste-oriented location row (no hours). Values are mostly raw strings;
 * phone/state/postal/url/tax normalization happens in the import service via
 * pure normalizers so the review grid can surface `changed` badges.
 */
export const locationImportRowSchema = z
  .object({
    name: z.string().trim().min(1, 'name is required').max(255),
    type: locationTypeEnum,
    addressLine1: cellString,
    addressLine2: cellString,
    city: cellString,
    state: cellString,
    postalCode: cellString,
    country: cellString,
    phone: cellString,
    phoneExt: cellString,
    phoneType: cellString,
    email: cellString,
    fax: cellString,
    website: cellString,
    taxId: cellString,
    openedOn: cellString,
    clinicType: cellString,
    squareFootage: cellInt(10_000_000),
    treatmentRoomCount: cellInt(999),
    internalCode: cellString,
    timeZone: cellString,
    tenure: cellString,
    hasMortgage: cellBoolean,
    occupiedSince: cellString,
    operatingSchedule: cellString,
    operationalStatus: cellString,
    acquiredDate: cellString,
    /**
     * Operating unit ref within the owning practice: slug, code, or name.
     * Empty clears assignment on update when provided as blank after trim.
     */
    operatingUnit: cellString,
    /**
     * Comma- or semicolon-separated location tag refs (slug or name).
     * Empty clears tags on update when the column is present.
     */
    locationTags: cellString,
    /** Per-row practice slug when the batch spans multiple practices. */
    practice: cellString,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.phoneType != null && !isPhoneTypeKey(v.phoneType)) {
      ctx.addIssue({ code: 'custom', message: 'phoneType is not a valid phone type', path: ['phoneType'] })
    }
    if (v.clinicType != null && !isClinicTypeKey(v.clinicType)) {
      ctx.addIssue({ code: 'custom', message: 'clinicType is not a valid clinic type', path: ['clinicType'] })
    }
    if (v.tenure != null && !isLocationTenureKey(v.tenure)) {
      ctx.addIssue({ code: 'custom', message: 'tenure is not a valid tenure', path: ['tenure'] })
    }
    if (v.operatingSchedule != null && !isOperatingScheduleKey(v.operatingSchedule)) {
      ctx.addIssue({
        code: 'custom',
        message: 'operatingSchedule is not a valid operating schedule',
        path: ['operatingSchedule'],
      })
    }
    if (v.operationalStatus != null && !isOperationalStatusKey(v.operationalStatus)) {
      ctx.addIssue({
        code: 'custom',
        message: 'operationalStatus is not a valid operational status',
        path: ['operationalStatus'],
      })
    }
    if (v.timeZone != null && !isUsTimeZoneId(v.timeZone)) {
      ctx.addIssue({
        code: 'custom',
        message: 'timeZone is not a supported US time zone',
        path: ['timeZone'],
      })
    }
  })

export type LocationImportRow = z.infer<typeof locationImportRowSchema>
export type LocationImportRowInput = z.input<typeof locationImportRowSchema>

const importActionSchema = z
  .object({
    rowIndex: z.number().int().min(0),
    action: z.enum(['create', 'skip', 'update']),
    targetSlug: slugField.optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.action === 'update' && (v.targetSlug == null || v.targetSlug === '')) {
      ctx.addIssue({
        code: 'custom',
        message: 'targetSlug is required when action is update',
        path: ['targetSlug'],
      })
    }
  })

export const locationImportRequestSchema = z
  .object({
    dryRun: z.boolean(),
    ownerPracticeSlug: z.union([slugField, z.null()]).optional(),
    rows: z.array(locationImportRowSchema).min(1).max(IMPORT_ROW_MAX),
    actions: z.array(importActionSchema).max(IMPORT_ROW_MAX).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (!v.dryRun && (v.actions == null || v.actions.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        message: 'actions are required when dryRun is false',
        path: ['actions'],
      })
    }
  })

export type LocationImportRequest = z.infer<typeof locationImportRequestSchema>

/**
 * Paste-oriented equipment row. Money cells are dollar strings; service converts
 * to cents via normalizeDollarsToCents. `locations` is a delimited ref list.
 */
export const equipmentImportRowSchema = z
  .object({
    category: z.string().trim().min(1, 'category is required'),
    equipmentType: z.string().trim().min(1, 'equipmentType is required'),
    make: cellString,
    model: cellString,
    serialNumber: cellString,
    purchaseCost: cellString,
    currentValue: cellString,
    purchaseDate: cellString,
    warrantyExpiration: cellString,
    condition: cellString,
    isSpare: cellBoolean,
    notes: cellString,
    calibrationDate: cellString,
    calibrationDueDate: cellString,
    assignedToUserSlug: cellString,
    /** Comma- or semicolon-separated location refs (slug | internalCode | name). */
    locations: cellString,
    practice: cellString,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (!isEquipmentCategoryKey(v.category)) {
      ctx.addIssue({ code: 'custom', message: 'category is not a valid equipment category', path: ['category'] })
    }
    if (v.condition != null && !isEquipmentConditionKey(v.condition)) {
      ctx.addIssue({ code: 'custom', message: 'condition is not a valid equipment condition', path: ['condition'] })
    }
    refineCategoryTypeAndCalibration(v, ctx, isEquipmentCategoryKey(v.category) ? v.category : undefined)
  })

export type EquipmentImportRow = z.infer<typeof equipmentImportRowSchema>
export type EquipmentImportRowInput = z.input<typeof equipmentImportRowSchema>

export const equipmentImportRequestSchema = z
  .object({
    dryRun: z.boolean(),
    ownerPracticeSlug: z.union([slugField, z.null()]).optional(),
    rows: z.array(equipmentImportRowSchema).min(1).max(IMPORT_ROW_MAX),
    actions: z.array(importActionSchema).max(IMPORT_ROW_MAX).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (!v.dryRun && (v.actions == null || v.actions.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        message: 'actions are required when dryRun is false',
        path: ['actions'],
      })
    }
  })

export type EquipmentImportRequest = z.infer<typeof equipmentImportRequestSchema>

/** Split a locations cell on comma or semicolon. */
export function splitLocationRefs(raw: string | null | undefined): string[] {
  if (raw == null) return []
  return raw
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}
