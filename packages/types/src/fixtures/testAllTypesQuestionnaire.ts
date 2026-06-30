import type { QuestionnaireSchema } from '../schemas/questionnaires.js'
import { TEST_ALL_TYPES_QUESTIONNAIRE_SLUG } from '../schemas/questionnaires.js'

export { TEST_ALL_TYPES_QUESTIONNAIRE_SLUG }

/**
 * All-types test questionnaire exercising every launch question type,
 * conditional display, and declarative scoring (FEAT-26 FR-14).
 */
export const TEST_ALL_TYPES_QUESTIONNAIRE: QuestionnaireSchema = {
  schemaVersion: 1,
  attribution: {
    shortText: '© Example Instrument. Used for platform testing only.',
    fullText:
      'This is sample attribution text for QA.\n\nLicensed instruments (THI, DHI, SWEMWBS, COSI, Mini-Cog, etc.) will carry real copyright and licensing language here once compliance clears them for catalog publication.',
    modalTitle: 'Attribution & licensing (sample)',
  },
  metadata: {
    description:
      'Platform test questionnaire covering all seven question types, conditional logic, and scoring.',
    domain: 'platform',
    category: 'test',
    intendedPersonas: ['SysAdmin'],
    intendedApps: ['ClinicalSuite', 'BusinessSuite'],
  },
  sections: [
    {
      id: 'basics',
      title: 'Basics',
      description: 'Core question types',
      order: 0,
    },
    {
      id: 'followup',
      title: 'Follow-up',
      description: 'Conditional and advanced types',
      order: 1,
    },
  ],
  questions: [
    {
      id: 'preferred_contact',
      type: 'single_select',
      prompt: 'How would you prefer to be contacted?',
      helpText: 'Select one option.',
      required: true,
      sectionId: 'basics',
      order: 0,
      options: [
        { code: 'email', label: 'Email' },
        { code: 'phone', label: 'Phone' },
        { code: 'mail', label: 'Mail' },
      ],
    },
    {
      id: 'interests',
      type: 'multi_select',
      prompt: 'Which topics interest you? (select all that apply)',
      required: true,
      sectionId: 'basics',
      order: 1,
      minSelections: 1,
      maxSelections: 3,
      options: [
        { code: 'hearing', label: 'Hearing health' },
        { code: 'balance', label: 'Balance' },
        { code: 'tinnitus', label: 'Tinnitus' },
        { code: 'accessories', label: 'Accessories' },
      ],
    },
    {
      id: 'comments',
      type: 'free_text',
      prompt: 'Any additional comments?',
      required: false,
      sectionId: 'basics',
      order: 2,
      maxLength: 500,
      multiline: true,
    },
    {
      id: 'years_experience',
      type: 'numeric',
      prompt: 'How many years of experience do you have in audiology?',
      required: true,
      sectionId: 'basics',
      order: 3,
      min: 0,
      max: 60,
      integerOnly: true,
    },
    {
      id: 'satisfaction',
      type: 'scale',
      prompt: 'Rate your overall satisfaction (1 = low, 5 = high)',
      required: true,
      sectionId: 'basics',
      order: 4,
      min: 1,
      max: 5,
      step: 1,
      minLabel: 'Low',
      maxLabel: 'High',
    },
    {
      id: 'start_date',
      type: 'date',
      prompt: 'When did you start using our services?',
      required: true,
      sectionId: 'basics',
      order: 5,
      minDate: '2020-01-01',
      maxDate: '2030-12-31',
    },
    {
      id: 'newsletter',
      type: 'boolean',
      prompt: 'Would you like to receive our newsletter?',
      required: true,
      sectionId: 'basics',
      order: 6,
      trueLabel: 'Yes, sign me up',
      falseLabel: 'No thanks',
    },
    {
      id: 'phone_number',
      type: 'free_text',
      prompt: 'What is your phone number?',
      helpText: 'Shown only when Phone is selected as preferred contact.',
      required: true,
      sectionId: 'followup',
      order: 7,
      maxLength: 20,
      multiline: false,
      showIf: { operator: 'equals', questionId: 'preferred_contact', value: 'phone' },
    },
    {
      id: 'followup_detail',
      type: 'free_text',
      prompt: 'Tell us more about your hearing interest.',
      required: false,
      sectionId: 'followup',
      order: 8,
      maxLength: 300,
      multiline: false,
      showIf: { operator: 'in', questionId: 'interests', values: ['hearing'] },
    },
  ],
  scoring: [
    {
      kind: 'declarative',
      name: 'engagement_score',
      description: 'Weighted engagement score from satisfaction and experience.',
      terms: [
        { questionId: 'satisfaction', weight: 2 },
        { questionId: 'years_experience', weight: 0.5 },
        {
          questionId: 'newsletter',
          optionWeights: { true: 5, false: 0 },
        },
      ],
      cutoffs: [
        { max: 9, label: 'Low' },
        { min: 10, max: 19, label: 'Medium' },
        { min: 20, label: 'High' },
      ],
    },
  ],
}

export const TEST_ALL_TYPES_QUESTIONNAIRE_TITLE = 'All Types Test Questionnaire'
