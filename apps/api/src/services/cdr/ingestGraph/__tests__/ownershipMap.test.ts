import 'reflect-metadata'
import { describe, expect, it } from 'vitest'
import { getMetadataArgsStorage } from 'typeorm'
import { CdrLineItem } from '../../../../entities/CdrLineItem'
import { CdrPatient } from '../../../../entities/CdrPatient'
import { CdrVisit } from '../../../../entities/CdrVisit'
import {
  mergeCdrPatientFromSunoApiOverlay,
  projectCdrPatientFromSunoV1,
} from '../../../../cdr/adapters/suno/sunoPatientProjections'
import {
  PATIENT_OVERLAY_API_FIELDS,
  assertOwnershipMapComplete,
  columnsOfClass,
  feedMustNotProjectColumns,
} from '../ownershipMap'

function typeormPropertyNames(
  target: typeof CdrPatient | typeof CdrVisit | typeof CdrLineItem,
): string[] {
  return getMetadataArgsStorage()
    .columns.filter((c) => c.target === target)
    .map((c) => c.propertyName)
}

const PATIENT_LIVE_COLUMNS = [
  'id',
  'slug',
  'orgId',
  'sourceCaptureId',
  'ehrSystem',
  'ehrId',
  'noahPatientGuid',
  'noahDeletedAt',
  'noahMergedIntoPatientId',
  'givenName',
  'familyName',
  'middleName',
  'preferredName',
  'displayFullName',
  'title',
  'dateOfBirth',
  'sex',
  'gender',
  'maritalStatus',
  'email',
  'phone',
  'phoneType',
  'secondaryPhone',
  'secondaryPhoneType',
  'addressLine1',
  'addressLine2',
  'city',
  'state',
  'country',
  'postalCode',
  'preferredClinicEhrId',
  'preferredProviderEhrId',
  'preferredCommunicationMethod',
  'doNotEmail',
  'doNotMessage',
  'photoUrl',
  'referralSourceEhrId',
  'referralSourceName',
  'subReferralSourceEhrId',
  'subReferralSourceName',
  'primaryCarePhysicianName',
  'referringPhysicianName',
  'crmSegment',
  'unreadInboundMessageCount',
  'ehrUpdatedAt',
  'ehrCreatedAt',
  'deactivatedAt',
  'csvSourceUpdatedAt',
  'apiSourceUpdatedAt',
  'sharedFieldsSourceUpdatedAt',
  'createdAt',
  'updatedAt',
] as const

const VISIT_LIVE_COLUMNS = [
  'id',
  'slug',
  'orgId',
  'patientId',
  'locationId',
  'providerEhrUserId',
  'appointmentTypeId',
  'sourceCaptureId',
  'ehrSystem',
  'ehrId',
  'ehrProviderId',
  'ehrAppointmentTypeId',
  'scheduledAt',
  'scheduledEndAt',
  'startedAt',
  'visitAnchorAt',
  'visitAnchorDate',
  'endedAt',
  'status',
  'ehrStatusCode',
  'ehrOutcomeCode',
  'outcome',
  'outcomeReason',
  'outcomeNotes',
  'isOpportunity',
  'companionPresent',
  'hearingAidDemoPerformed',
  'companionType',
  'companionName',
  'patientFeedbackRating',
  'patientFeedbackText',
  'referralSourceName',
  'subReferralSourceName',
  'createdByName',
  'assignedTags',
  'notes',
  'ehrUpdatedAt',
  'ehrCreatedAt',
  'deactivatedAt',
  'csvSourceUpdatedAt',
  'apiSourceUpdatedAt',
  'sharedFieldsSourceUpdatedAt',
  'createdAt',
  'updatedAt',
] as const

const LINE_ITEM_LIVE_COLUMNS = [
  'id',
  'slug',
  'orgId',
  'invoiceId',
  'sourceCaptureId',
  'ehrSystem',
  'ehrId',
  'legacyEhrId',
  'description',
  'itemType',
  'itemSubtype',
  'typeCode',
  'subtypeCode',
  'cptCode',
  'quantity',
  'unitAmountCents',
  'totalAmountCents',
  'taxable',
  'taxRate',
  'taxableAmountCents',
  'lineTaxCents',
  'costCents',
  'lineAmountPaidCents',
  'lineAmountAdjustedCents',
  'lineAmountReturnedCents',
  'patientResponsibilityCents',
  'insurerResponsibilityCents',
  'billable',
  'returnedAt',
  'exchangedAt',
  'deliveredAt',
  'serialNumber',
  'tier',
  'referralSource',
  'subReferralSource',
  'manufacturerWarrantyExpiration',
  'lossAndDamageWarrantyExpiration',
  'assignedTags',
  'deactivatedAt',
  'ehrCreatedAt',
  'ehrUpdatedAt',
  'csvSourceUpdatedAt',
  'apiSourceUpdatedAt',
  'sharedFieldsSourceUpdatedAt',
  'createdAt',
  'updatedAt',
] as const

describe('ownership map', () => {
  it('classifies every TypeORM column or fails loud', () => {
    expect(() =>
      assertOwnershipMapComplete('patient', typeormPropertyNames(CdrPatient)),
    ).not.toThrow()
    expect(() => assertOwnershipMapComplete('visit', typeormPropertyNames(CdrVisit))).not.toThrow()
    expect(() =>
      assertOwnershipMapComplete('line_item', typeormPropertyNames(CdrLineItem)),
    ).not.toThrow()
    expect(typeormPropertyNames(CdrPatient).sort()).toEqual([...PATIENT_LIVE_COLUMNS].sort())
    expect(typeormPropertyNames(CdrVisit).sort()).toEqual([...VISIT_LIVE_COLUMNS].sort())
    expect(typeormPropertyNames(CdrLineItem).sort()).toEqual([...LINE_ITEM_LIVE_COLUMNS].sort())
    expect(() =>
      assertOwnershipMapComplete('patient', [...PATIENT_LIVE_COLUMNS, 'mystery']),
    ).toThrow(/unknown patient columns: mystery/)
  })

  it('does not add visit title and classifies ehrOutcomeCode as api', () => {
    expect(columnsOfClass('visit', 'api')).toContain('ehrOutcomeCode')
    expect(columnsOfClass('visit', 'api')).not.toContain('title')
    expect(columnsOfClass('visit', 'csv')).toEqual([
      'outcome',
      'outcomeReason',
      'outcomeNotes',
      'isOpportunity',
      'companionPresent',
      'hearingAidDemoPerformed',
      'companionType',
      'companionName',
      'patientFeedbackRating',
      'patientFeedbackText',
      'referralSourceName',
      'subReferralSourceName',
      'createdByName',
      'assignedTags',
    ])
  })

  it('keeps feedMustNotProject only on lineAmountAdjustedCents', () => {
    expect(feedMustNotProjectColumns('line_item')).toEqual(['lineAmountAdjustedCents'])
    expect(columnsOfClass('line_item', 'csv')).toEqual(
      expect.arrayContaining([
        'costCents',
        'taxableAmountCents',
        'lineAmountReturnedCents',
        'lineAmountAdjustedCents',
        'itemType',
        'itemSubtype',
        'assignedTags',
        'manufacturerWarrantyExpiration',
        'lossAndDamageWarrantyExpiration',
      ]),
    )
  })

  it('treats preferred clinic/provider ehr ids as api', () => {
    expect(columnsOfClass('patient', 'api')).toEqual(
      expect.arrayContaining(['preferredClinicEhrId', 'preferredProviderEhrId']),
    )
  })

  it('patient overlay API-owned fields are a subset of list + overlay projection keys', () => {
    const list = projectCdrPatientFromSunoV1({
      id: 1,
      first_name: 'Ada',
      last_name: 'Lovelace',
      updated_at: '2026-01-01T00:00:00.000Z',
    })
    const overlay = mergeCdrPatientFromSunoApiOverlay({
      preferred_communication_method: 1,
      do_not_email: true,
      do_not_message: false,
      photo: 'https://example.test/p.jpg',
      crm_segment: 1,
      unread_inbound_message_count: 0,
      referral_source: { id: 9, name: 'Web' },
      sub_referral_source: { id: 8, name: 'Ad' },
      primary_care_physician: { full_name: 'Dr A' },
      referring_physician: { full_name: 'Dr B' },
    })
    const union = new Set([...Object.keys(list), ...Object.keys(overlay)])
    for (const field of PATIENT_OVERLAY_API_FIELDS) {
      expect(union.has(field)).toBe(true)
    }
    expect(columnsOfClass('visit', 'api')).toContain('providerEhrUserId')
    expect(union.has('providerEhrUserId')).toBe(false)
  })
})
