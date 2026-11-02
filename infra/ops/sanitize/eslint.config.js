import baseConfig from '@quiver/eslint-config/base'

export default [
  { ignores: ['dist/**', 'node_modules/**'] },
  ...baseConfig,
  {
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/apps/api/**', '**/packages/api-client/**', '@quiver/api-client'],
              message: 'The sanitizer does not import the API or the API client.',
            },
          ],
        },
      ],
      'no-console': 'error',
    },
  },
]
