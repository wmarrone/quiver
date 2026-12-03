import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { configDefaults, defineConfig } from 'vitest/config'
import { assistantUnitCoverageInclude } from './scripts/assistantCoverageFiles'

const dirname = path.dirname(fileURLToPath(import.meta.url))
const assistantSources = assistantUnitCoverageInclude()

/** Certification follow-up files measured at 90% branch coverage. */
export const noahEsCertCoverageInclude = [
  'src/services/noahEs/noahEsLifecycleWriter.ts',
  'src/services/noahEs/noahEsDeprecationHeaders.ts',
  'src/services/noahEs/noahEsPatientDeleted.ts',
  'src/services/noahEs/noahEsPatientMerged.ts',
  'src/services/noahEs/noahEsActionDeleted.ts',
  'src/services/noahEs/noahEsFieldRequirements.ts',
  'src/services/noahEs/noahEsReferenceIds.ts',
  'src/services/cdr/activePatient.ts',
  'src/services/cdr/activeMeasure.ts',
  'src/services/cdr/noahDeletedRead.ts',
  'src/controllers/cdrNoahDeletedController.ts',
  'src/entities/NoahEsGuidTombstone.ts',
  'src/entities/NoahEsActionTombstone.ts',
  'src/services/noahEs/allowlist.ts',
  'src/services/noahEs/noahEsTargets.ts',
  'src/services/noahEs/NoahEsWebhookService.ts',
  'src/services/noahEs/noahEsForbiddenBreaker.ts',
  'src/services/noahEs/noahEsEventPatientLookup.ts',
  'src/services/noahEs/noahEsPatientAudit.ts',
]

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.ts', 'src/http/**/*.test.ts'],
    exclude: [
      ...configDefaults.exclude,
      'src/__tests__/guest/questionnaireCore.api.integration.test.ts',
    ],
    // Unit `--coverage` measures the download filename helper. Noah ES
    // certification files are measured by vitest.integration.config.ts.
    coverage: {
      provider: 'v8',
      include: [
        'src/http/contentDisposition.ts',
        'src/cdr/adapters/suno/stimulusSignalOutput.ts',
        'src/cdr/adapters/suno/audgWeberMasking.ts',
        'src/cdr/adapters/suno/audgComfortLevels.ts',
        'src/cdr/adapters/suno/audgSectionMap.ts',
        'src/services/cdr/audgBackfillAccounting.ts',
        'src/jobs/clinical-measures-backfill/args.ts',
        'src/services/cdr/clinicalMeasuresBackfillGate.ts',
        'src/services/arrowSpeechIndex/asiMeasureExtract.ts',
        'src/services/arrowSpeechIndex/asiEngine.ts',
        'src/services/arrowSpeechIndex/siiEngine.ts',
        'src/services/arrowSpeechIndex/asiConfig.ts',
        'src/services/arrowSpeechIndex/asiBandConfig.ts',
        'src/services/arrowSpeechIndex/asiThirdOctaveConfig.ts',
        'src/services/workflows/assignableDefinitionGuard.ts',
      ],
      thresholds: {
        perFile: true,
        statements: 90,
        branches: 90,
        functions: 90,
        lines: 90,
      },
    },
    setupFiles: [path.join(dirname, 'src/__tests__/support/vitestSetup.ts')],
    testTimeout: 30_000,
    ...(process.env.ASSISTANT_COVERAGE === '1'
      ? {
          coverage: {
            enabled: true,
            provider: 'v8' as const,
            reporter: ['json'],
            reportsDirectory: process.env.ASSISTANT_COVERAGE_DIR ?? 'coverage/unit',
            include: assistantSources,
          },
        }
      : {}),
  },
})
