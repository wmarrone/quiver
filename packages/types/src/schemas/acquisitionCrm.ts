import { z } from 'zod'
import {
  ACQUISITION_DD_POSTURES,
  ACQUISITION_DD_STEP_STATUSES,
  ACQUISITION_DEAL_STATUSES,
  ACQUISITION_INITIATION_TAGS,
  ACQUISITION_NDA_COVERAGES,
  ACQUISITION_ROFR_CHILD_STATUSES,
  ACQUISITION_ROFR_DISPOSITIONS,
  ACQUISITION_ROFR_TRIGGERS,
  ACQUISITION_SELLER_FORBIDDEN_PATCH_KEYS,
  ACQUISITION_TRI_STATES,
  ACQUISITION_YES_NO,
} from '../acquisitionCrm.js'
import {
  isoDateField,
  nameField,
  optionalNullableEmail,
  trimmedTextFieldNullable,
  usStateField,
} from './_fields.js'

const optionalNullableDate = z.union([isoDateField, z.null()]).optional()
const optionalNullableName = trimmedTextFieldNullable(200)
const optionalNotes = trimmedTextFieldNullable(8000)

export const createAcquisitionDealRequestSchema = z
  .object({
    codename: nameField(80, 'codename is required'),
    legalName: nameField(200, 'legal name is required'),
    dba: optionalNullableName,
    sourceChannel: optionalNullableName,
    brokerName: optionalNullableName,
    brokerCompany: optionalNullableName,
    brokerEmail: optionalNullableEmail,
    brokerUmbrellaNda: z.enum(ACQUISITION_TRI_STATES).optional(),
    sourcedBy: optionalNullableName,
    sourcedOn: optionalNullableDate,
    ownerName: optionalNullableName,
    locationCount: z.number().int().min(0).max(9999).optional(),
    states: z.array(usStateField).max(60).optional(),
    ownershipType: optionalNullableName,
    initiationTag: z.enum(ACQUISITION_INITIATION_TAGS),
    primarySellerContactName: optionalNullableName,
    primarySellerContactRole: optionalNullableName,
    primarySellerContactEmail: optionalNullableEmail,
    notes: optionalNotes,
    ndaCoverage: z.enum(ACQUISITION_NDA_COVERAGES).optional(),
    ndaSigned: z.enum(ACQUISITION_YES_NO).optional(),
    ndaSignedOn: optionalNullableDate,
    ndaRequesting: z.boolean().optional(),
    loiSigned: z.enum(ACQUISITION_YES_NO).optional(),
    loiSignedOn: optionalNullableDate,
  })
  .strict()

export const patchAcquisitionDealRequestSchema = z
  .object({
    codename: nameField(80, 'codename is required').optional(),
    legalName: nameField(200, 'legal name is required').optional(),
    dba: optionalNullableName,
    sourceChannel: optionalNullableName,
    brokerName: optionalNullableName,
    brokerCompany: optionalNullableName,
    brokerEmail: optionalNullableEmail,
    brokerUmbrellaNda: z.enum(ACQUISITION_TRI_STATES).optional(),
    sourcedBy: optionalNullableName,
    sourcedOn: optionalNullableDate,
    ownerName: optionalNullableName,
    locationCount: z.number().int().min(0).max(9999).optional(),
    states: z.array(usStateField).max(60).optional(),
    ownershipType: optionalNullableName,
    initiationTag: z.enum(ACQUISITION_INITIATION_TAGS).optional(),
    primarySellerContactName: optionalNullableName,
    primarySellerContactRole: optionalNullableName,
    primarySellerContactEmail: optionalNullableEmail,
    notes: optionalNotes,
    ndaCoverage: z.enum(ACQUISITION_NDA_COVERAGES).optional(),
    ndaSigned: z.enum(ACQUISITION_YES_NO).optional(),
    ndaSignedOn: optionalNullableDate,
    ndaRequesting: z.boolean().optional(),
    loiSigned: z.enum(ACQUISITION_YES_NO).optional(),
    loiSignedOn: optionalNullableDate,
    rofrDisposition: z.enum(ACQUISITION_ROFR_DISPOSITIONS).optional(),
  })
  .strict()

export const setAcquisitionDealStatusRequestSchema = z
  .object({
    status: z.enum(ACQUISITION_DEAL_STATUSES),
    reason: trimmedTextFieldNullable(500),
    revisit: z.boolean().optional(),
  })
  .strict()

export const createAcquisitionRofrRequestSchema = z
  .object({
    holder: nameField(200, 'holder is required'),
    trigger: z.enum(ACQUISITION_ROFR_TRIGGERS),
    status: z.enum(ACQUISITION_ROFR_CHILD_STATUSES).optional(),
    noticeOn: optionalNullableDate,
    exerciseWindowEndOn: optionalNullableDate,
    closeByOn: optionalNullableDate,
  })
  .strict()

export const patchAcquisitionRofrRequestSchema = z
  .object({
    holder: nameField(200, 'holder is required').optional(),
    trigger: z.enum(ACQUISITION_ROFR_TRIGGERS).optional(),
    status: z.enum(ACQUISITION_ROFR_CHILD_STATUSES).optional(),
    noticeOn: optionalNullableDate,
    exerciseWindowEndOn: optionalNullableDate,
    closeByOn: optionalNullableDate,
  })
  .strict()

export const patchAcquisitionDdStepRequestSchema = z
  .object({
    title: nameField(200, 'title is required').optional(),
    posture: z.enum(ACQUISITION_DD_POSTURES).optional(),
    status: z.enum(ACQUISITION_DD_STEP_STATUSES).optional(),
  })
  .strict()

export const sellerPatchAcquisitionDealRequestSchema = z
  .object({
    legalName: nameField(200, 'practice name is required').optional(),
    dba: optionalNullableName,
    primarySellerContactName: optionalNullableName,
    primarySellerContactRole: optionalNullableName,
    primarySellerContactEmail: optionalNullableEmail,
  })
  .strict()
  .superRefine((value, ctx) => {
    for (const key of ACQUISITION_SELLER_FORBIDDEN_PATCH_KEYS) {
      if (Object.prototype.hasOwnProperty.call(value, key)) {
        ctx.addIssue({
          code: 'custom',
          message: 'This field cannot be changed from Apex.',
          path: [key],
        })
      }
    }
  })

export const sellerClaimRequestSchema = z
  .object({
    token: z.string().min(8).max(256),
  })
  .strict()

export type CreateAcquisitionDealRequest = z.output<typeof createAcquisitionDealRequestSchema>
export type PatchAcquisitionDealRequest = z.output<typeof patchAcquisitionDealRequestSchema>
export type SetAcquisitionDealStatusRequest = z.output<typeof setAcquisitionDealStatusRequestSchema>
export type CreateAcquisitionRofrRequest = z.output<typeof createAcquisitionRofrRequestSchema>
export type PatchAcquisitionRofrRequest = z.output<typeof patchAcquisitionRofrRequestSchema>
export type PatchAcquisitionDdStepRequest = z.output<typeof patchAcquisitionDdStepRequestSchema>
export type SellerPatchAcquisitionDealRequest = z.output<
  typeof sellerPatchAcquisitionDealRequestSchema
>
export type SellerClaimRequest = z.output<typeof sellerClaimRequestSchema>
