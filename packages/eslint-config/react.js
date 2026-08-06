import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import baseConfig from './base.js'

/**
 * jsx-a11y: curated regression guards (not full recommended).
 * Recommended is too noisy against the existing web/core-ui tree for day-one CI.
 * Focus on label/ARIA/alt/keyboard affordances that catch common regressions.
 */
const jsxA11yRules = {
  'jsx-a11y/alt-text': 'error',
  'jsx-a11y/aria-activedescendant-has-tabindex': 'error',
  'jsx-a11y/aria-props': 'error',
  'jsx-a11y/aria-proptypes': 'error',
  'jsx-a11y/aria-role': 'error',
  'jsx-a11y/aria-unsupported-elements': 'error',
  'jsx-a11y/click-events-have-key-events': 'warn',
  'jsx-a11y/interactive-supports-focus': 'warn',
  // Radix/shadcn controls are components, not native inputs — teach the rule.
  'jsx-a11y/label-has-associated-control': [
    'error',
    {
      controlComponents: [
        'Checkbox',
        'Input',
        'InputGroupInput',
        'Select',
        'SelectTrigger',
        'Switch',
        'Textarea',
        'Combobox',
        'ComboboxInput',
        'Slider',
        'RadioGroup',
        'RadioGroupItem',
      ],
      depth: 3,
    },
  ],
  'jsx-a11y/no-access-key': 'error',
  'jsx-a11y/no-redundant-roles': 'warn',
  'jsx-a11y/role-has-required-aria-props': 'error',
  'jsx-a11y/role-supports-aria-props': 'error',
  'jsx-a11y/tabindex-no-positive': 'warn',
}

export default [
  ...baseConfig,
  {
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
      'jsx-a11y': jsxA11y,
    },
    languageOptions: {
      parserOptions: {
        ecmaFeatures: {
          jsx: true,
        },
      },
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      ...jsxA11yRules,
    },
  },
]
