import { DEFINITIONS_FEATURE_KEYS } from '@quiver/types'
import { ShellSelector } from '@/shells/ShellSelector'
import { VersionFooter } from '@/components/common/VersionFooter'
import { getApiBaseUrl } from '@/lib/env'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { AppQueryClientProvider } from '@/providers/AppQueryClientProvider'
import { AdminGate } from '@/routes/admin/AdminGate'
import AdminAuthDomainDetailRoute from '@/routes/admin/auth-domains/[slug]'
import AdminAuthDomainsListRoute from '@/routes/admin/auth-domains/index'
import AdminOrgDetailOutlet from '@/routes/admin/orgs/[slug]/layout'
import AdminOrgOverviewRoute from '@/routes/admin/orgs/[slug]/index'
import AdminOrgNetworkPanelRoute from '@/routes/admin/orgs/[slug]/network'
import AdminOrgRelationshipsRoute from '@/routes/admin/orgs/[slug]/relationships'
import AdminOrgAuthDomainsRoute from '@/routes/admin/orgs/[slug]/auth-domains'
import AdminOrgEhrRoute from '@/routes/admin/orgs/[slug]/ehr'
import AdminOrgNoahEsRoute from '@/routes/admin/orgs/[slug]/noah-es'
import AdminOrgNoahEsActivityRoute from '@/routes/admin/orgs/[slug]/noah-es/activity'
import AdminOrgFilePipelineRoute from '@/routes/admin/orgs/[slug]/file-pipeline'
import AdminOrgEhrListsRoute from '@/routes/admin/orgs/[slug]/ehr-lists'
import AdminOrgIntakeAssignmentRoute from '@/routes/admin/orgs/[slug]/intake-assignment'
import AdminOrgDataImportsRoute from '@/routes/admin/orgs/[slug]/data-imports'
import AdminOrgCohortCacheRoute from '@/routes/admin/orgs/[slug]/cohort-cache'
import AdminOrgReportingHoursRoute from '@/routes/admin/orgs/[slug]/reporting-hours'
import AdminOrgAppointmentTypesRoute from '@/routes/admin/orgs/[slug]/appointment-types'
import AdminOrgFeeMappingsRoute from '@/routes/admin/orgs/[slug]/fee-mappings'
import AdminOrgAdjustmentTypeMappingsRoute from '@/routes/admin/orgs/[slug]/adjustment-type-mappings'
import AdminOrgLocationsRoute from '@/routes/admin/orgs/[slug]/locations'
import AdminOrgOperatingUnitsRoute from '@/routes/admin/orgs/[slug]/operating-units'
import AdminOrgOperatingUnitDetailRoute from '@/routes/admin/orgs/[slug]/operating-units/[unitSlug]'
import AdminOrgLocationTagsRoute from '@/routes/admin/orgs/[slug]/location-tags'
import AdminOrgLocationTagDetailRoute from '@/routes/admin/orgs/[slug]/location-tags/[tagSlug]'
import AdminClinicalReviewNoahRoute from '@/routes/admin/orgs/[slug]/clinical-review/noah/index'
import AdminClinicalReviewNoahPatientRoute from '@/routes/admin/orgs/[slug]/clinical-review/noah/[patientSlug]'
import AdminClinicalReviewDeletedInNoahRoute from '@/routes/admin/orgs/[slug]/clinical-review/deleted-in-noah'
import AdminClinicalReviewUnmatchedIntakeRoute from '@/routes/admin/orgs/[slug]/clinical-review/unmatched-intake'
import AdminClinicalReviewRoute from '@/routes/admin/orgs/[slug]/clinical-review/index'
import AdminClinicalReviewPatientRoute from '@/routes/admin/orgs/[slug]/clinical-review/[patientSlug]'
import AdminClinicalReviewAppointmentsRoute from '@/routes/admin/orgs/[slug]/clinical-review/appointments'
import AdminClinicalReviewInvoicesRoute from '@/routes/admin/orgs/[slug]/clinical-review/invoices'
import AdminClinicalReviewInvoiceDetailRoute from '@/routes/admin/orgs/[slug]/clinical-review/invoices/[invoiceSlug]'
import AdminClinicalReviewLineItemsRoute from '@/routes/admin/orgs/[slug]/clinical-review/line-items'
import { ClinicalReviewOutlet } from '@/routes/clinical-review/ClinicalReviewOutlet'
import ClinicalReviewNoahRoute from '@/routes/clinical-review/noah/index'
import ClinicalReviewNoahPatientRoute from '@/routes/clinical-review/noah/[patientSlug]'
import ClinicalReviewDeletedInNoahRoute from '@/routes/clinical-review/deleted-in-noah'
import ClinicalReviewUnmatchedIntakeRoute from '@/routes/clinical-review/unmatched-intake'
import ClinicalReviewRoute from '@/routes/clinical-review/index'
import ClinicalReviewPatientRoute from '@/routes/clinical-review/[patientSlug]'
import ClinicalReviewPresentRoute from '@/routes/clinical-review/present'
import ClinicalReviewVisitWorkspaceRoute from '@/routes/clinical-review/visits/[visitSlug]'
import ClinicalReviewAppointmentsRoute from '@/routes/clinical-review/appointments'
import ClinicalReviewInvoicesRoute from '@/routes/clinical-review/invoices'
import ClinicalReviewInvoiceDetailRoute from '@/routes/clinical-review/invoices/[invoiceSlug]'
import ClinicalReviewLineItemsRoute from '@/routes/clinical-review/line-items'
import ClinicalReviewPaymentsRoute from '@/routes/clinical-review/payments'
import ClinicalReviewPaymentDetailRoute from '@/routes/clinical-review/payments/[paymentSlug]'
import AdminClinicalReviewPaymentsRoute from '@/routes/admin/orgs/[slug]/clinical-review/payments'
import AdminClinicalReviewPaymentDetailRoute from '@/routes/admin/orgs/[slug]/clinical-review/payments/[paymentSlug]'
import AdminOrgUsersRoute from '@/routes/admin/orgs/[slug]/users'
import AdminOrgUserDetailRoute from '@/routes/admin/orgs/[slug]/users/[userSlug]'
import AdminOrgsListRoute from '@/routes/admin/orgs/index'
import AdminOrgNewRoute from '@/routes/admin/orgs/new'
import AdminFeatureAccessRoute from '@/routes/admin/feature-access/index'
import AdminPlatformSettingsRoute from '@/routes/admin/platform-settings/index'
import AdminStatusRoute from '@/routes/admin/status/index'
import AdminSunoInboundRoute from '@/routes/admin/suno-inbound/index'
import AdminBackgroundWorkRoute from '@/routes/admin/background-work/index'
import AdminOrgNetworkRoute from '@/routes/admin/org-network/index'
import AdminQuestionnairesListRoute from '@/routes/admin/questionnaires/index'
import AdminConsentDocumentsRoute from '@/routes/admin/consent-documents/index'
import AdminQuestionnaireDetailRoute from '@/routes/admin/questionnaires/[slug]/[version]'
import AdminQuestionnaireResponsesRoute from '@/routes/admin/questionnaires/[slug]/responses'
import AdminQuestionnaireResponseDetailRoute from '@/routes/admin/questionnaires/[slug]/responses/[responseId]'
import AdminDocsListRoute from '@/routes/admin/docs/index'
import AdminDocDetailRoute from '@/routes/admin/docs/[slug]'
import { RequireFeatureLayout } from '@/routes/RequireFeatureLayout'
import { RequireAnyFeatureLayout } from '@/routes/RequireAnyFeatureLayout'
import { RequirePhiAccess } from '@/routes/RequirePhiAccess'
import { NoAccessRoute } from '@/routes/NoAccess'
import AssistantSettingsRoute from '@/routes/settings/assistant'
import OrgLocationsRoute from '@/routes/locations/index'
import AppointmentTypesRoute from '@/routes/appointment-types/index'
import FeeMappingsRoute from '@/routes/fee-mappings/index'
import AdjustmentTypeMappingsRoute from '@/routes/adjustment-type-mappings/index'
import ReportingHoursRoute from '@/routes/reporting-hours/index'
import OrgUsersRoute from '@/routes/users/index'
import OrgUserDetailRoute from '@/routes/users/[userSlug]'
import { AuthInitiatePage } from '@/routes/auth/AuthInitiatePage'
import { SelectOrgPage } from '@/routes/auth/SelectOrgPage'
import { ProtectedRoute } from '@/routes/ProtectedRoute'
import { HomeRedirect } from '@/routes/HomeRedirect'
import VcpCalculatorRoute from '@/routes/vcp/index'
import VcpPlannerRoute from '@/routes/vcp/planner'
import VcpPlansRoute from '@/routes/vcp/plans'
import DefinitionsRoute from '@/routes/definitions'
import KpiHistoryRoute from '@/routes/kpi-history'
import VcpPlanDetailRoute from '@/routes/vcp/plan-detail'
import BullseyeRoute from '@/routes/bullseye/index'
import BullseyeSimulatorRoute from '@/routes/bullseye/simulator'
import PortfolioFinancialDashboardRoute from '@/routes/financial/portfolio'
import PracticeFinancialDashboardRoute from '@/routes/financial/practice'
import PracticeFinancialLedgerRoute from '@/routes/financial/practice/[metric]'
import PracticeOpportunityVisitsRoute from '@/routes/financial/practice/opportunity-visits'
import PortfolioFinancialLedgerRoute from '@/routes/financial/portfolio/[metric]'
import PortfolioOpportunityVisitsRoute from '@/routes/financial/portfolio/opportunity-visits'
import FacilitiesContractsRoute from '@/routes/operational/contracts'
import FacilitiesLicensesRoute from '@/routes/operational/licenses'
import OperationalLocationsRoute from '@/routes/operational/locations'
import OperationalLocationsImportRoute from '@/routes/operational/locations/import'
import OperationalLocationDetailRoute from '@/routes/operational/locations/[slug]'
import OperationalPracticesRoute from '@/routes/operational/practices'
import OperationalPracticeDetailRoute from '@/routes/operational/practices/[slug]'
import OperationalOperatingUnitsRoute from '@/routes/operational/operating-units'
import OperationalOperatingUnitDetailRoute from '@/routes/operational/operating-units/[slug]'
import OperationalLocationTagsRoute from '@/routes/operational/location-tags'
import OperationalLocationTagDetailRoute from '@/routes/operational/location-tags/[slug]'
import FacilitiesContactsRoute from '@/routes/operational/contacts'
import FacilitiesVendorsRoute from '@/routes/operational/vendors'
import FacilitiesExternalCredentialsRoute from '@/routes/operational/external-credentials'
import OperationalDocumentsRoute from '@/routes/operational/documents'
import OperationalTriageWorklistsRoute from '@/routes/operational/triage-worklists'
import AudiologyEquipmentRoute from '@/routes/operational/audiology'
import BusinessEquipmentRoute from '@/routes/operational/business'
import OperationalEquipmentImportRoute from '@/routes/operational/equipment/import'
import OperationalLicensureRoute from '@/routes/operational/licensure'
import OperationalStaffRoute from '@/routes/operational/staff'
import OperationalStaffDetailRoute from '@/routes/operational/staff/[slug]'
import PracticeProfileRoute from '@/routes/org-profile/index'
import WorkflowsAssignmentsRoute from '@/routes/workflows/index'
import MarketingSupportListsRoute from '@/routes/marketing/lists/index'
import MarketingSupportListEditorRoute from '@/routes/marketing/lists/editor'
import WorkflowAssignmentDetailRoute from '@/routes/workflows/[slug]'
import { Toaster } from '@quiver/core-ui/components/ui/sonner'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

export default function App() {
  const baseUrl = getApiBaseUrl()

  return (
    <BrowserRouter>
      <ApiClientProvider baseUrl={baseUrl}>
        <AppQueryClientProvider>
          <Routes>
            <Route path="/auth/initiate" element={<AuthInitiatePage />} />
            <Route element={<ProtectedRoute />}>
              <Route path="/auth/select-org" element={<SelectOrgPage />} />
              <Route element={<ShellSelector />}>
                <Route path="/" element={<HomeRedirect />} />
                <Route path="/no-access" element={<NoAccessRoute />} />
                <Route path="/settings/assistant" element={<AssistantSettingsRoute />} />
                <Route element={<RequireFeatureLayout feature="vcp.calculator" />}>
                  <Route path="/vcp" element={<VcpCalculatorRoute />} />
                </Route>
                <Route element={<RequireFeatureLayout feature="vcp.planner" />}>
                  <Route path="/vcp/planner" element={<VcpPlannerRoute />} />
                </Route>
                <Route element={<RequireAnyFeatureLayout features={DEFINITIONS_FEATURE_KEYS} />}>
                  <Route path="/definitions" element={<DefinitionsRoute />} />
                  <Route path="/kpi-history" element={<KpiHistoryRoute />} />
                </Route>
                <Route
                  element={<RequireAnyFeatureLayout features={['vcp.calculator', 'vcp.planner']} />}
                >
                  <Route path="/vcp/plans" element={<VcpPlansRoute />} />
                  <Route path="/vcp/plans/:slug" element={<VcpPlanDetailRoute />} />
                  <Route path="/vcp/plans/:slug/units/:unitSlug" element={<VcpCalculatorRoute />} />
                </Route>
                <Route element={<RequireFeatureLayout feature="financial.dashboard.practice" />}>
                  <Route path="/financial/practice" element={<PracticeFinancialDashboardRoute />} />
                  <Route element={<RequirePhiAccess />}>
                    <Route
                      path="/financial/practice/opportunity-visits"
                      element={<PracticeOpportunityVisitsRoute />}
                    />
                    <Route
                      path="/financial/practice/:metric"
                      element={<PracticeFinancialLedgerRoute />}
                    />
                  </Route>
                </Route>
                <Route element={<RequireFeatureLayout feature="financial.dashboard.portfolio" />}>
                  <Route
                    path="/financial/portfolio"
                    element={<PortfolioFinancialDashboardRoute />}
                  />
                  <Route element={<RequirePhiAccess />}>
                    <Route
                      path="/financial/portfolio/opportunity-visits"
                      element={<PortfolioOpportunityVisitsRoute />}
                    />
                    <Route
                      path="/financial/portfolio/:metric"
                      element={<PortfolioFinancialLedgerRoute />}
                    />
                  </Route>
                </Route>
                <Route element={<RequirePhiAccess />}>
                  <Route
                    element={
                      <RequireAnyFeatureLayout
                        features={['financial.dashboard.practice', 'financial.dashboard.portfolio']}
                      />
                    }
                  >
                    <Route
                      path="/operational/triage-worklists"
                      element={<OperationalTriageWorklistsRoute />}
                    />
                  </Route>
                </Route>
                <Route element={<RequirePhiAccess />}>
                  <Route element={<RequireFeatureLayout feature="bullseye.viewer" />}>
                    <Route path="/bullseye" element={<BullseyeRoute />} />
                  </Route>
                  <Route element={<RequireFeatureLayout feature="bullseye.simulator" />}>
                    <Route path="/bullseye/simulator" element={<BullseyeSimulatorRoute />} />
                  </Route>
                </Route>
                <Route element={<RequireFeatureLayout feature="org-admin.users.manage" />}>
                  <Route path="/users" element={<OrgUsersRoute />} />
                  <Route path="/users/:userSlug" element={<OrgUserDetailRoute />} />
                </Route>
                <Route element={<RequireFeatureLayout feature="org-admin.locations.manage" />}>
                  <Route path="/locations" element={<OrgLocationsRoute />} />
                  <Route path="/reporting-hours" element={<ReportingHoursRoute />} />
                </Route>
                <Route
                  element={
                    <RequireAnyFeatureLayout
                      features={['org-admin.users.manage', 'org-admin.locations.manage']}
                    />
                  }
                >
                  <Route path="/appointment-types" element={<AppointmentTypesRoute />} />
                  <Route path="/fee-mappings" element={<FeeMappingsRoute />} />
                  <Route
                    path="/adjustment-type-mappings"
                    element={<AdjustmentTypeMappingsRoute />}
                  />
                </Route>
                <Route element={<RequireFeatureLayout feature="operational.facilities.manage" />}>
                  <Route
                    path="/operational/facilities"
                    element={<Navigate to="/operational/facilities/contracts" replace />}
                  />
                  <Route
                    path="/operational/facilities/contracts"
                    element={<FacilitiesContractsRoute />}
                  />
                  <Route
                    path="/operational/facilities/licenses"
                    element={<FacilitiesLicensesRoute />}
                  />
                  <Route
                    path="/operational/facilities/locations"
                    element={<Navigate to="/operational/locations" replace />}
                  />
                  <Route path="/operational/practices" element={<OperationalPracticesRoute />} />
                  <Route
                    path="/operational/practices/:slug"
                    element={<OperationalPracticeDetailRoute />}
                  />
                  <Route
                    path="/operational/operating-units"
                    element={<OperationalOperatingUnitsRoute />}
                  />
                  <Route
                    path="/operational/operating-units/:slug"
                    element={<OperationalOperatingUnitDetailRoute />}
                  />
                  <Route
                    path="/operational/location-tags"
                    element={<OperationalLocationTagsRoute />}
                  />
                  <Route
                    path="/operational/location-tags/:slug"
                    element={<OperationalLocationTagDetailRoute />}
                  />
                  <Route path="/operational/locations" element={<OperationalLocationsRoute />} />
                  <Route
                    path="/operational/locations/import"
                    element={<OperationalLocationsImportRoute />}
                  />
                  <Route
                    path="/operational/locations/:slug"
                    element={<OperationalLocationDetailRoute />}
                  />
                  <Route path="/operational/documents" element={<OperationalDocumentsRoute />} />
                  <Route path="/org-profile" element={<PracticeProfileRoute />} />
                </Route>
                <Route
                  element={
                    <RequireAnyFeatureLayout
                      features={['operational.facilities.manage', 'operational.equipment.manage']}
                    />
                  }
                >
                  <Route
                    path="/operational/facilities/contacts"
                    element={<FacilitiesContactsRoute />}
                  />
                  <Route
                    path="/operational/facilities/vendors"
                    element={<FacilitiesVendorsRoute />}
                  />
                  <Route
                    path="/operational/facilities/external-credentials"
                    element={<FacilitiesExternalCredentialsRoute />}
                  />
                </Route>
                <Route element={<RequireFeatureLayout feature="operational.equipment.manage" />}>
                  <Route
                    path="/operational/equipment"
                    element={<Navigate to="/operational/equipment/audiology" replace />}
                  />
                  <Route
                    path="/operational/equipment/audiology"
                    element={<AudiologyEquipmentRoute />}
                  />
                  <Route
                    path="/operational/equipment/audiology/import"
                    element={<OperationalEquipmentImportRoute category="audiology" />}
                  />
                  <Route
                    path="/operational/equipment/business"
                    element={<BusinessEquipmentRoute />}
                  />
                  <Route
                    path="/operational/equipment/business/import"
                    element={<OperationalEquipmentImportRoute category="business" />}
                  />
                </Route>
                <Route element={<RequireFeatureLayout feature="operational.staff.manage" />}>
                  <Route path="/operational/staff" element={<OperationalStaffRoute />} />
                  <Route
                    path="/operational/staff/:userSlug"
                    element={<OperationalStaffDetailRoute />}
                  />
                  <Route path="/operational/licensure" element={<OperationalLicensureRoute />} />
                </Route>
                <Route element={<RequirePhiAccess />}>
                  <Route element={<RequireFeatureLayout feature="cdr.clinical-review.read" />}>
                    <Route path="/clinical-review" element={<ClinicalReviewOutlet />}>
                      <Route index element={<ClinicalReviewRoute />} />
                      <Route path="noah" element={<ClinicalReviewNoahRoute />} />
                      <Route
                        path="noah/:patientSlug"
                        element={<ClinicalReviewNoahPatientRoute />}
                      />
                      <Route path="appointments" element={<ClinicalReviewAppointmentsRoute />} />
                      <Route path="invoices" element={<ClinicalReviewInvoicesRoute />} />
                      <Route
                        path="invoices/:invoiceSlug"
                        element={<ClinicalReviewInvoiceDetailRoute />}
                      />
                      <Route path="line-items" element={<ClinicalReviewLineItemsRoute />} />
                      <Route path="payments" element={<ClinicalReviewPaymentsRoute />} />
                      <Route
                        path="payments/:paymentSlug"
                        element={<ClinicalReviewPaymentDetailRoute />}
                      />
                      <Route
                        path="deleted-in-noah"
                        element={<ClinicalReviewDeletedInNoahRoute />}
                      />
                      <Route
                        path="unmatched-intake"
                        element={<ClinicalReviewUnmatchedIntakeRoute />}
                      />
                      <Route path=":patientSlug" element={<ClinicalReviewPatientRoute />} />
                      <Route path=":patientSlug/present" element={<ClinicalReviewPresentRoute />} />
                      <Route
                        path=":patientSlug/visits/:visitSlug"
                        element={<ClinicalReviewVisitWorkspaceRoute />}
                      />
                    </Route>
                  </Route>
                </Route>
                <Route element={<RequirePhiAccess />}>
                  <Route element={<RequireFeatureLayout feature="guest-workflow-access" />}>
                    <Route path="/workflows" element={<WorkflowsAssignmentsRoute />} />
                    <Route path="/workflows/:slug" element={<WorkflowAssignmentDetailRoute />} />
                  </Route>
                </Route>
                <Route element={<RequirePhiAccess />}>
                  <Route element={<RequireFeatureLayout feature="marketing.support_lists" />}>
                    <Route path="/marketing/lists" element={<MarketingSupportListsRoute />} />
                    <Route
                      path="/marketing/lists/:slug"
                      element={<MarketingSupportListEditorRoute />}
                    />
                  </Route>
                </Route>
                <Route path="/admin" element={<AdminGate />}>
                  <Route index element={<Navigate to="orgs" replace />} />
                  <Route path="orgs" element={<AdminOrgsListRoute />} />
                  <Route path="orgs/new" element={<AdminOrgNewRoute />} />
                  <Route path="orgs/:slug" element={<AdminOrgDetailOutlet />}>
                    <Route index element={<AdminOrgOverviewRoute />} />
                    <Route path="network" element={<AdminOrgNetworkPanelRoute />} />
                    <Route path="relationships" element={<AdminOrgRelationshipsRoute />} />
                    <Route path="auth-domains" element={<AdminOrgAuthDomainsRoute />} />
                    <Route path="ehr" element={<AdminOrgEhrRoute />} />
                    <Route path="noah-es" element={<AdminOrgNoahEsRoute />} />
                    <Route path="noah-es/activity" element={<AdminOrgNoahEsActivityRoute />} />
                    <Route path="file-pipeline" element={<AdminOrgFilePipelineRoute />} />
                    <Route path="ehr-lists" element={<AdminOrgEhrListsRoute />} />
                    <Route path="intake-assignment" element={<AdminOrgIntakeAssignmentRoute />} />
                    <Route path="data-imports" element={<AdminOrgDataImportsRoute />} />
                    <Route path="cohort-cache" element={<AdminOrgCohortCacheRoute />} />
                    <Route element={<RequireFeatureLayout feature="org-admin.users.manage" />}>
                      <Route path="users" element={<AdminOrgUsersRoute />} />
                      <Route path="users/:userSlug" element={<AdminOrgUserDetailRoute />} />
                    </Route>
                    <Route element={<RequireFeatureLayout feature="org-admin.locations.manage" />}>
                      <Route path="locations" element={<AdminOrgLocationsRoute />} />
                      <Route path="reporting-hours" element={<AdminOrgReportingHoursRoute />} />
                    </Route>
                    <Route
                      element={<RequireFeatureLayout feature="operational.facilities.manage" />}
                    >
                      <Route path="operating-units" element={<AdminOrgOperatingUnitsRoute />} />
                      <Route
                        path="operating-units/:unitSlug"
                        element={<AdminOrgOperatingUnitDetailRoute />}
                      />
                      <Route path="location-tags" element={<AdminOrgLocationTagsRoute />} />
                      <Route
                        path="location-tags/:tagSlug"
                        element={<AdminOrgLocationTagDetailRoute />}
                      />
                    </Route>
                    <Route
                      element={
                        <RequireAnyFeatureLayout
                          features={['org-admin.users.manage', 'org-admin.locations.manage']}
                        />
                      }
                    >
                      <Route path="appointment-types" element={<AdminOrgAppointmentTypesRoute />} />
                      <Route path="fee-mappings" element={<AdminOrgFeeMappingsRoute />} />
                      <Route
                        path="adjustment-type-mappings"
                        element={<AdminOrgAdjustmentTypeMappingsRoute />}
                      />
                    </Route>
                    <Route element={<RequirePhiAccess />}>
                      <Route element={<RequireFeatureLayout feature="cdr.clinical-review.read" />}>
                        <Route path="clinical-review" element={<ClinicalReviewOutlet />}>
                          <Route index element={<AdminClinicalReviewRoute />} />
                          <Route path="noah" element={<AdminClinicalReviewNoahRoute />} />
                          <Route
                            path="noah/:patientSlug"
                            element={<AdminClinicalReviewNoahPatientRoute />}
                          />
                          <Route
                            path="appointments"
                            element={<AdminClinicalReviewAppointmentsRoute />}
                          />
                          <Route path="invoices" element={<AdminClinicalReviewInvoicesRoute />} />
                          <Route
                            path="invoices/:invoiceSlug"
                            element={<AdminClinicalReviewInvoiceDetailRoute />}
                          />
                          <Route
                            path="line-items"
                            element={<AdminClinicalReviewLineItemsRoute />}
                          />
                          <Route path="payments" element={<AdminClinicalReviewPaymentsRoute />} />
                          <Route
                            path="payments/:paymentSlug"
                            element={<AdminClinicalReviewPaymentDetailRoute />}
                          />
                          <Route
                            path="deleted-in-noah"
                            element={<AdminClinicalReviewDeletedInNoahRoute />}
                          />
                          <Route
                            path="unmatched-intake"
                            element={<AdminClinicalReviewUnmatchedIntakeRoute />}
                          />
                          <Route
                            path=":patientSlug"
                            element={<AdminClinicalReviewPatientRoute />}
                          />
                        </Route>
                      </Route>
                      <Route element={<RequireFeatureLayout feature="bullseye.viewer" />}>
                        <Route path="bullseye" element={<BullseyeRoute />} />
                      </Route>
                    </Route>
                    <Route
                      element={<RequireAnyFeatureLayout features={DEFINITIONS_FEATURE_KEYS} />}
                    >
                      <Route path="kpi-history" element={<KpiHistoryRoute />} />
                    </Route>
                    <Route element={<RequireFeatureLayout feature="vcp.planner" />}>
                      <Route path="vcp/planner" element={<VcpPlannerRoute />} />
                    </Route>
                    <Route
                      element={
                        <RequireAnyFeatureLayout features={['vcp.calculator', 'vcp.planner']} />
                      }
                    >
                      <Route path="vcp/plans" element={<VcpPlansRoute />} />
                      <Route path="vcp/plans/:planSlug" element={<VcpPlanDetailRoute />} />
                      <Route
                        path="vcp/plans/:planSlug/units/:unitSlug"
                        element={<VcpCalculatorRoute />}
                      />
                    </Route>
                  </Route>
                  <Route path="auth-domains" element={<AdminAuthDomainsListRoute />} />
                  <Route path="auth-domains/:slug" element={<AdminAuthDomainDetailRoute />} />
                  <Route path="feature-access" element={<AdminFeatureAccessRoute />} />
                  <Route path="status" element={<AdminStatusRoute />} />
                  <Route path="platform-settings" element={<AdminPlatformSettingsRoute />} />
                  <Route path="suno-inbound" element={<AdminSunoInboundRoute />} />
                  <Route path="background-work" element={<AdminBackgroundWorkRoute />} />
                  <Route path="org-network" element={<AdminOrgNetworkRoute />} />
                  <Route path="questionnaires" element={<AdminQuestionnairesListRoute />} />
                  <Route path="consent-documents" element={<AdminConsentDocumentsRoute />} />
                  <Route element={<RequirePhiAccess />}>
                    <Route
                      path="questionnaires/:slug/responses/:responseId"
                      element={<AdminQuestionnaireResponseDetailRoute />}
                    />
                    <Route
                      path="questionnaires/:slug/responses"
                      element={<AdminQuestionnaireResponsesRoute />}
                    />
                  </Route>
                  <Route
                    path="questionnaires/:slug/:version"
                    element={<AdminQuestionnaireDetailRoute />}
                  />
                  <Route path="docs" element={<AdminDocsListRoute />} />
                  <Route path="docs/:slug" element={<AdminDocDetailRoute />} />
                </Route>
                <Route path="*" element={<HomeRedirect />} />
              </Route>
            </Route>
            <Route path="*" element={<Navigate to="/auth/initiate" replace />} />
          </Routes>
          <Toaster closeButton />
          <VersionFooter />
        </AppQueryClientProvider>
      </ApiClientProvider>
    </BrowserRouter>
  )
}
