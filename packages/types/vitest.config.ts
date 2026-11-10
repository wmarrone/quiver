import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: [
        'src/marketingListName.ts',
        'src/audiogram/audgDataV1.ts',
        'src/schemas/questionnaires/answerPath.ts',
        'src/schemas/questionnaires/itemTypes/shared.ts',
        'src/schemas/questionnaires/itemTypes/formatDefaultAnswer.ts',
        'src/schemas/questionnaires/itemTypes/isAnswerValueEmpty.ts',
        'src/schemas/questionnaires/itemTypes/registry.ts',
        'src/schemas/questionnaires/itemTypes/singleSelect.ts',
        'src/schemas/questionnaires/itemTypes/multiSelect.ts',
        'src/schemas/questionnaires/itemTypes/freeText.ts',
        'src/schemas/questionnaires/itemTypes/numeric.ts',
        'src/schemas/questionnaires/itemTypes/scale.ts',
        'src/schemas/questionnaires/itemTypes/scalePoints.ts',
        'src/schemas/questionnaires/itemTypes/scaleGrid.ts',
        'src/schemas/questionnaires/itemTypes/rowGrid.ts',
        'src/schemas/questionnaires/itemTypes/gridCommon.ts',
        'src/schemas/questionnaires/itemTypes/date.ts',
        'src/schemas/questionnaires/itemTypes/boolean.ts',
        'src/schemas/questionnaires/itemTypes/composite.ts',
        'src/schemas/questionnaires/visibleAnswers.ts',
        'src/schemas/questionnaires/acceptVisibleAnswers.ts',
        'src/schemas/questionnaires/fieldChecks.ts',
        'src/schemas/questionnaires/plainText.ts',
      ],
      thresholds: {
        perFile: true,
        statements: 90,
        branches: 90,
        functions: 90,
        lines: 90,
      },
    },
  },
})
