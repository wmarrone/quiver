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
    ],
  })),
]
