export type IntegrationShardFile = {
  path: string
  ms: number
  shard: 1 | 2
}

export type IntegrationShardSplit = {
  measuredRun: string
  workers: number
  files: IntegrationShardFile[]
}

/**
 * Measured on ci-pr run 44359648703. Shard 1 is the file whose duration
 * exceeds the other files combined, so nothing else is queued on its worker.
 */
export const integrationShardSplit: IntegrationShardSplit = {
  measuredRun: '44359648703',
  workers: 2,
  files: [
    { path: 'tests/integration/assistant/assistantMcpKpiHistory.test.ts', ms: 441399, shard: 1 },
    { path: 'tests/integration/assistant/assistantIwmsWriteMcp.test.ts', ms: 26448, shard: 2 },
    { path: 'tests/integration/financial/practiceRollupScope.test.ts', ms: 20532, shard: 2 },
    { path: 'tests/integration/assistant/actingOrg.test.ts', ms: 20224, shard: 2 },
    { path: 'tests/integration/assistant/assistantIwmsDeactivate.test.ts', ms: 17791, shard: 2 },
    {
      path: 'tests/integration/kpiHistory/kpiHistoryClosedPractice.integration.test.ts',
      ms: 14691,
      shard: 2,
    },
    { path: 'tests/integration/assistant/assistantIwmsParityDenials.test.ts', ms: 13022, shard: 2 },
    {
      path: 'tests/integration/questionnaires/composite.api.integration.test.ts',
      ms: 11289,
      shard: 2,
    },
    {
      path: 'tests/integration/kpiHistory/kpiHistoryCost.integration.test.ts',
      ms: 10243,
      shard: 2,
    },
    { path: 'tests/integration/assistant/assistantMcp.test.ts', ms: 9030, shard: 2 },
    {
      path: 'tests/integration/questionnaires/consent.api.integration.test.ts',
      ms: 8995,
      shard: 2,
    },
    // QVR-52 signature file was not in measured run 44359648703. Time is an estimate on shard 2.
    {
      path: 'tests/integration/questionnaires/signature.api.integration.test.ts',
      ms: 12000,
      shard: 2,
    },
    { path: 'apps/api/src/mcp/__tests__/iwmsRedaction.test.ts', ms: 8362, shard: 2 },
    { path: 'tests/integration/assistant/assistantIwmsDocuments.test.ts', ms: 7928, shard: 2 },
    { path: 'tests/integration/assistant/operatorAgent.test.ts', ms: 7315, shard: 2 },
    {
      path: 'apps/api/src/__tests__/guest/guestWorkflow.api.integration.test.ts',
      ms: 6931,
      shard: 2,
    },
    {
      path: 'apps/api/src/__tests__/guest/questionnaireCore.api.integration.test.ts',
      ms: 6527,
      shard: 2,
    },
    {
      path: 'tests/integration/kpiHistory/kpiHistoryRetention.integration.test.ts',
      ms: 6259,
      shard: 2,
    },
    { path: 'tests/integration/assistant/assistantIwmsMcp.test.ts', ms: 5451, shard: 2 },
    { path: 'tests/integration/rpt/cohort-recompute-nightly.test.ts', ms: 4977, shard: 2 },
    { path: 'tests/integration/rpt/cohort-recompute-lock.test.ts', ms: 4660, shard: 2 },
    { path: 'tests/integration/financial/forecast.test.ts', ms: 4618, shard: 2 },
    { path: 'tests/integration/financial/dualPathStakeholder.test.ts', ms: 4525, shard: 2 },
    { path: 'tests/integration/rpt/cohort-recompute-http.test.ts', ms: 4422, shard: 2 },
    { path: 'tests/integration/assistant/assistantIwmsWriteDenials.test.ts', ms: 4136, shard: 2 },
    {
      path: 'tests/integration/cdr/adjustmentTypeMapping.api.integration.test.ts',
      ms: 3970,
      shard: 2,
    },
    { path: 'tests/integration/vcp/planner-civil-date.test.ts', ms: 3699, shard: 2 },
    { path: 'tests/integration/financial/opportunityVisits.test.ts', ms: 3482, shard: 2 },
    { path: 'tests/integration/assistant/assistantIwmsScopeWrites.test.ts', ms: 3381, shard: 2 },
    { path: 'tests/integration/noah-es/cert-followup.test.ts', ms: 3171, shard: 2 },
    {
      path: 'tests/integration/cdr/adjustmentTypeMapping.enqueueRollback.integration.test.ts',
      ms: 3092,
      shard: 2,
    },
    {
      path: 'tests/integration/questionnaires/schemaShape.api.integration.test.ts',
      ms: 2680,
      shard: 2,
    },
    { path: 'tests/integration/auth/auth-flow.test.ts', ms: 2556, shard: 2 },
    { path: 'tests/integration/rpt/definitionVersion.test.ts', ms: 2445, shard: 2 },
    { path: 'tests/integration/questionnaires/grids.api.integration.test.ts', ms: 2371, shard: 2 },
    { path: 'apps/api/src/routes/__tests__/assistantRoutes.test.ts', ms: 2204, shard: 2 },
    { path: 'tests/integration/admin/orgs.test.ts', ms: 2020, shard: 2 },
    { path: 'tests/integration/cross-org/access-resolution.test.ts', ms: 1926, shard: 2 },
    {
      path: 'tests/integration/vcp/concessionMappingRebuild.integration.test.ts',
      ms: 1905,
      shard: 2,
    },
    {
      path: 'apps/api/src/__tests__/opsScope/documentCrossOrgWrite.api.integration.test.ts',
      ms: 1899,
      shard: 2,
    },
    { path: 'tests/integration/assistant/assistantIwmsRedaction.test.ts', ms: 1800, shard: 2 },
    { path: 'tests/integration/auth-domains/cognito-sync.test.ts', ms: 1689, shard: 2 },
    { path: 'tests/integration/assistant/assistantDisconnectInvestor.test.ts', ms: 1685, shard: 2 },
    { path: 'tests/integration/assistant/assistantIwmsContactVendor.test.ts', ms: 1618, shard: 2 },
    { path: 'tests/integration/assistant/assistantWriteGate.test.ts', ms: 1562, shard: 2 },
    {
      path: 'apps/api/src/__tests__/orgRelationships/orgRelationships.api.integration.test.ts',
      ms: 1552,
      shard: 2,
    },
    {
      path: 'apps/api/src/__tests__/nonclinicalScope/ouAccessSubdivision.api.integration.test.ts',
      ms: 1509,
      shard: 2,
    },
    {
      path: 'tests/integration/assistant/assistantSupportServiceWrite.test.ts',
      ms: 1492,
      shard: 2,
    },
    {
      path: 'tests/integration/assistant/assistantWriteIdempotencyStore.test.ts',
      ms: 1439,
      shard: 2,
    },
    { path: 'tests/integration/vcp/delivery-rule.test.ts', ms: 1403, shard: 2 },
    {
      path: 'apps/api/src/__tests__/contacts/contactsVendors.api.integration.test.ts',
      ms: 1313,
      shard: 2,
    },
    { path: 'tests/integration/admin/users.test.ts', ms: 1300, shard: 2 },
    { path: 'tests/integration/admin/auth-domains.test.ts', ms: 1239, shard: 2 },
    { path: 'tests/integration/admin/relationships.test.ts', ms: 1215, shard: 2 },
    { path: 'tests/integration/admin/locations.test.ts', ms: 1193, shard: 2 },
    {
      path: 'tests/integration/vcp/adjustmentMappingNetting.integration.test.ts',
      ms: 1137,
      shard: 2,
    },
    {
      path: 'apps/api/src/__tests__/opsScope/ownerScopedAssignment.api.integration.test.ts',
      ms: 1110,
      shard: 2,
    },
    {
      path: 'tests/integration/kpiHistory/kpiHistorySource.integration.test.ts',
      ms: 942,
      shard: 2,
    },
    { path: 'tests/integration/bullseye/default-chart.test.ts', ms: 927, shard: 2 },
    {
      path: 'apps/api/src/__tests__/opsScope/opsXOrgContextWrite.api.integration.test.ts',
      ms: 913,
      shard: 2,
    },
    {
      path: 'apps/api/src/__tests__/opsScope/operationalAdmission.integration.test.ts',
      ms: 832,
      shard: 2,
    },
    { path: 'tests/integration/noah-es/event-activity.test.ts', ms: 730, shard: 2 },
    { path: 'tests/integration/vcp/close-reversal.test.ts', ms: 700, shard: 2 },
    { path: 'apps/api/src/mcp/__tests__/definitionToolScan.test.ts', ms: 678, shard: 2 },
    { path: 'tests/integration/kpiHistory/kpiHistoryWrite.integration.test.ts', ms: 645, shard: 2 },
    { path: 'tests/integration/marketing/qvr155-guest-runs.test.ts', ms: 595, shard: 2 },
    {
      path: 'apps/api/src/__tests__/externalCredentials/externalCredentialWriteAdmission.integration.test.ts',
      ms: 589,
      shard: 2,
    },
    { path: 'tests/integration/vcp/delivery-concessions.test.ts', ms: 565, shard: 2 },
    { path: 'tests/integration/rpt/vcp-precompute-recheck.test.ts', ms: 558, shard: 2 },
    {
      path: 'apps/api/src/__tests__/orgNetwork/orgNetwork.api.integration.test.ts',
      ms: 551,
      shard: 2,
    },
    { path: 'tests/integration/noah-es/harvest-persist.test.ts', ms: 516, shard: 2 },
    { path: 'apps/api/src/mcp/__tests__/assistantMcpSelfAudit.test.ts', ms: 508, shard: 2 },
    { path: 'tests/integration/financial/taxedLineNet.integration.test.ts', ms: 475, shard: 2 },
    { path: 'tests/integration/vcp/close-population.test.ts', ms: 459, shard: 2 },
    { path: 'apps/api/src/__tests__/routes/kpiHistoryPage.route.test.ts', ms: 431, shard: 2 },
    { path: 'apps/api/src/middleware/__tests__/assistantBearer.test.ts', ms: 404, shard: 2 },
    {
      path: 'apps/api/src/__tests__/opsScope/opsPortfolioScoping.api.integration.test.ts',
      ms: 400,
      shard: 2,
    },
    { path: 'apps/api/src/mcp/__tests__/createIwmsRecordTool.test.ts', ms: 389, shard: 2 },
    { path: 'tests/integration/financial/revenueParity.test.ts', ms: 365, shard: 2 },
    {
      path: 'apps/api/src/services/cognito/__tests__/CognitoAccessTokenVerifier.test.ts',
      ms: 363,
      shard: 2,
    },
    {
      path: 'apps/api/src/routes/__tests__/assistantConnectConsentToken.test.ts',
      ms: 358,
      shard: 2,
    },
    { path: 'apps/api/src/mcp/__tests__/getDefinitionTool.test.ts', ms: 357, shard: 2 },
    {
      path: 'apps/api/src/__tests__/migrations/softDeleteEdgesOfDeactivatedOrgs.integration.test.ts',
      ms: 353,
      shard: 2,
    },
    { path: 'apps/api/src/routes/__tests__/assistantSetupStatus.test.ts', ms: 348, shard: 2 },
    { path: 'apps/api/src/mcp/__tests__/iwmsWriteTool.test.ts', ms: 336, shard: 2 },
    {
      path: 'apps/api/src/middleware/__tests__/assistantBearerWriteGate.test.ts',
      ms: 318,
      shard: 2,
    },
    { path: 'tests/integration/rpt/cohort-recompute-dbclock.test.ts', ms: 280, shard: 2 },
    {
      path: 'apps/api/src/services/assistant/__tests__/assistantLimiter.test.ts',
      ms: 273,
      shard: 2,
    },
    {
      path: 'apps/api/src/services/noahEs/__tests__/noahEsCertFollowup.unit.test.ts',
      ms: 269,
      shard: 2,
    },
    { path: 'apps/api/src/mcp/__tests__/getPracticeTool.test.ts', ms: 267, shard: 2 },
    {
      path: 'apps/api/src/services/assistant/__tests__/assistantRuntime.test.ts',
      ms: 251,
      shard: 2,
    },
    { path: 'apps/api/src/mcp/__tests__/iwmsDeactivateTool.test.ts', ms: 246, shard: 2 },
    { path: 'apps/api/src/mcp/__tests__/mcpRateCharge.test.ts', ms: 243, shard: 2 },
    {
      path: 'apps/api/src/services/assistant/__tests__/assistantDeactivateToken.test.ts',
      ms: 242,
      shard: 2,
    },
    {
      path: 'apps/api/src/services/auth/__tests__/clearRevokedActiveOrg.test.ts',
      ms: 241,
      shard: 2,
    },
    { path: 'apps/api/src/mcp/__tests__/iwmsReadTool.test.ts', ms: 240, shard: 2 },
    {
      path: 'apps/api/src/services/kpiHistory/__tests__/kpiHistoryPage.test.ts',
      ms: 234,
      shard: 2,
    },
    { path: 'apps/api/src/mcp/__tests__/kpiHistoryNodeGrammar.test.ts', ms: 233, shard: 2 },
    { path: 'apps/api/src/mcp/__tests__/getKpiHistoryTool.test.ts', ms: 231, shard: 2 },
    { path: 'apps/api/src/mcp/__tests__/listDefinitionsTool.test.ts', ms: 216, shard: 2 },
    {
      path: 'apps/api/src/controllers/__tests__/cdrNoahDeletedController.test.ts',
      ms: 212,
      shard: 2,
    },
    { path: 'apps/api/src/mcp/__tests__/assistantBearerWriteRoutes.test.ts', ms: 212, shard: 2 },
    { path: 'apps/api/src/mcp/__tests__/listPracticesTool.test.ts', ms: 212, shard: 2 },
    { path: 'apps/api/src/mcp/__tests__/assistantMcpMetadata.test.ts', ms: 211, shard: 2 },
    { path: 'apps/api/src/mcp/__tests__/iwmsDeactivateCopy.test.ts', ms: 210, shard: 2 },
    {
      path: 'apps/api/src/services/audit/__tests__/assistantAttribution.test.ts',
      ms: 209,
      shard: 2,
    },
    { path: 'apps/api/src/mcp/__tests__/mcpDeactivatePost.test.ts', ms: 207, shard: 2 },
    {
      path: 'apps/api/src/services/assistant/__tests__/assistantBroker.test.ts',
      ms: 206,
      shard: 2,
    },
    { path: 'apps/api/src/mcp/__tests__/mapComposedRead.test.ts', ms: 204, shard: 2 },
    { path: 'apps/api/src/mcp/__tests__/composedWrite.test.ts', ms: 200, shard: 2 },
    { path: 'apps/api/src/mcp/__tests__/iwmsDeactivateDependents.test.ts', ms: 196, shard: 2 },
    { path: 'apps/api/src/mcp/__tests__/listMyOrgsTool.test.ts', ms: 195, shard: 2 },
    {
      path: 'apps/api/src/services/assistant/__tests__/queryAffectedRows.test.ts',
      ms: 193,
      shard: 2,
    },
    { path: 'apps/api/src/mcp/__tests__/getKpiScopeTreeTool.test.ts', ms: 190, shard: 2 },
    {
      path: 'apps/api/src/services/kpiHistory/__tests__/kpiHistoryLegend.test.ts',
      ms: 188,
      shard: 2,
    },
    {
      path: 'apps/api/src/services/assistant/__tests__/assistantCrypto.test.ts',
      ms: 187,
      shard: 2,
    },
    { path: 'apps/api/src/mcp/__tests__/iwmsListCap.test.ts', ms: 186, shard: 2 },
    {
      path: 'apps/api/src/services/operational/__tests__/readableOpsScope.test.ts',
      ms: 186,
      shard: 2,
    },
    { path: 'tests/integration/helpers/integrationEnv.test.ts', ms: 184, shard: 2 },
    {
      path: 'apps/api/src/services/operational/__tests__/locationUnitMoveAudit.test.ts',
      ms: 179,
      shard: 2,
    },
    { path: 'apps/api/src/services/assistant/__tests__/assistantScope.test.ts', ms: 175, shard: 2 },
    {
      path: 'apps/api/src/services/assistant/__tests__/assistantWriteIdempotency.test.ts',
      ms: 171,
      shard: 2,
    },
    { path: 'apps/api/src/mcp/__tests__/iwmsWriteCatalog.test.ts', ms: 168, shard: 2 },
    {
      path: 'apps/api/src/services/kpiHistory/__tests__/kpiHistoryCursor.test.ts',
      ms: 129,
      shard: 2,
    },
    { path: 'apps/api/src/mcp/__tests__/mcpToolList.test.ts', ms: 107, shard: 2 },
    // QVR-9 files were not in measured run 44359648703. Times are estimates.
    // Shard 2 keeps the long KPI history file alone on shard 1.
    { path: 'tests/integration/noah-es/qvr9-patient-link.test.ts', ms: 1000, shard: 2 },
    { path: 'tests/integration/noah-es/qvr9-patient-audit.test.ts', ms: 1000, shard: 2 },
    { path: 'tests/integration/noah-es/qvr9-forbidden-run.test.ts', ms: 1000, shard: 2 },
    { path: 'tests/integration/noah-es/capture-rejections.test.ts', ms: 1000, shard: 2 },
    { path: 'tests/integration/noah-es/review-detail-size.test.ts', ms: 1000, shard: 2 },
    // QVR-214 file was not in measured run 44359648703. Time is an estimate on shard 2.
    { path: 'tests/integration/noah-es/review-patient-record.test.ts', ms: 1000, shard: 2 },
    // QVR-218 disconnect ignore file was not in measured run 44359648703. Time is an estimate on shard 2.
    { path: 'tests/integration/noah-es/qvr218-disconnect-ignore.test.ts', ms: 1000, shard: 2 },
    {
      path: 'apps/api/src/services/noahEs/__tests__/noahEsWebhook.behavior.test.ts',
      ms: 1000,
      shard: 2,
    },
    {
      path: 'apps/api/src/services/noahEs/__tests__/noahEsQvr9Breaker.cert.test.ts',
      ms: 300,
      shard: 2,
    },
    {
      path: 'apps/api/src/services/noahEs/__tests__/noahEsQvr9PatientLink.cert.test.ts',
      ms: 300,
      shard: 2,
    },
    {
      path: 'apps/api/src/services/noahEs/__tests__/noahEsQvr9DropReason.cert.test.ts',
      ms: 300,
      shard: 2,
    },
    {
      path: 'apps/api/src/services/noahEs/__tests__/noahEsQvr9Hosts.cert.test.ts',
      ms: 300,
      shard: 2,
    },
    {
      path: 'apps/api/src/services/noahEs/__tests__/noahEsQvr9Observability.cert.test.ts',
      ms: 300,
      shard: 2,
    },
    {
      path: 'apps/api/src/services/noahEs/__tests__/noahEsQvr9PatientAudit.cert.test.ts',
      ms: 300,
      shard: 2,
    },
    { path: 'apps/api/src/__tests__/noahEs/noahEs.targets.test.ts', ms: 300, shard: 2 },
    // Presenter-session and QVR-177 files were not in measured run 44359648703. Times are estimates.
    // Shard 2 keeps the long KPI history file alone on shard 1.
    {
      path: 'tests/integration/carePresenter/carePresenterStore.integration.test.ts',
      ms: 1000,
      shard: 2,
    },
    {
      path: 'tests/integration/carePresenter/carePresenterActAs.integration.test.ts',
      ms: 4000,
      shard: 2,
    },
    {
      path: 'apps/api/src/__tests__/iwms/storedFlags.api.integration.test.ts',
      ms: 8000,
      shard: 2,
    },
    { path: 'tests/integration/assistant/qvr179-contract-types.test.ts', ms: 4000, shard: 2 },
    // QVR-261 practice-group roles integration tests (estimated durations on shard 2).
    {
      path: 'apps/api/src/__tests__/migrations/practiceGroupRoles.integration.test.ts',
      ms: 2000,
      shard: 2,
    },
    {
      path: 'apps/api/src/__tests__/orgs/practiceGroupRoles.api.integration.test.ts',
      ms: 2000,
      shard: 2,
    },
    {
      path: 'apps/api/src/__tests__/orgs/practiceGroupFlip.integration.test.ts',
      ms: 2000,
      shard: 2,
    },
    {
      path: 'apps/api/src/__tests__/orgs/practiceGroupTypeTransitions.integration.test.ts',
      ms: 2000,
      shard: 2,
    },
    {
      path: 'apps/api/src/__tests__/orgs/practiceGroupGrantWriters.integration.test.ts',
      ms: 2000,
      shard: 2,
    },
    // QVR-176 per-person feature assignments & access visibility integration tests (shard 2).
    {
      path: 'apps/api/src/__tests__/featureAssignments/networkFeatureAssignments.integration.test.ts',
      ms: 3000,
      shard: 2,
    },
    {
      path: 'apps/api/src/__tests__/featureAssignments/networkFeatureHostGates.integration.test.ts',
      ms: 2500,
      shard: 2,
    },
    {
      path: 'apps/api/src/__tests__/featureAssignments/networkAccessVisibility.integration.test.ts',
      ms: 2500,
      shard: 2,
    },
    {
      path: 'apps/api/src/__tests__/featureAssignments/networkAssignedCatalogMock.integration.test.ts',
      ms: 2000,
      shard: 2,
    },
    {
      path: 'apps/api/src/__tests__/featureAssignments/financialPersonAssignment.integration.test.ts',
      ms: 4000,
      shard: 2,
    },
    {
      path: 'apps/api/src/__tests__/featureAssignments/financialPersonAssignmentBackfill.integration.test.ts',
      ms: 4000,
      shard: 2,
    },
    // QVR-268 Arrow Care visit workspace integration test (shard 2).
    {
      path: 'tests/integration/careWorkspace/careVisitWorkspace.integration.test.ts',
      ms: 2500,
      shard: 2,
    },
    // QVR-224 Arrow Care unaided results & resultsOutcome transition integration test (shard 2).
    {
      path: 'tests/integration/careWorkspace/unaidedResults.integration.test.ts',
      ms: 2500,
      shard: 2,
    },
    // QVR-247 visit-window migration & coordination integration test (shard 2).
    {
      path: 'apps/api/src/__tests__/migrations/cdrVisitWindowSupport.integration.test.ts',
      ms: 2000,
      shard: 2,
    },
    // QVR-221 Suno intake import migration, idempotency, org/match, drift, unmatched, Lane B & authz integration tests (shard 2).
    {
      path: 'apps/api/src/__tests__/migrations/cdrIntakeImport.integration.test.ts',
      ms: 2000,
      shard: 2,
    },
    {
      path: 'tests/integration/cdr/intakeIdempotency.integration.test.ts',
      ms: 2500,
      shard: 2,
    },
    {
      path: 'tests/integration/cdr/intakeOrgAndMatch.integration.test.ts',
      ms: 2000,
      shard: 2,
    },
    {
      path: 'tests/integration/cdr/intakeDriftAndOperator.integration.test.ts',
      ms: 2000,
      shard: 2,
    },
    {
      path: 'tests/integration/cdr/intakeUnmatchedAndAttach.integration.test.ts',
      ms: 2500,
      shard: 2,
    },
    {
      path: 'tests/integration/cdr/visitDayIntakePull.integration.test.ts',
      ms: 2500,
      shard: 2,
    },
    {
      path: 'tests/integration/cdr/cdrIntakeAuthz.integration.test.ts',
      ms: 2500,
      shard: 2,
    },
    // QVR-45 migration 150 is_assignable default & non-assignable guard integration test (shard 2).
    {
      path: 'tests/integration/questionnaires/nonAssignableDefinition.integration.test.ts',
      ms: 2000,
      shard: 2,
    },
    // QVR-152 staff licensure & renewals integration tests (shard 2).
    { path: 'tests/integration/staff/staffAuditAndNpi.test.ts', ms: 2000, shard: 2 },
    { path: 'tests/integration/staff/staffAuthzDenials.test.ts', ms: 2000, shard: 2 },
    { path: 'tests/integration/staff/staffDocuments.test.ts', ms: 2500, shard: 2 },
    { path: 'tests/integration/staff/staffLicensesCrud.test.ts', ms: 2500, shard: 2 },
    { path: 'tests/integration/staff/staffMigrations.test.ts', ms: 1500, shard: 2 },
    // QVR-296 IWMS network host document reads & assistant parity integration tests (shard 2).
    {
      path: 'tests/integration/iwms/networkHostDocuments.api.integration.test.ts',
      ms: 3500,
      shard: 2,
    },
    {
      path: 'tests/integration/iwms/assistantNetworkHostDocuments.api.integration.test.ts',
      ms: 4500,
      shard: 2,
    },
  ],
}
