export { isRecord } from './guards'
export {
  SunoClient,
  SunoAuthError,
  SunoClientError,
  SunoError,
  SunoRateLimitError,
  SunoServerError,
  formatSunoProbeError,
} from './SunoClient'
export type {
  SunoConnectionProbeResult,
  SunoConnectionProbes,
  SunoObservedPractice,
  SunoProbeOutcome,
} from './SunoClient'
export {
  SUNO_APPOINTMENT_TYPE_V1_HASH_VERSION,
  buildSunoAppointmentTypeV1HashInput,
  hashSunoAppointmentTypeV1Payload,
} from './sunoAppointmentTypeHashRecipe'
export {
  projectCdrAppointmentTypeFromSunoV1,
  parseHmsToSeconds,
} from './sunoAppointmentTypeProjections'
export {
  SUNO_APPOINTMENT_V1_HASH_VERSION,
  buildSunoAppointmentV1HashInput,
  hashSunoAppointmentV1Payload,
} from './sunoAppointmentHashRecipe'
export {
  extractSunoAppointmentClinicEhrId,
  extractSunoAppointmentPatientEhrId,
  extractSunoAppointmentProviderEhrId,
  extractSunoAppointmentTypeEhrId,
  projectCdrVisitFromSunoAppointmentV1,
} from './sunoAppointmentProjections'
export {
  SUNO_CLINIC_V1_HASH_VERSION,
  buildSunoClinicV1HashInput,
  hashSunoClinicV1Payload,
} from './sunoClinicHashRecipe'
export { projectLocationFromSunoClinicV1 } from './sunoClinicProjections'
export type { SunoClinicProjection, SunoClinicLocationSeed } from './sunoClinicProjections'
export {
  SUNO_EHR_USER_V1_HASH_VERSION,
  buildSunoEhrUserV1HashInput,
  hashSunoEhrUserV1Payload,
} from './sunoEhrUserHashRecipe'
export { projectCdrEhrUserFromSunoV1 } from './sunoEhrUserProjections'
export {
  SUNO_INSURANCE_POLICY_V1_HASH_VERSION,
  buildSunoInsurancePolicyV1HashInput,
  hashSunoInsurancePolicyV1Payload,
} from './sunoInsurancePolicyHashRecipe'
export {
  SUNO_DEVICE_V1_HASH_VERSION,
  buildSunoDeviceV1HashInput,
  hashSunoDeviceV1Payload,
} from './sunoDeviceHashRecipe'
export {
  buildSunoDeviceSlimCapture,
  extractSunoDevicePatientEhrId,
  projectCdrPatientDeviceFromSunoV1,
} from './sunoDeviceProjections'
export {
  buildNoahDeviceEnrichmentFromAction,
  mergeNoahEnrichmentIntoDevice,
  modelsMatch,
} from './sunoNoahDeviceEnrichment'
export {
  buildSunoNoahActionSlimCapture,
  buildSunoNoahSessionMeta,
  type SunoNoahActionSlimCapture,
} from './sunoNoahActionSlimCapture'
export {
  SUNO_NOAH_ACTION_V1_HASH_VERSION,
  buildSunoNoahActionV1HashInput,
  hashSunoNoahActionV1Capture,
} from './sunoNoahActionHashRecipe'
export {
  decodePrivateBlobFromAction,
  decodeSunoNoahAction,
  extractSunoNoahActionDate,
  extractSunoNoahActionId,
  extractSunoNoahDataType,
  type NoahDecodeResult,
  type NoahDecodeSource,
} from './sunoNoahXmlDecode'
export {
  enrichAudgFromPrivateBlob,
  projectAudgFromPrivateData,
  scoreAudgProjection,
  shouldEnrichFromPrivateBlob,
} from './sunoNoahPrivateAudiogramProjections'
export {
  routeSunoNoahDataType,
  isNoahDeviceDataType,
  isNoahMeasureDataType,
} from './sunoNoahDataTypeMap'
export {
  earSideFromAudMeasurementConditions,
  projectAudgFromHimsa,
  projectRemsFromHimsa,
  projectTympFromHimsa,
  projectSpchFromVendor,
  projectUslgFromMetadata,
  extractSerialFromMeasureData,
  isAidedHearingInstrumentCondition,
  isAidedMeasure,
} from './sunoNoahHimsaProjections'
export { buildMeasureCaptureFromNoahAction } from './sunoPatientMeasureProjections'
export { buildFittingMeasureFromNoahAction } from './sunoFittingMeasureProjections'
export {
  fitgMeasureEhrId,
  projectFitgFromNormalized,
  fitgDataV1Schema,
  type FitgDataV1,
} from './sunoNoahFittingProjections'
export { mergeNoahNormalized, mergeNoahRecord } from './sunoNoahBlobDecode'
export {
  earSideKeyFromDataType,
  earSideKeyFromDescription,
  earSideKeyToCode,
  extractEarSideFromNormalized,
  sunoEarLetterToCode,
  type EarSideKey,
} from './sunoEarSide'
export {
  SUNO_SALE_ITEM_V1_HASH_VERSION,
  buildSunoSaleItemV1HashInput,
  hashSunoSaleItemV1Payload,
} from './sunoSaleItemHashRecipe'
export { projectCdrLineItemFromSunoSaleItemV1 } from './sunoSaleItemProjections'
export { sunoSaleIdToInvoiceEhrId } from './sunoSaleItemResolve'
export {
  SUNO_INVOICE_CSV_V1_HASH_VERSION,
  buildSunoInvoiceCsvSlimCapture,
  buildSunoInvoiceCsvV1HashInput,
  hashSunoInvoiceCsvV1Payload,
} from './sunoInvoiceCsvHashRecipe'
export {
  projectCdrInvoiceFromSunoCsv,
  projectCdrLineItemFromSunoCsv,
  sumInvoiceLineTotalsCents,
  sunoCsvInvoiceStatusToKey,
} from './sunoInvoiceProjections'
export {
  SUNO_LINE_ITEMS_CSV_COLUMNS,
  SunoLineItemsCsvParseError,
  buildLineBaseKey,
  lineEhrIdForCsvLine,
  parseSunoLineItemsCsv,
  type ParsedSunoLineItemsCsv,
  type SunoCsvInvoicePayload,
  type SunoCsvLinePayload,
} from './sunoLineItemsCsvParser'
export {
  parseSunoCsvBoolean,
  parseSunoCsvDateToIso,
  parseSunoCsvDateToUtcDate,
  parseSunoCsvMoneyToCents,
} from './sunoCsvValueParsers'
export {
  SUNO_TAG_V1_HASH_VERSION,
  buildSunoTagV1HashInput,
  hashSunoTagV1Payload,
} from './sunoTagHashRecipe'
export { projectCdrTagFromSunoV1 } from './sunoTagProjections'
export {
  SUNO_MANAGED_CARE_PLAN_V1_HASH_VERSION,
  buildSunoManagedCarePlanV1HashInput,
  hashSunoManagedCarePlanV1Payload,
} from './sunoManagedCarePlanHashRecipe'
export { projectCdrManagedCarePlanFromSunoV1 } from './sunoManagedCarePlanProjections'
export {
  SUNO_REFERRAL_SOURCE_V1_HASH_VERSION,
  buildSunoReferralSourceV1HashInput,
  hashSunoReferralSourceV1Payload,
} from './sunoReferralSourceHashRecipe'
export { projectCdrReferralSourceFromSunoV1 } from './sunoReferralSourceProjections'
export {
  buildMetadataReferenceCache,
  resolveAppointmentTypeName,
  resolveClinicId,
  resolveInsurerName,
  resolveManagedCarePlanName,
  resolveReferralSourceName,
  resolveStaffName,
  resolveTagName,
  staffNameIndexKeys,
} from './sunoMetadataReferenceResolve'
export type { MetadataReferenceCache } from './sunoMetadataReferenceResolve'
export {
  SUNO_PATIENT_V1_HASH_VERSION,
  buildSunoPatientV1HashInput,
  canonicalizeJson,
  hashSunoPatientV1Payload,
} from './sunoPatientHashRecipe'
export {
  extractSunoPolicyPatientEhrId,
  mergeCdrPatientFromSunoApiOverlay,
  projectCdrPatientFromSunoV1,
  projectCdrPatientPolicyFromSunoInsuranceV1,
  projectManagedCarePolicyFromSunoApi,
} from './sunoPatientProjections'
export {
  SUNO_CODE_SET_VERSION,
  SUNO_APPOINTMENT_STATUSES,
  SUNO_APPOINTMENT_STATUS_BY_CODE,
  SUNO_COMMUNICATION_METHODS,
  SUNO_COMMUNICATION_METHOD_BY_CODE,
  SUNO_CONTACT_RELATIONSHIPS,
  SUNO_CONTACT_RELATIONSHIP_BY_CODE,
  SUNO_CRM_SEGMENTS,
  SUNO_CRM_SEGMENT_BY_CODE,
  SUNO_MARITAL_STATUSES,
  SUNO_MARITAL_STATUS_BY_CODE,
  SUNO_PAYER_TYPES,
  SUNO_PAYER_TYPE_BY_CODE,
  SUNO_PERSON_TITLES,
  SUNO_PERSON_TITLE_BY_CODE,
  SUNO_PHONE_TYPES,
  SUNO_PHONE_TYPE_BY_CODE,
  SUNO_POLICYHOLDER_RELATIONSHIPS,
  SUNO_POLICYHOLDER_RELATIONSHIP_BY_CODE,
  SUNO_POLICY_RANKS,
  SUNO_POLICY_RANK_BY_CODE,
  SUNO_POLICY_TYPES,
  SUNO_POLICY_TYPE_BY_CODE,
  sunoAppointmentStatusToQuiverKey,
  sunoAppointmentStatusToVisitStatusKey,
  sunoCommunicationMethodToQuiverCode,
  sunoCommunicationMethodToQuiverKey,
  sunoContactRelationshipToQuiverCode,
  sunoContactRelationshipToQuiverKey,
  sunoCrmSegmentToQuiverCode,
  sunoCrmSegmentToQuiverKey,
  sunoMaritalStatusToQuiverCode,
  sunoMaritalStatusToQuiverKey,
  sunoPayerTypeToQuiverCode,
  sunoPayerTypeToQuiverKey,
  sunoPersonTitleToQuiverCode,
  sunoPersonTitleToQuiverKey,
  sunoPhoneTypeToQuiverCode,
  sunoPhoneTypeToQuiverKey,
  sunoPolicyholderRelationshipToQuiverCode,
  sunoPolicyholderRelationshipToQuiverKey,
  sunoPolicyRankToQuiverCode,
  sunoPolicyRankToQuiverKey,
  sunoPolicyTypeToQuiverCode,
  sunoPolicyTypeToQuiverKey,
  type SunoCodeEntry,
} from './sunoCodeSets'
