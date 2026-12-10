import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { ASSISTANT_COVERAGE_FILES } from './scripts/assistantCoverageFiles'
import { noahEsCertCoverageInclude } from './vitest.config'
import { IntegrationDurationSequencer } from './integrationDurationSequencer'
import { integrationTestRuntime } from '../../tests/integration/integrationShardRuntime'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')
const apiSrc = path.join(__dirname, 'src')

const assistantCoverage = process.env.ASSISTANT_COVERAGE === '1'
const runtime = integrationTestRuntime()
const reportsDir = path.join(repoRoot, '.vitest-reports')

const noahEsCertTests = [
  'apps/api/src/services/noahEs/__tests__/noahEsCertFollowup.unit.test.ts',
  'apps/api/src/controllers/__tests__/cdrNoahDeletedController.test.ts',
  'apps/api/src/__tests__/noahEs/noahEs.targets.test.ts',
  'apps/api/src/services/noahEs/__tests__/noahEsQvr9Hosts.cert.test.ts',
  'apps/api/src/services/noahEs/__tests__/noahEsWebhook.behavior.test.ts',
  'apps/api/src/services/noahEs/__tests__/noahEsQvr9DropReason.cert.test.ts',
  'apps/api/src/services/noahEs/__tests__/noahEsQvr9Observability.cert.test.ts',
  'apps/api/src/services/noahEs/__tests__/noahEsQvr9Breaker.cert.test.ts',
  'apps/api/src/services/noahEs/__tests__/noahEsQvr9PatientLink.cert.test.ts',
  'apps/api/src/services/noahEs/__tests__/noahEsQvr9PatientAudit.cert.test.ts',
]

const questionnaireIntegrationTest =
  'apps/api/src/__tests__/guest/questionnaireCore.api.integration.test.ts'

const guestWorkflowIntegrationTest =
  'apps/api/src/__tests__/guest/guestWorkflow.api.integration.test.ts'

const ouAccessSubdivisionTest =
  'apps/api/src/__tests__/nonclinicalScope/ouAccessSubdivision.api.integration.test.ts'

const contactsVendorsTest =
  'apps/api/src/__tests__/contacts/contactsVendors.api.integration.test.ts'

const opsXOrgContextWriteTest =
  'apps/api/src/__tests__/opsScope/opsXOrgContextWrite.api.integration.test.ts'
const opsPortfolioScopingTest =
  'apps/api/src/__tests__/opsScope/opsPortfolioScoping.api.integration.test.ts'
const ownerScopedAssignmentTest =
  'apps/api/src/__tests__/opsScope/ownerScopedAssignment.api.integration.test.ts'

const operationalAdmissionTest =
  'apps/api/src/__tests__/opsScope/operationalAdmission.integration.test.ts'

const externalCredentialWriteAdmissionTest =
  'apps/api/src/__tests__/externalCredentials/externalCredentialWriteAdmission.integration.test.ts'
const externalCredentialRevealIntegrationTest =
  'apps/api/src/__tests__/externalCredentials/externalCredentialReveal.api.integration.test.ts'
const externalCredentialContractLinkIntegrationTest =
  'apps/api/src/__tests__/externalCredentials/externalCredentialContractLink.api.integration.test.ts'

const documentCrossOrgWriteTest =
  'apps/api/src/__tests__/opsScope/documentCrossOrgWrite.api.integration.test.ts'

const orgRelationshipsIntegrationTest =
  'apps/api/src/__tests__/orgRelationships/orgRelationships.api.integration.test.ts'

const softDeleteEdgesOfDeactivatedOrgsTest =
  'apps/api/src/__tests__/migrations/softDeleteEdgesOfDeactivatedOrgs.integration.test.ts'

const orgNetworkIntegrationTest =
  'apps/api/src/__tests__/orgNetwork/orgNetwork.api.integration.test.ts'

const storedFlagsTest = 'apps/api/src/__tests__/iwms/storedFlags.api.integration.test.ts'

const practiceGroupRolesMigrationTest =
  'apps/api/src/__tests__/migrations/practiceGroupRoles.integration.test.ts'

const practiceGroupRolesApiTest =
  'apps/api/src/__tests__/orgs/practiceGroupRoles.api.integration.test.ts'

const practiceGroupFlipTest = 'apps/api/src/__tests__/orgs/practiceGroupFlip.integration.test.ts'

const practiceGroupTypeTransitionsTest =
  'apps/api/src/__tests__/orgs/practiceGroupTypeTransitions.integration.test.ts'

const practiceGroupGrantWritersTest =
  'apps/api/src/__tests__/orgs/practiceGroupGrantWriters.integration.test.ts'

const networkFeatureAssignmentsTest =
  'apps/api/src/__tests__/featureAssignments/networkFeatureAssignments.integration.test.ts'

const networkFeatureHostGatesTest =
  'apps/api/src/__tests__/featureAssignments/networkFeatureHostGates.integration.test.ts'

const networkAccessVisibilityTest =
  'apps/api/src/__tests__/featureAssignments/networkAccessVisibility.integration.test.ts'

const networkAssignedCatalogMockTest =
  'apps/api/src/__tests__/featureAssignments/networkAssignedCatalogMock.integration.test.ts'
const financialPersonAssignmentTest =
  'apps/api/src/__tests__/featureAssignments/financialPersonAssignment.integration.test.ts'
const financialPersonAssignmentBackfillTest =
  'apps/api/src/__tests__/featureAssignments/financialPersonAssignmentBackfill.integration.test.ts'

const cdrVisitWindowSupportMigrationTest =
  'apps/api/src/__tests__/migrations/cdrVisitWindowSupport.integration.test.ts'

const cdrIntakeImportMigrationTest =
  'apps/api/src/__tests__/migrations/cdrIntakeImport.integration.test.ts'

const assistantTests = [
  'apps/api/src/services/assistant/__tests__/**/*.test.ts',
  'apps/api/src/routes/__tests__/assistantRoutes.test.ts',
  'apps/api/src/routes/__tests__/assistantConnectConsentToken.test.ts',
  'apps/api/src/routes/__tests__/assistantSetupStatus.test.ts',
  'apps/api/src/middleware/__tests__/assistantBearer.test.ts',
  'apps/api/src/middleware/__tests__/assistantBearerWriteGate.test.ts',
  'apps/api/src/mcp/__tests__/assistantMcpSelfAudit.test.ts',
  'apps/api/src/services/audit/__tests__/assistantAttribution.test.ts',
  'apps/api/src/mcp/__tests__/assistantBearerWriteRoutes.test.ts',
  'apps/api/src/mcp/__tests__/composedWrite.test.ts',
  'apps/api/src/mcp/__tests__/iwmsWriteTool.test.ts',
  'apps/api/src/mcp/__tests__/iwmsWriteCatalog.test.ts',
  'apps/api/src/mcp/__tests__/iwmsDeactivateCopy.test.ts',
  'apps/api/src/mcp/__tests__/iwmsDeactivateDependents.test.ts',
  'apps/api/src/mcp/__tests__/iwmsDeactivateTool.test.ts',
  'apps/api/src/mcp/__tests__/mcpDeactivatePost.test.ts',
  'apps/api/src/mcp/__tests__/createIwmsRecordTool.test.ts',
  'apps/api/src/services/operational/__tests__/locationUnitMoveAudit.test.ts',
  'apps/api/src/mcp/__tests__/getDefinitionTool.test.ts',
  'apps/api/src/mcp/__tests__/getKpiHistoryTool.test.ts',
  'apps/api/src/mcp/__tests__/kpiHistoryNodeGrammar.test.ts',
  'apps/api/src/mcp/__tests__/getKpiScopeTreeTool.test.ts',
  'apps/api/src/mcp/__tests__/mapComposedRead.test.ts',
  'apps/api/src/mcp/__tests__/definitionToolScan.test.ts',
  'apps/api/src/services/kpiHistory/__tests__/kpiHistoryCursor.test.ts',
  'apps/api/src/services/kpiHistory/__tests__/kpiHistoryPage.test.ts',
  'apps/api/src/services/kpiHistory/__tests__/kpiHistoryLegend.test.ts',
  'apps/api/src/__tests__/routes/kpiHistoryPage.route.test.ts',
  'apps/api/src/mcp/__tests__/getPracticeTool.test.ts',
  'apps/api/src/mcp/__tests__/iwmsListCap.test.ts',
  'apps/api/src/mcp/__tests__/iwmsReadTool.test.ts',
  'apps/api/src/mcp/__tests__/iwmsRedaction.test.ts',
  'apps/api/src/mcp/__tests__/listDefinitionsTool.test.ts',
  'apps/api/src/mcp/__tests__/listPracticesTool.test.ts',
  'apps/api/src/mcp/__tests__/listMyOrgsTool.test.ts',
  'apps/api/src/services/auth/__tests__/clearRevokedActiveOrg.test.ts',
  'apps/api/src/services/operational/__tests__/readableOpsScope.test.ts',
  'apps/api/src/mcp/__tests__/mcpRateCharge.test.ts',
  'apps/api/src/mcp/__tests__/mcpToolList.test.ts',
  'apps/api/src/mcp/__tests__/assistantMcpMetadata.test.ts',
  'apps/api/src/services/cognito/__tests__/CognitoAccessTokenVerifier.test.ts',
]

const noahEsCertCoveragePaths = noahEsCertCoverageInclude.map((file) =>
  ['apps/api', file].join('/'),
)

const signatureCoveragePaths = ['apps/api/src/services/signature/attestationService.ts']

/** Per-file 90% branches for certification files only. Assistant files stay on the coverage script. */
const noahEsCertThresholds = Object.fromEntries(
  noahEsCertCoveragePaths.map((file) => [file, { branches: 90 }]),
)

export default defineConfig({
  root: repoRoot,
  resolve: {
    alias: {
      '@api-src': apiSrc,
      '@quiver/definitions': path.join(repoRoot, 'packages/definitions/src/index.ts'),
      '@vitest/coverage-v8': path.join(__dirname, 'node_modules/@vitest/coverage-v8'),
    },
  },
  test: {
    root: repoRoot,
    environment: 'node',
    globalSetup: [path.join(repoRoot, 'tests/integration/globalSetup.ts')],
    setupFiles: runtime.shard
      ? [
          path.join(repoRoot, 'tests/integration/workerDatabaseSetup.ts'),
          path.join(repoRoot, 'tests/integration/setup.ts'),
        ]
      : [path.join(repoRoot, 'tests/integration/setup.ts')],
    fileParallelism: runtime.fileParallelism,
    ...(runtime.shard ? { sequence: { sequencer: IntegrationDurationSequencer } } : {}),
    ...(runtime.pool == null
      ? {}
      : { pool: runtime.pool, isolate: runtime.isolate, maxWorkers: runtime.maxWorkers }),
    ...(runtime.shard
      ? {
          outputFile: {
            blob: path.join(reportsDir, 'shard-blob.json'),
            json: path.join(reportsDir, 'shard-results.json'),
          },
        }
      : {}),
    include: assistantCoverage
      ? [
          'tests/integration/**/*.test.ts',
          ...noahEsCertTests,
          ...assistantTests,
          questionnaireIntegrationTest,
          guestWorkflowIntegrationTest,
          ouAccessSubdivisionTest,
          contactsVendorsTest,
          opsXOrgContextWriteTest,
          opsPortfolioScopingTest,
          ownerScopedAssignmentTest,
          operationalAdmissionTest,
          externalCredentialWriteAdmissionTest,
          externalCredentialRevealIntegrationTest,
          externalCredentialContractLinkIntegrationTest,
          documentCrossOrgWriteTest,
          orgRelationshipsIntegrationTest,
          softDeleteEdgesOfDeactivatedOrgsTest,
          orgNetworkIntegrationTest,
          storedFlagsTest,
          practiceGroupRolesMigrationTest,
          practiceGroupRolesApiTest,
          practiceGroupFlipTest,
          practiceGroupTypeTransitionsTest,
          practiceGroupGrantWritersTest,
          networkFeatureAssignmentsTest,
          networkFeatureHostGatesTest,
          networkAccessVisibilityTest,
          networkAssignedCatalogMockTest,
          financialPersonAssignmentTest,
          financialPersonAssignmentBackfillTest,
          cdrVisitWindowSupportMigrationTest,
          cdrIntakeImportMigrationTest,
        ]
      : [
          'tests/integration/**/*.test.ts',
          ...noahEsCertTests,
          questionnaireIntegrationTest,
          guestWorkflowIntegrationTest,
          ouAccessSubdivisionTest,
          contactsVendorsTest,
          opsXOrgContextWriteTest,
          opsPortfolioScopingTest,
          ownerScopedAssignmentTest,
          operationalAdmissionTest,
          externalCredentialWriteAdmissionTest,
          externalCredentialRevealIntegrationTest,
          externalCredentialContractLinkIntegrationTest,
          documentCrossOrgWriteTest,
          orgRelationshipsIntegrationTest,
          softDeleteEdgesOfDeactivatedOrgsTest,
          orgNetworkIntegrationTest,
          storedFlagsTest,
          practiceGroupRolesMigrationTest,
          practiceGroupRolesApiTest,
          practiceGroupFlipTest,
          practiceGroupTypeTransitionsTest,
          practiceGroupGrantWritersTest,
          networkFeatureAssignmentsTest,
          networkFeatureHostGatesTest,
          networkAccessVisibilityTest,
          networkAssignedCatalogMockTest,
          financialPersonAssignmentTest,
          financialPersonAssignmentBackfillTest,
          cdrVisitWindowSupportMigrationTest,
          cdrIntakeImportMigrationTest,
        ],
    testTimeout: 120_000,
    // Same budget as a test, so a slow rollup beforeAll can finish.
    // A hook that hangs still fails when this budget runs out. The budget is not evidence the hook was healthy.
    hookTimeout: 120_000,
    coverage: assistantCoverage
      ? {
          enabled: true,
          provider: 'v8' as const,
          reporter: ['json', 'text', 'text-summary'],
          reportsDirectory: process.env.ASSISTANT_COVERAGE_DIR ?? 'apps/api/coverage/integration',
          include: [...noahEsCertCoveragePaths, ...ASSISTANT_COVERAGE_FILES],
          ...(runtime.enforceCoverageThresholds
            ? { thresholds: { perFile: true, ...noahEsCertThresholds } }
            : {}),
        }
      : {
          provider: 'v8',
          reporter: ['text', 'text-summary'],
          include: [...noahEsCertCoveragePaths, ...signatureCoveragePaths],
          ...(runtime.enforceCoverageThresholds
            ? { thresholds: { branches: 90, perFile: true } }
            : {}),
        },
    server: {
      deps: {
        /** Resolve transitive `@aws-sdk/*` and other CJS deps from `apps/api` when tests live at repo root. */
        inline: [/@aws-sdk\//, 'supertest', 'superagent', '@quiver/definitions'],
      },
    },
  },
})
