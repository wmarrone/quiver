import type { QuestionnaireSchema } from '../schemas/questionnaires.js'

export const THI_QUESTIONNAIRE_SLUG = 'thi'

export const THI_QUESTIONNAIRE_TITLE = 'Tinnitus Handicap Inventory'

const THI_OPTIONS = [
  { code: 'yes', label: 'Yes' },
  { code: 'sometimes', label: 'Sometimes' },
  { code: 'no', label: 'No' },
] as const

const THI_OPTION_WEIGHTS = { yes: 4, sometimes: 2, no: 0 }

/** Full 25-item THI (Starkey FORM2617). FEAT-26 launch drill-down for Tinnitus. */
const THI_PROMPTS = [
  'Because of your tinnitus, is it difficult for you to concentrate?',
  'Does the loudness of your tinnitus make it difficult for you to hear people?',
  'Does your tinnitus make you angry?',
  'Does your tinnitus make you feel confused?',
  'Because of your tinnitus, do you feel desperate?',
  'Do you complain a great deal about your tinnitus?',
  'Because of your tinnitus, do you have trouble falling to sleep at night?',
  'Do you feel as though you cannot escape your tinnitus?',
  'Does your tinnitus interfere with your ability to enjoy your social activities (such as going out to dinner, to the movies)?',
  'Because of your tinnitus, do you feel frustrated?',
  'Because of your tinnitus, do you feel that you have a terrible disease?',
  'Does your tinnitus make it difficult for you to enjoy life?',
  'Does your tinnitus interfere with your job or household responsibilities?',
  'Because of your tinnitus, do you find that you are often irritable?',
  'Because of your tinnitus, is it difficult for you to read?',
  'Does your tinnitus make you upset?',
  'Do you feel that your tinnitus problem has placed stress on your relationships with members of your family and friends?',
  'Do you find it difficult to focus your attention away from your tinnitus and on other things?',
  'Do you feel that you have no control over your tinnitus?',
  'Because of your tinnitus, do you often feel tired?',
  'Because of your tinnitus, do you feel depressed?',
  'Does your tinnitus make you feel anxious?',
  'Do you feel that you can no longer cope with your tinnitus?',
  'Does your tinnitus get worse when you are under stress?',
  'Does your tinnitus make you feel insecure?',
] as const

const THI_QUESTION_IDS = THI_PROMPTS.map((_, i) => `q${i + 1}`)

export const THI_QUESTIONNAIRE: QuestionnaireSchema = {
  schemaVersion: 1,
  attribution: {
    shortText:
      '© 2013 Starkey Hearing Technologies. THI: Newman, Jacobson & Spitzer (1996). Severity grades: McCombe et al. (2001).',
    fullText:
      'Tinnitus Handicap Inventory (THI).\n\n' +
      'Newman, C.W., Jacobson, G.P., Spitzer, J.B. (1996). Development of the Tinnitus Handicap Inventory. ' +
      'Arch Otolaryngol Head Neck Surg, 122, 143-8.\n\n' +
      'McCombe, A., Baguely, D., Coles, R., McKenna, L., McKinney, C. & Windle-Taylor, P. (2001). ' +
      'Guidelines for the grading of tinnitus severity. Clin Otolaryngol 26, 388-393.\n\n' +
      '© 2013 Starkey Hearing Technologies. All Rights Reserved.\n\n' +
      'Catalog publication requires compliance clearance before use in production.',
    modalTitle: 'THI attribution & licensing',
  },
  metadata: {
    description:
      'Full 25-item Tinnitus Handicap Inventory. Self-administered drill-down when Tinnitus Likert screen > 5.',
    domain: 'clinical',
    category: 'tinnitus',
    intendedPersonas: ['Patient'],
    intendedApps: ['ClinicalSuite'],
  },
  sections: [
    {
      id: 'thi_items',
      title: 'Tinnitus Handicap Inventory',
      description:
        'The purpose of this questionnaire is to identify difficulties that you may be experiencing because of your tinnitus. Please answer every question.',
      order: 0,
    },
  ],
  questions: THI_PROMPTS.map((prompt, i) => ({
    id: THI_QUESTION_IDS[i]!,
    type: 'single_select' as const,
    prompt,
    required: true,
    sectionId: 'thi_items',
    order: i,
    options: [...THI_OPTIONS],
  })),
  scoring: [
    {
      kind: 'declarative',
      name: 'thi_total',
      description: 'Sum of Yes (4), Sometimes (2), No (0) across 25 items. Range 0-100.',
      terms: THI_QUESTION_IDS.map((questionId) => ({
        path: questionId,
        optionWeights: THI_OPTION_WEIGHTS,
      })),
      cutoffs: [
        { min: 0, max: 17, label: 'Slight' },
        { min: 18, max: 37, label: 'Mild' },
        { min: 38, max: 57, label: 'Moderate' },
        { min: 58, max: 77, label: 'Severe' },
        { min: 78, max: 100, label: 'Catastrophic' },
      ],
    },
  ],
}
