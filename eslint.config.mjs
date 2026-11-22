import baseConfig from '@quiver/eslint-config/base'
import reactConfig from '@quiver/eslint-config/react'

// reactConfig = [...baseConfig, reactSpecificBlock]
// Slice off the base re-spread so we don't double-apply base rules;
// only the react-hooks / react-refresh block needs file scoping.
const reactOnlyEntries = reactConfig.slice(baseConfig.length)

export default [
  { ignores: ['**/dist/**', '**/node_modules/**', '**/.turbo/**'] },
  ...baseConfig,
  ...reactOnlyEntries.map((c) => ({
    ...c,
    files: [
      'apps/web/**/*.{ts,tsx}',
      'apps/ztheme/**/*.{ts,tsx}',
      'packages/core-ui/**/*.{ts,tsx}',
      'packages/care-presenter/**/*.{ts,tsx}',
    ],
  })),
  {
    files: [
      'packages/types/src/schemas/questionnaires.ts',
      'src/schemas/questionnaires.ts',
      'packages/core-ui/src/components/questionnaire/QuestionField.tsx',
      'src/components/questionnaire/QuestionField.tsx',
      'apps/web/src/routes/admin/questionnaires/[[]slug]/responses/[[]responseId].tsx',
      'src/routes/admin/questionnaires/[[]slug]/responses/[[]responseId].tsx',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "SwitchStatement[discriminant.property.name='type']",
          message: 'question type switch is banned',
        },
        {
          selector: "BinaryExpression[operator=/^[!=]==$/][left.property.name='type']",
          message: 'question type comparison is banned',
        },
        {
          selector: "BinaryExpression[operator=/^[!=]==$/][right.property.name='type']",
          message: 'question type comparison is banned',
        },
      ],
    },
  },
]
