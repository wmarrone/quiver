import type { QuestionnaireSchema } from '../schemas/questionnaires.js'

export const MINI_COG_QUESTIONNAIRE_SLUG = 'mini-cog'

export const MINI_COG_QUESTIONNAIRE_TITLE = 'Mini-Cog'

/** Six word-list versions from the official Mini-Cog administration sheet. */
export const MINI_COG_WORD_LISTS: Record<string, [string, string, string]> = {
  '1': ['Banana', 'Sunrise', 'Chair'],
  '2': ['Leader', 'Season', 'Table'],
  '3': ['Village', 'Kitchen', 'Baby'],
  '4': ['River', 'Nation', 'Finger'],
  '5': ['Captain', 'Garden', 'Picture'],
  '6': ['Daughter', 'Heaven', 'Mountain'],
}

export const MINI_COG_QUESTIONNAIRE: QuestionnaireSchema = {
  schemaVersion: 1,
  attribution: {
    shortText:
      'Mini-Cog™ © S. Borson. Reprinted with permission for clinical and educational purposes.',
    fullText:
      'Mini-Cog™ © S. Borson. All rights reserved. Reprinted with permission of the author solely for clinical and educational purposes.\n\n' +
      'May not be modified or used for commercial, marketing, or research purposes without permission of the author (soob@uw.edu).\n\n' +
      'Borson S, Scanlan JM, Chen PJ et al. The Mini-Cog as a screen for dementia: Validation in a population-based sample. J Am Geriatr Soc 2003;51:1451-1454.\n\n' +
      'Positive screen cutoff: total score ≤ 2 (scores 0-2). SME to confirm vs. ≤ 3 for higher sensitivity.\n\n' +
      'Catalog publication requires compliance clearance for commercial SaaS embedding before use in production.',
    modalTitle: 'Mini-Cog attribution & licensing',
  },
  metadata: {
    description:
      'Brief cognitive screen: three-word registration and delayed recall plus clock-drawing test. Clinician-administered drill-down when Cognition Likert screen > 5.',
    domain: 'clinical',
    category: 'cognition',
    intendedPersonas: ['HCP', 'Patient'],
    intendedApps: ['ClinicalSuite'],
  },
  sections: [
    {
      id: 'administration',
      title: 'Mini-Cog Administration',
      description:
        'Clinician-administered cognitive screen (~3 minutes): three-word registration, clock drawing, and delayed recall.',
      order: 0,
    },
  ],
  questions: [
    {
      id: 'word_list_version',
      type: 'single_select',
      prompt: 'Word list version used for this administration',
      helpText: 'Use an alternative version for repeated administrations.',
      required: true,
      sectionId: 'administration',
      order: 0,
      options: [
        { code: '1', label: 'Version 1 — Banana, Sunrise, Chair' },
        { code: '2', label: 'Version 2 — Leader, Season, Table' },
        { code: '3', label: 'Version 3 — Village, Kitchen, Baby' },
        { code: '4', label: 'Version 4 — River, Nation, Finger' },
        { code: '5', label: 'Version 5 — Captain, Garden, Picture' },
        { code: '6', label: 'Version 6 — Daughter, Heaven, Mountain' },
      ],
    },
    {
      id: 'recall_word_1',
      type: 'boolean',
      prompt: 'First word recalled spontaneously without cueing',
      required: true,
      sectionId: 'administration',
      order: 1,
      trueLabel: 'Recalled',
      falseLabel: 'Not recalled',
    },
    {
      id: 'recall_word_2',
      type: 'boolean',
      prompt: 'Second word recalled spontaneously without cueing',
      required: true,
      sectionId: 'administration',
      order: 2,
      trueLabel: 'Recalled',
      falseLabel: 'Not recalled',
    },
    {
      id: 'recall_word_3',
      type: 'boolean',
      prompt: 'Third word recalled spontaneously without cueing',
      required: true,
      sectionId: 'administration',
      order: 3,
      trueLabel: 'Recalled',
      falseLabel: 'Not recalled',
    },
    {
      id: 'clock_draw',
      type: 'single_select',
      prompt: 'Clock drawing score',
      helpText:
        'Normal (2 pts): all numbers in correct sequence and position, hands at 11 and 2 (11:10), no missing or duplicate numbers. Abnormal or refusal = 0 pts.',
      required: true,
      sectionId: 'administration',
      order: 4,
      options: [
        { code: 'normal', label: 'Normal clock (2 points)' },
        { code: 'abnormal', label: 'Abnormal or refusal (0 points)' },
      ],
    },
    {
      id: 'notes',
      type: 'free_text',
      prompt: 'Clinician notes (optional)',
      required: false,
      sectionId: 'administration',
      order: 5,
      maxLength: 2000,
      multiline: true,
    },
  ],
  scoring: [
    {
      kind: 'declarative',
      name: 'mini_cog_total',
      description:
        'Word recall (0-3) plus clock draw (0 or 2). Range 0-5. Positive screen when total ≤ 2.',
      terms: [
        {
          questionId: 'recall_word_1',
          optionWeights: { true: 1, false: 0 },
        },
        {
          questionId: 'recall_word_2',
          optionWeights: { true: 1, false: 0 },
        },
        {
          questionId: 'recall_word_3',
          optionWeights: { true: 1, false: 0 },
        },
        {
          questionId: 'clock_draw',
          optionWeights: { normal: 2, abnormal: 0 },
        },
      ],
      cutoffs: [
        { min: 0, max: 2, label: 'Positive screen' },
        { min: 3, max: 5, label: 'Negative screen' },
      ],
    },
  ],
}
