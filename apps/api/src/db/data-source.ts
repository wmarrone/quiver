import 'dotenv/config'
import 'reflect-metadata'
import { readFileSync } from 'node:fs'
import { DataSource } from 'typeorm'
import {
  AuditLog,
  AuthDomain,
  AuthDomainOrgMembership,
  AuthOtpAttempt,
  GuestVerificationAttempt,
  RateLimitHit,
  WorkflowDefinition,
  WorkflowAssignment,
  WorkflowAssignmentItem,
  WorkflowResponse,
  WorkflowAccessGrant,
  ConsentDocument,
  ConsentApproval,
  ConsentDocumentVersion,
  ConsentServed,
  ConsentDecision,
  ConsentWithdrawal,
  QuestionnaireAttestation,
  CdrAppointmentType,
  CdrEhrUser,
  CdrManagedCarePlan,
  CdrReferralSource,
  CdrTag,
  CdrIngestionRun,
  CdrInvoice,
  CdrLineItem,
  CdrFeeMapping,
  CdrAdjustmentTypeMapping,
  CdrConcessionMappingRevision,
  CdrPayment,
  CdrAdjustment,
  CdrPatient,
  CdrPatientDevice,
  CdrPatientMeasure,
  CdrPatientPolicy,
  CdrSourceCapture,
  CdrVisit,
  OrgEhrConnection,
  NoahEsConnection,
  NoahEsAuthorizationRequest,
  NoahEsEvent,
  NoahEsWriteEcho,
  NoahEsActionLocator,
  NoahEsGuidTombstone,
  NoahEsActionTombstone,
  CdrOrgIngestLease,
  CdrIngestAcquireLatch,
  CdrVisitWindowTickLease,
  CdrIntakeFormAssignment,
  CdrIntakeMappingVersion,
  CdrIntakeDriftEvent,
  CdrIntakeSnapshot,
  CdrIntakeSnapshotLink,
  CdrIntakeSyncState,
  CdrIntakeVisitDayLease,
  CdrInboundDrop,
  CdrInboundFile,
  CdrSunoSplitLease,
  SageExportAllowlistEntry,
  SageExportPublish,
  SageExportPublishLease,
  ExpressSession,
  FeatureDefault,
  PlatformSetting,
  Contact,
  Document,
  ExternalCredential,
  ExternalCredentialRotation,
  AssistantOauthGrant,
  AssistantOauthTransaction,
  AssistantDeactivateToken,
  AssistantWriteIdempotency,
  Equipment,
  EquipmentLocation,
  OpsLicense,
  OpsLicenseLocation,
  OpsLicensePractice,
  StaffLicense,
  StaffProfile,
  Location,
  LocationEhrLink,
  LocationHours,
  LocationTag,
  LocationTagAssignment,
  OperatingUnit,
  OperatingUnitMemberLocation,
  OperatingUnitMemberUnit,
  Org,
  OrgFeatureGrant,
  OrgOperationalProfile,
  OrgRelationship,
  User,
  UserFeatureAssignment,
  UserFeatureAssignmentPractice,
  UserLocation,
  UserOperatingUnitGrant,
  UserOrgMembership,
  Vendor,
  VendorContract,
  VendorContractRentStep,
  VendorContractLocation,
  VendorContractPractice,
  VcpPlan,
  VcpPlanFrozenMonth,
  VcpPlanGroup,
  VcpPlanRevision,
  VcpPlanUnit,
  ScheduledWorkItem,
  CohortRecomputeReceipt,
  MarketingSupportList,
  MarketingSupportListDelivery,
  MarketingSupportListDownloadGrant,
  MarketingSupportListGuestDownload,
  MarketingSupportListGuestDownloadRun,
  MarketingGuestOtpAttempt,
  MarketingSupportListMembership,
  MarketingSupportListRun,
  CarePresenterSession,
  CarePresenterScreenShown,
  CareVisitWorkspace,
  PlatformJobRun,
} from '../entities'
import { InitialSchema1745644800000 } from '../migrations/1745644800000-InitialSchema'
import { BootstrapArrowAudiology1745644800001 } from '../migrations/1745644800001-BootstrapArrowAudiology'
import { PracticeOwnershipAndHipaa1745644800002 } from '../migrations/1745644800002-PracticeOwnershipAndHipaa'
import { UserIsProvider1745644800003 } from '../migrations/1745644800003-UserIsProvider'
import { FeatureAccessTables1745644800004 } from '../migrations/1745644800004-FeatureAccessTables'
import { FixPlatformDomainPerEnv1745644800005 } from '../migrations/1745644800005-FixPlatformDomainPerEnv'
import { RealignPlatformDomainAfterEnvFix1745644800006 } from '../migrations/1745644800006-RealignPlatformDomainAfterEnvFix'
import { CollapseAppLayerAndImpersonation1745644800007 } from '../migrations/1745644800007-CollapseAppLayerAndImpersonation'
import { AuthDomainEmailOtpAndOtpAttempt1745644800008 } from '../migrations/1745644800008-AuthDomainEmailOtpAndOtpAttempt'
import { OrgRepresentsPracticeBusinessAndHoldingContext1745644800009 } from '../migrations/1745644800009-OrgRepresentsPracticeBusinessAndHoldingContext'
import { AuthDomainOrgMembership1745644800010 } from '../migrations/1745644800010-AuthDomainOrgMembership'
import { UserOrgMembership1745644800011 } from '../migrations/1745644800011-UserOrgMembership'
import { OrgIsPracticeGroup1745644800012 } from '../migrations/1745644800012-OrgIsPracticeGroup'
import { VcpCalculatorFeature1745644800013 } from '../migrations/1745644800013-VcpCalculatorFeature'
import { CdrInitialSchema1745645100001 } from '../migrations/1745645100001-CdrInitialSchema'
import { OrgEhrConnectionFields1745645100003 } from '../migrations/1745645100002-OrgEhrConnectionFields'
import { OrgEhrConnectionTable1745645100003 } from '../migrations/1745645100003-OrgEhrConnectionTable'
import { CdrClinicAndEhrUser1745645100004 } from '../migrations/1745645100004-CdrClinicAndEhrUser'
import { CdrClinicalReviewFeature1745645100005 } from '../migrations/1745645100005-CdrClinicalReviewFeature'
import { LocationEhrProjectionAndDropCdrClinic1745645100006 } from '../migrations/1745645100006-LocationEhrProjectionAndDropCdrClinic'
import { UserOrgMembershipEhrUser1745645100007 } from '../migrations/1745645100007-UserOrgMembershipEhrUser'
import { CdrVisitAndAppointmentType1745645100008 } from '../migrations/1745645100008-CdrVisitAndAppointmentType'
import { OrgEhrConnectionHarvestState1745645100009 } from '../migrations/1745645100009-OrgEhrConnectionHarvestState'
import { CdrPatientDevice1745645100010 } from '../migrations/1745645100010-CdrPatientDevice'
import { CdrPatientMeasure1745645100011 } from '../migrations/1745645100011-CdrPatientMeasure'
import { BullseyeViewerFeature1745645100012 } from '../migrations/1745645100012-BullseyeViewerFeature'
import { BullseyeSimulatorFeature1745645100013 } from '../migrations/1745645100013-BullseyeSimulatorFeature'
import { CdrInvoiceAndLineItem1745645100014 } from '../migrations/1745645100014-CdrInvoiceAndLineItem'
import { CdrInvoiceBillingProjectionFields1745645100015 } from '../migrations/1745645100015-CdrInvoiceBillingProjectionFields'
import { CdrPayment1745645100016 } from '../migrations/1745645100016-CdrPayment'
import { FinancialDashboardFeatures1745645100017 } from '../migrations/1745645100017-FinancialDashboardFeatures'
import { OperationalFeatures1745645100018 } from '../migrations/1745645100018-OperationalFeatures'
import { CdrPatientNoahPatientGuid1745645100019 } from '../migrations/1745645100019-CdrPatientNoahPatientGuid'
import { NoahMeasureEhrIdToActionGuid1745645100020 } from '../migrations/1745645100020-NoahMeasureEhrIdToActionGuid'
import { VcpPlannerFeature1745645100021 } from '../migrations/1745645100021-VcpPlannerFeature'
import { CdrPatientDeviceTypeSubtype1745645100022 } from '../migrations/1745645100022-CdrPatientDeviceTypeSubtype'
import { CdrProductTypeCodes1745645100023 } from '../migrations/1745645100023-CdrProductTypeCodes'
import { CdrManagedCarePlanIndexes1745645100024 } from '../migrations/1745645100024-CdrManagedCarePlanIndexes'
import { RptLocationMonthlyHours } from '../entities/RptLocationMonthlyHours'
import { RptOrgMonthlyCohortMaterialized } from '../entities/RptOrgMonthlyCohortMaterialized'
import { RptOrgMonthlyCohortMember } from '../entities/RptOrgMonthlyCohortMember'
import { RptOrgCohortRecomputeLock } from '../entities/RptOrgCohortRecomputeLock'
import { RptProviderLocationAssignment } from '../entities/RptProviderLocationAssignment'
import { RptOrgPlannerMetricSnapshot } from '../entities/RptOrgPlannerMetricSnapshot'
import { RptOrgLocationMonthlyKpiSnapshot } from '../entities/RptOrgLocationMonthlyKpiSnapshot'
import { VcpPlan1745645100057 } from '../migrations/1745645100057-VcpPlan'
import { LocationsManagePortfolioDefaults1745645100058 } from '../migrations/1745645100058-LocationsManagePortfolioDefaults'
import { RevertLocationsManagePortfolioDefaults1745645100059 } from '../migrations/1745645100059-RevertLocationsManagePortfolioDefaults'
import { RateLimitHit1745645100060 } from '../migrations/1745645100060-RateLimitHit'
import { OperationalMoneyToCents1745645100061 } from '../migrations/1745645100061-OperationalMoneyToCents'
import { PhoneExtColumns1745645100062 } from '../migrations/1745645100062-PhoneExtColumns'
import { LocationInternalCodeUnique1745645100063 } from '../migrations/1745645100063-LocationInternalCodeUnique'
import { ExternalCredential1745645100064 } from '../migrations/1745645100064-ExternalCredential'
import { OperatingUnitAndLocationTag1745645100065 } from '../migrations/1745645100065-OperatingUnitAndLocationTag'
import { OperatingUnitOrgCodeUnique1745645100066 } from '../migrations/1745645100066-OperatingUnitOrgCodeUnique'
import { UserOperatingUnitGrant1745645100067 } from '../migrations/1745645100067-UserOperatingUnitGrant'
import { RetireFranchiseAndBuyingGroup1745645100068 } from '../migrations/1745645100068-RetireFranchiseAndBuyingGroup'
import { OperatingUnitGroupMembers1745645100069 } from '../migrations/1745645100069-OperatingUnitGroupMembers'
import { OrgFeatureGrantFreeze1745645100070 } from '../migrations/1745645100070-OrgFeatureGrantFreeze'
import { NetworkClinicalTemplate1745645100071 } from '../migrations/1745645100071-NetworkClinicalTemplate'
import { RetireAcquisitionsFeatures1745645100072 } from '../migrations/1745645100072-RetireAcquisitionsFeatures'
import { AddOrgScopedSecretCiphertext1745645100073 } from '../migrations/1745645100073-AddOrgScopedSecretCiphertext'
import { DropOrgScopedSecretArns1745645100074 } from '../migrations/1745645100074-DropOrgScopedSecretArns'
import { PlatformSetting1745645100075 } from '../migrations/1745645100075-PlatformSetting'
import { CdrLineItemSaleContextFields1745645100076 } from '../migrations/1745645100076-CdrLineItemSaleContextFields'
import { OrgEhrConnectionAutoSync1745645100077 } from '../migrations/1745645100077-OrgEhrConnectionAutoSync'
import { CdrPatientOrgFamilyGivenIndex1745645100078 } from '../migrations/1745645100078-CdrPatientOrgFamilyGivenIndex'
import { CdrPatientOrgEhrIdIndex1745645100079 } from '../migrations/1745645100079-CdrPatientOrgEhrIdIndex'
import { OrgEhrConnectionPendingFullResync1745645100080 } from '../migrations/1745645100080-OrgEhrConnectionPendingFullResync'
import { CdrOrgIngestLease1745645100081 } from '../migrations/1745645100081-CdrOrgIngestLease'
import { CdrPatientMeasureNoahSource1745645100082 } from '../migrations/1745645100082-CdrPatientMeasureNoahSource'
import { CdrMetadataReferenceTables1745645100083 } from '../migrations/1745645100083-CdrMetadataReferenceTables'
import { LocationEhrLinkCdrPrimary1745645100084 } from '../migrations/1745645100084-LocationEhrLinkCdrPrimary'
import { CdrSunoInboundSplitLog1745645100085 } from '../migrations/1745645100085-CdrSunoInboundSplitLog'
import { SageExportAllowlistAndPublish1745645100086 } from '../migrations/1745645100086-SageExportAllowlistAndPublish'
import { CdrInboundDropHeaderLine1745645100087 } from '../migrations/1745645100087-CdrInboundDropHeaderLine'
import { CdrEqualTrustTripletAndPatientCsvGate1745645100088 } from '../migrations/1745645100088-CdrEqualTrustTripletAndPatientCsvGate'
import { OrgEhrPracticeUniqueAndFeedImport1745645100089 } from '../migrations/1745645100089-OrgEhrPracticeUniqueAndFeedImport'
import { CdrBillingFeedAndRemap1745645100090 } from '../migrations/1745645100090-CdrBillingFeedAndRemap'
import { CdrBillingRemapCursor1745645100091 } from '../migrations/1745645100091-CdrBillingRemapCursor'
import { CdrLineItemPayerSplit1745645100092 } from '../migrations/1745645100092-CdrLineItemPayerSplit'
import { CdrInboundDropHeaderLineText1745645100093 } from '../migrations/1745645100093-CdrInboundDropHeaderLineText'
import { OrgEhrConnectionPendingFileImport1745645100094 } from '../migrations/1745645100094-OrgEhrConnectionPendingFileImport'
import { CdrPatientDeviceHearingAidFeed1745645100095 } from '../migrations/1745645100095-CdrPatientDeviceHearingAidFeed'
import { CdrInboundFileUnattachedRowCount1745645100096 } from '../migrations/1745645100096-CdrInboundFileUnattachedRowCount'
import { CdrInboundFileReprocessRequestedAt1745645100097 } from '../migrations/1745645100097-CdrInboundFileReprocessRequestedAt'
import { VcpCivilDateAxis1745645100098 } from '../migrations/1745645100098-VcpCivilDateAxis'
import { ScheduledWorkItem1745645100099 } from '../migrations/1745645100099-ScheduledWorkItem'
import { ScheduledWorkItemResultCounts1745645100100 } from '../migrations/1745645100100-ScheduledWorkItemResultCounts'
import { VcpPlanFreeze1745645100101 } from '../migrations/1745645100101-VcpPlanFreeze'
import { CdrLineItemProductCodesFromLabels1745645100102 } from '../migrations/1745645100102-CdrLineItemProductCodesFromLabels'
import { MarketingSupportLists1745645100103 } from '../migrations/1745645100103-MarketingSupportLists'
import { MarketingSupportListDelivery1745645100104 } from '../migrations/1745645100104-MarketingSupportListDelivery'
import { MarketingGuestOtpGrant1745645100105 } from '../migrations/1745645100105-MarketingGuestOtpGrant'
import { NoahEsConnection1745645100106 } from '../migrations/1745645100106-NoahEsConnection'
import { NoahEsSystemToken1745645100107 } from '../migrations/1745645100107-NoahEsSystemToken'
import { NoahEsTenantEntry1745645100108 } from '../migrations/1745645100108-NoahEsTenantEntry'
import { NoahEsReadProbe1745645100109 } from '../migrations/1745645100109-NoahEsReadProbe'
import { NoahEsDropApprovalLink1745645100110 } from '../migrations/1745645100110-NoahEsDropApprovalLink'
import { NoahEsClearIssuedRequestState1745645100111 } from '../migrations/1745645100111-NoahEsClearIssuedRequestState'
import { NoahEsWebhooks1745645100112 } from '../migrations/1745645100112-NoahEsWebhooks'
import { NoahEsActionLocator1745645100113 } from '../migrations/1745645100113-NoahEsActionLocator'
import { NoahEsEventCreatedIndex1745645100114 } from '../migrations/1745645100114-NoahEsEventCreatedIndex'
import { NoahEsCertFollowup1745645100115 } from '../migrations/1745645100115-NoahEsCertFollowup'
import { AssistantOauthGrant1745645100116 } from '../migrations/1745645100116-AssistantOauthGrant'
import { RptOrgCohortRecomputeLock1745645100117 } from '../migrations/1745645100117-RptOrgCohortRecomputeLock'
import { CohortDefinitionVersion1745645100118 } from '../migrations/1745645100118-CohortDefinitionVersion'
import { CohortRecomputeReceipt1745645100119 } from '../migrations/1745645100119-CohortRecomputeReceipt'
import { ScheduledWorkActingAs1745645100120 } from '../migrations/1745645100120-ScheduledWorkActingAs'
import { CdrLineItemDeliveryDates1745645100121 } from '../migrations/1745645100121-CdrLineItemDeliveryDates'
import { QuestionnaireDotPathFormat1745645100122 } from '../migrations/1745645100122-QuestionnaireDotPathFormat'
import { RptOrgLocationMonthlyKpiSnapshot1745645100123 } from '../migrations/1745645100123-RptOrgLocationMonthlyKpiSnapshot'
import { VcpPlanHydrationVersion1745645100124 } from '../migrations/1745645100124-VcpPlanHydrationVersion'
import { VcpPlanFrozenMonthActiveAddr1745645100125 } from '../migrations/1745645100125-VcpPlanFrozenMonthActiveAddr'
import { CdrAdjustmentTypeMapping1745645100126 } from '../migrations/1745645100126-CdrAdjustmentTypeMapping'
import { MarketingMembershipFirstAddedRun1745645100127 } from '../migrations/1745645100127-MarketingMembershipFirstAddedRun'
import { MarketingMembershipFirstAddedRunBackfill1745645100128 } from '../migrations/1745645100128-MarketingMembershipFirstAddedRunBackfill'
import { MarketingGuestDownloadHistory1745645100129 } from '../migrations/1745645100129-MarketingGuestDownloadHistory'
import { AssistantGrantScopeLevel1745645100130 } from '../migrations/1745645100130-AssistantGrantScopeLevel'
import { AssistantWriteIdempotency1745645100131 } from '../migrations/1745645100131-AssistantWriteIdempotency'
import { AssistantDeactivateToken1745645100132 } from '../migrations/1745645100132-AssistantDeactivateToken'
import { SoftDeleteEdgesOfDeactivatedOrgs1745645100133 } from '../migrations/1745645100133-SoftDeleteEdgesOfDeactivatedOrgs'
import { ConsentDocuments1745645100134 } from '../migrations/1745645100134-ConsentDocuments'
import { DocumentUploadPin1745645100135 } from '../migrations/1745645100135-DocumentUploadPin'
import { NoahEsParseRejections1745645100136 } from '../migrations/1745645100136-NoahEsParseRejections'
import { CarePresenterSessions1745645100137 } from '../migrations/1745645100137-CarePresenterSessions'
import { CarePresenterActingAsUser1745645100138 } from '../migrations/1745645100138-CarePresenterActingAsUser'
import { PracticeGroupRoles1745645100139 } from '../migrations/1745645100139-PracticeGroupRoles'
import { UserFeatureAssignments1745645100140 } from '../migrations/1745645100140-UserFeatureAssignments'
import { IwmsNetworkAssignedFlip1745645100141 } from '../migrations/1745645100141-IwmsNetworkAssignedFlip'
import { OperatorAgentPlatformTables1745645100142 } from '../migrations/1745645100142-OperatorAgentPlatformTables'
import { QuestionnaireAttestation1745645100143 } from '../migrations/1745645100143-QuestionnaireAttestation'
import { RetireConsentFeatureKeysAndApproval1745645100144 } from '../migrations/1745645100144-RetireConsentFeatureKeysAndApproval'
import { CareVisitWorkspace1745645100145 } from '../migrations/1745645100145-CareVisitWorkspace'
import { CdrVisitWindowSupport1745645100146 } from '../migrations/1745645100146-CdrVisitWindowSupport'
import { StaffLicensureAndProfile1745645100147 } from '../migrations/1745645100147-StaffLicensureAndProfile'
import { OperationalStaffManageFeature1745645100148 } from '../migrations/1745645100148-OperationalStaffManageFeature'
import { FinancialPersonAssignmentBackfill1745645100149 } from '../migrations/1745645100149-FinancialPersonAssignmentBackfill'
import { WorkflowDefinitionAssignable1745645100150 } from '../migrations/1745645100150-WorkflowDefinitionAssignable'
import { AddCdrIntakeImportTables1745645100151 } from '../migrations/1745645100151-AddCdrIntakeImportTables'
import { VendorContractRentSteps1745645100152 } from '../migrations/1745645100152-VendorContractRentSteps'
import { CdrVisitOrgScheduledActive1745645100025 } from '../migrations/1745645100025-CdrVisitOrgScheduledActive'
import { RptProviderHours1745645100026 } from '../migrations/1745645100026-RptProviderHours'
import { LocationOpenedOn1745645100027 } from '../migrations/1745645100027-LocationOpenedOn'
import { CdrEhrCreatedUpdatedAt1745645100028 } from '../migrations/1745645100028-CdrEhrCreatedUpdatedAt'
import { RptOrgMonthlyPatientCohorts1745645100029 } from '../migrations/1745645100029-RptOrgMonthlyPatientCohorts'
import { CdrEhrUserProviderOverride1745645100030 } from '../migrations/1745645100030-CdrEhrUserProviderOverride'
import { GuestWorkflowPlatform1745645100031 } from '../migrations/1745645100031-GuestWorkflowPlatform'
import { GuestWorkflowAccessFeature1745645100032 } from '../migrations/1745645100032-GuestWorkflowAccessFeature'
import { QuestionnaireCoreAndTestQuestionnaire1745645100033 } from '../migrations/1745645100033-QuestionnaireCoreAndTestQuestionnaire'
import { ClinicPersonaAssessment1745645100034 } from '../migrations/1745645100034-ClinicPersonaAssessment'
import { LaunchDrillDownQuestionnaires1745645100035 } from '../migrations/1745645100035-LaunchDrillDownQuestionnaires'
import { RetireArrowSpeechIndexFeature1745645100037 } from '../migrations/1745645100037-RetireArrowSpeechIndexFeature'
import { CdrAppointmentTypePayerChannel1745645100038 } from '../migrations/1745645100038-CdrAppointmentTypePayerChannel'
import { CdrFeeMapping1745645100039 } from '../migrations/1745645100039-CdrFeeMapping'
import { CdrFeeMappingUnicodeCollation1745645100040 } from '../migrations/1745645100040-CdrFeeMappingUnicodeCollation'
import { LocationEhrLink1745645100041 } from '../migrations/1745645100041-LocationEhrLink'
import { LocationDropInlineEhrIdentity1745645100042 } from '../migrations/1745645100042-LocationDropInlineEhrIdentity'
import { ContactsAndVendors1745645100043 } from '../migrations/1745645100043-ContactsAndVendors'
import { LocationEnhancementsAndHours1745645100044 } from '../migrations/1745645100044-LocationEnhancementsAndHours'
import { OrgOperationalProfile1745645100045 } from '../migrations/1745645100045-OrgOperationalProfile'
import { EquipmentAndEquipmentLocation1745645100046 } from '../migrations/1745645100046-EquipmentAndEquipmentLocation'
import { VendorContractAndOpsLicense1745645100047 } from '../migrations/1745645100047-VendorContractAndOpsLicense'
import { ContactMultipartName1745645100048 } from '../migrations/1745645100048-ContactMultipartName'
import { IwmsAuditRemediationSchema1745645100049 } from '../migrations/1745645100049-IwmsAuditRemediationSchema'
import { UserEmailNullableProvisioningStatus1745645100050 } from '../migrations/1745645100050-UserEmailNullableProvisioningStatus'
import { Document1745645100051 } from '../migrations/1745645100051-Document'
import { OpsNetworkScopeAppliesToPractices1745645100052 } from '../migrations/1745645100052-OpsNetworkScopeAppliesToPractices'
import { VcpPlannerInvoiceAndVisitIndexes1745645100053 } from '../migrations/1745645100053-VcpPlannerInvoiceAndVisitIndexes'
import { RptOrgMonthlyCohortMemberLocation1745645100054 } from '../migrations/1745645100054-RptOrgMonthlyCohortMemberLocation'
import { CdrVisitVisitAnchorAt1745645100055 } from '../migrations/1745645100055-CdrVisitVisitAnchorAt'
import { RptOrgPlannerMetricSnapshot1745645100056 } from '../migrations/1745645100056-RptOrgPlannerMetricSnapshot'

// TLS to RDS is gated on DB_SSL_CA_PATH being set. The deployed image bakes
// in /etc/ssl/rds-global-bundle.pem (see apps/api/Dockerfile); test/prod task
// defs point DB_SSL_CA_PATH at that file. Local dev leaves the var unset and
// connects without TLS to docker-compose mysql.
function loadDbSslOptions(): { ca: string; rejectUnauthorized: true } | undefined {
  const path = process.env.DB_SSL_CA_PATH
  if (path == null || path.length === 0) return undefined
  return { ca: readFileSync(path, 'utf8'), rejectUnauthorized: true }
}

export const AppDataSource = new DataSource({
  type: 'mysql',
  host: process.env.DB_HOST ?? '127.0.0.1',
  port: parseInt(process.env.DB_PORT ?? '3306', 10),
  username: process.env.DB_USER ?? '',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_NAME ?? 'quiver_dev',
  charset: 'utf8mb4',
  timezone: 'Z',
  ssl: loadDbSslOptions(),
  synchronize: false,
  /** Query logging floods `pnpm dev` — set TYPEORM_LOG_QUERIES=true to enable. */
  logging: process.env.TYPEORM_LOG_QUERIES === 'true',
  entities: [
    Org,
    OrgOperationalProfile,
    OrgRelationship,
    FeatureDefault,
    OrgFeatureGrant,
    AuthDomain,
    AuthDomainOrgMembership,
    AuthOtpAttempt,
    GuestVerificationAttempt,
    RateLimitHit,
    WorkflowDefinition,
    WorkflowAssignment,
    WorkflowAssignmentItem,
    WorkflowResponse,
    WorkflowAccessGrant,
    ConsentDocument,
    ConsentApproval,
    ConsentDocumentVersion,
    ConsentServed,
    ConsentDecision,
    ConsentWithdrawal,
    QuestionnaireAttestation,
    User,
    UserLocation,
    UserOperatingUnitGrant,
    UserOrgMembership,
    UserFeatureAssignment,
    UserFeatureAssignmentPractice,
    Contact,
    Document,
    ExternalCredential,
    ExternalCredentialRotation,
    Equipment,
    EquipmentLocation,
    OpsLicense,
    OpsLicenseLocation,
    OpsLicensePractice,
    StaffLicense,
    StaffProfile,
    Location,
    LocationEhrLink,
    LocationHours,
    LocationTag,
    LocationTagAssignment,
    OperatingUnit,
    OperatingUnitMemberLocation,
    OperatingUnitMemberUnit,
    Vendor,
    VendorContract,
    VendorContractRentStep,
    VendorContractLocation,
    VendorContractPractice,
    AssistantOauthGrant,
    AssistantOauthTransaction,
    AssistantDeactivateToken,
    AssistantWriteIdempotency,
    PlatformJobRun,
    AuditLog,
    ExpressSession,
    CdrIngestionRun,
    CdrInvoice,
    CdrLineItem,
    CdrPayment,
    CdrAdjustment,
    CdrSourceCapture,
    CdrAppointmentType,
    CdrEhrUser,
    CdrTag,
    CdrManagedCarePlan,
    CdrReferralSource,
    CdrPatient,
    CdrPatientDevice,
    CdrPatientMeasure,
    CdrPatientPolicy,
    CdrVisit,
    CdrFeeMapping,
    CdrAdjustmentTypeMapping,
    CdrConcessionMappingRevision,
    OrgEhrConnection,
    NoahEsConnection,
    NoahEsAuthorizationRequest,
    NoahEsEvent,
    NoahEsWriteEcho,
    NoahEsActionLocator,
    NoahEsGuidTombstone,
    NoahEsActionTombstone,
    CdrOrgIngestLease,
    CdrIngestAcquireLatch,
    CdrVisitWindowTickLease,
    CdrIntakeFormAssignment,
    CdrIntakeMappingVersion,
    CdrIntakeDriftEvent,
    CdrIntakeSnapshot,
    CdrIntakeSnapshotLink,
    CdrIntakeSyncState,
    CdrIntakeVisitDayLease,
    CdrInboundDrop,
    CdrInboundFile,
    CdrSunoSplitLease,
    SageExportAllowlistEntry,
    SageExportPublish,
    SageExportPublishLease,
    PlatformSetting,
    RptLocationMonthlyHours,
    RptOrgMonthlyCohortMaterialized,
    RptOrgMonthlyCohortMember,
    RptOrgCohortRecomputeLock,
    RptProviderLocationAssignment,
    RptOrgPlannerMetricSnapshot,
    RptOrgLocationMonthlyKpiSnapshot,
    VcpPlan,
    VcpPlanFrozenMonth,
    VcpPlanGroup,
    VcpPlanRevision,
    VcpPlanUnit,
    ScheduledWorkItem,
    CohortRecomputeReceipt,
    MarketingSupportList,
    MarketingSupportListDelivery,
    MarketingSupportListDownloadGrant,
    MarketingSupportListGuestDownload,
    MarketingSupportListGuestDownloadRun,
    MarketingGuestOtpAttempt,
    MarketingSupportListMembership,
    MarketingSupportListRun,
    CarePresenterSession,
    CarePresenterScreenShown,
    CareVisitWorkspace,
  ],
  migrations: [
    InitialSchema1745644800000,
    BootstrapArrowAudiology1745644800001,
    PracticeOwnershipAndHipaa1745644800002,
    UserIsProvider1745644800003,
    FeatureAccessTables1745644800004,
    FixPlatformDomainPerEnv1745644800005,
    RealignPlatformDomainAfterEnvFix1745644800006,
    CollapseAppLayerAndImpersonation1745644800007,
    AuthDomainEmailOtpAndOtpAttempt1745644800008,
    OrgRepresentsPracticeBusinessAndHoldingContext1745644800009,
    AuthDomainOrgMembership1745644800010,
    UserOrgMembership1745644800011,
    OrgIsPracticeGroup1745644800012,
    VcpCalculatorFeature1745644800013,
    CdrInitialSchema1745645100001,
    OrgEhrConnectionFields1745645100003,
    OrgEhrConnectionTable1745645100003,
    CdrClinicAndEhrUser1745645100004,
    CdrClinicalReviewFeature1745645100005,
    LocationEhrProjectionAndDropCdrClinic1745645100006,
    UserOrgMembershipEhrUser1745645100007,
    CdrVisitAndAppointmentType1745645100008,
    OrgEhrConnectionHarvestState1745645100009,
    CdrPatientDevice1745645100010,
    CdrPatientMeasure1745645100011,
    BullseyeViewerFeature1745645100012,
    BullseyeSimulatorFeature1745645100013,
    CdrInvoiceAndLineItem1745645100014,
    CdrInvoiceBillingProjectionFields1745645100015,
    CdrPayment1745645100016,
    FinancialDashboardFeatures1745645100017,
    OperationalFeatures1745645100018,
    CdrPatientNoahPatientGuid1745645100019,
    NoahMeasureEhrIdToActionGuid1745645100020,
    VcpPlannerFeature1745645100021,
    CdrPatientDeviceTypeSubtype1745645100022,
    CdrProductTypeCodes1745645100023,
    CdrManagedCarePlanIndexes1745645100024,
    CdrVisitOrgScheduledActive1745645100025,
    RptProviderHours1745645100026,
    LocationOpenedOn1745645100027,
    CdrEhrCreatedUpdatedAt1745645100028,
    RptOrgMonthlyPatientCohorts1745645100029,
    CdrEhrUserProviderOverride1745645100030,
    GuestWorkflowPlatform1745645100031,
    GuestWorkflowAccessFeature1745645100032,
    QuestionnaireCoreAndTestQuestionnaire1745645100033,
    ClinicPersonaAssessment1745645100034,
    LaunchDrillDownQuestionnaires1745645100035,
    RetireArrowSpeechIndexFeature1745645100037,
    CdrAppointmentTypePayerChannel1745645100038,
    CdrFeeMapping1745645100039,
    CdrFeeMappingUnicodeCollation1745645100040,
    LocationEhrLink1745645100041,
    LocationDropInlineEhrIdentity1745645100042,
    ContactsAndVendors1745645100043,
    LocationEnhancementsAndHours1745645100044,
    OrgOperationalProfile1745645100045,
    EquipmentAndEquipmentLocation1745645100046,
    VendorContractAndOpsLicense1745645100047,
    ContactMultipartName1745645100048,
    IwmsAuditRemediationSchema1745645100049,
    UserEmailNullableProvisioningStatus1745645100050,
    Document1745645100051,
    OpsNetworkScopeAppliesToPractices1745645100052,
    VcpPlannerInvoiceAndVisitIndexes1745645100053,
    RptOrgMonthlyCohortMemberLocation1745645100054,
    CdrVisitVisitAnchorAt1745645100055,
    RptOrgPlannerMetricSnapshot1745645100056,
    VcpPlan1745645100057,
    LocationsManagePortfolioDefaults1745645100058,
    RevertLocationsManagePortfolioDefaults1745645100059,
    RateLimitHit1745645100060,
    OperationalMoneyToCents1745645100061,
    PhoneExtColumns1745645100062,
    LocationInternalCodeUnique1745645100063,
    ExternalCredential1745645100064,
    OperatingUnitAndLocationTag1745645100065,
    OperatingUnitOrgCodeUnique1745645100066,
    UserOperatingUnitGrant1745645100067,
    RetireFranchiseAndBuyingGroup1745645100068,
    OperatingUnitGroupMembers1745645100069,
    OrgFeatureGrantFreeze1745645100070,
    NetworkClinicalTemplate1745645100071,
    RetireAcquisitionsFeatures1745645100072,
    AddOrgScopedSecretCiphertext1745645100073,
    DropOrgScopedSecretArns1745645100074,
    PlatformSetting1745645100075,
    CdrLineItemSaleContextFields1745645100076,
    OrgEhrConnectionAutoSync1745645100077,
    CdrPatientOrgFamilyGivenIndex1745645100078,
    CdrPatientOrgEhrIdIndex1745645100079,
    OrgEhrConnectionPendingFullResync1745645100080,
    CdrOrgIngestLease1745645100081,
    CdrPatientMeasureNoahSource1745645100082,
    CdrMetadataReferenceTables1745645100083,
    LocationEhrLinkCdrPrimary1745645100084,
    CdrSunoInboundSplitLog1745645100085,
    SageExportAllowlistAndPublish1745645100086,
    CdrInboundDropHeaderLine1745645100087,
    CdrEqualTrustTripletAndPatientCsvGate1745645100088,
    OrgEhrPracticeUniqueAndFeedImport1745645100089,
    CdrBillingFeedAndRemap1745645100090,
    CdrBillingRemapCursor1745645100091,
    CdrLineItemPayerSplit1745645100092,
    CdrInboundDropHeaderLineText1745645100093,
    OrgEhrConnectionPendingFileImport1745645100094,
    CdrPatientDeviceHearingAidFeed1745645100095,
    CdrInboundFileUnattachedRowCount1745645100096,
    CdrInboundFileReprocessRequestedAt1745645100097,
    VcpCivilDateAxis1745645100098,
    ScheduledWorkItem1745645100099,
    ScheduledWorkItemResultCounts1745645100100,
    VcpPlanFreeze1745645100101,
    CdrLineItemProductCodesFromLabels1745645100102,
    MarketingSupportLists1745645100103,
    MarketingSupportListDelivery1745645100104,
    MarketingGuestOtpGrant1745645100105,
    NoahEsConnection1745645100106,
    NoahEsSystemToken1745645100107,
    NoahEsTenantEntry1745645100108,
    NoahEsReadProbe1745645100109,
    NoahEsDropApprovalLink1745645100110,
    NoahEsClearIssuedRequestState1745645100111,
    NoahEsWebhooks1745645100112,
    NoahEsActionLocator1745645100113,
    NoahEsEventCreatedIndex1745645100114,
    NoahEsCertFollowup1745645100115,
    AssistantOauthGrant1745645100116,
    RptOrgCohortRecomputeLock1745645100117,
    CohortDefinitionVersion1745645100118,
    CohortRecomputeReceipt1745645100119,
    ScheduledWorkActingAs1745645100120,
    CdrLineItemDeliveryDates1745645100121,
    QuestionnaireDotPathFormat1745645100122,
    RptOrgLocationMonthlyKpiSnapshot1745645100123,
    VcpPlanHydrationVersion1745645100124,
    VcpPlanFrozenMonthActiveAddr1745645100125,
    CdrAdjustmentTypeMapping1745645100126,
    MarketingMembershipFirstAddedRun1745645100127,
    MarketingMembershipFirstAddedRunBackfill1745645100128,
    MarketingGuestDownloadHistory1745645100129,
    AssistantGrantScopeLevel1745645100130,
    AssistantWriteIdempotency1745645100131,
    AssistantDeactivateToken1745645100132,
    SoftDeleteEdgesOfDeactivatedOrgs1745645100133,
    ConsentDocuments1745645100134,
    DocumentUploadPin1745645100135,
    NoahEsParseRejections1745645100136,
    CarePresenterSessions1745645100137,
    CarePresenterActingAsUser1745645100138,
    PracticeGroupRoles1745645100139,
    UserFeatureAssignments1745645100140,
    IwmsNetworkAssignedFlip1745645100141,
    OperatorAgentPlatformTables1745645100142,
    QuestionnaireAttestation1745645100143,
    RetireConsentFeatureKeysAndApproval1745645100144,
    CareVisitWorkspace1745645100145,
    CdrVisitWindowSupport1745645100146,
    StaffLicensureAndProfile1745645100147,
    OperationalStaffManageFeature1745645100148,
    FinancialPersonAssignmentBackfill1745645100149,
    WorkflowDefinitionAssignable1745645100150,
    AddCdrIntakeImportTables1745645100151,
    VendorContractRentSteps1745645100152,
  ],
  subscribers: [],
  migrationsTableName: 'typeorm_migrations',
})

/** A fresh source on one worker database. Callers migrate it, then destroy it. */
export function dataSourceForDatabase(database: string): DataSource {
  const options = AppDataSource.options
  if (options.type !== 'mysql') {
    throw new Error('worker databases require the mysql data source')
  }
  return new DataSource({ ...options, database })
}
