import type { QuestionnaireSchema } from '../schemas/questionnaires.js'

export const DHI_QUESTIONNAIRE_SLUG = 'dhi'

export const DHI_QUESTIONNAIRE_TITLE = 'Dizziness Handicap Inventory'

const DHI_OPTIONS = [
  { code: 'yes', label: 'Yes' },
  { code: 'sometimes', label: 'Sometimes' },
  { code: 'no', label: 'No' },
] as const

const DHI_OPTION_WEIGHTS = { yes: 4, sometimes: 2, no: 0 }

/** Full 25-item DHI with domain prefix (P/E/F). FEAT-26 launch drill-down for Balance. */
const DHI_ITEMS: Array<{
  id: string
  domain: 'physical' | 'emotional' | 'functional'
  prompt: string
}> = [
  {
    id: 'p01',
    domain: 'physical',
    prompt: 'Does looking up increase your problem?',
  },
  {
    id: 'e02',
    domain: 'emotional',
    prompt: 'Because of your problem, do you feel frustrated?',
  },
  {
    id: 'f03',
    domain: 'functional',
    prompt: 'Because of your problem, do you restrict your travel for business or recreation?',
  },
  {
    id: 'p04',
    domain: 'physical',
    prompt: 'Does walking down the aisle of a supermarket increase your problem?',
  },
  {
    id: 'f05',
    domain: 'functional',
    prompt: 'Because of your problem, do you have difficulty getting into or out of bed?',
  },
  {
    id: 'f06',
    domain: 'functional',
    prompt:
      'Does your problem significantly restrict your participation in social activities such as going out to dinner, going to movies, dancing, or to parties?',
  },
  {
    id: 'f07',
    domain: 'functional',
    prompt: 'Because of your problem, do you have difficulty reading?',
  },
  {
    id: 'p08',
    domain: 'physical',
    prompt:
      'Does performing more ambitious activities like sports, dancing, household chores such as sweeping or putting dishes away increase your problem?',
  },
  {
    id: 'e09',
    domain: 'emotional',
    prompt:
      'Because of your problem, are you afraid to leave home without having someone with you?',
  },
  {
    id: 'e10',
    domain: 'emotional',
    prompt: 'Because of your problem, have you been embarrassed in front of others?',
  },
  {
    id: 'p11',
    domain: 'physical',
    prompt: 'Do quick movements of your head increase your problem?',
  },
  {
    id: 'f12',
    domain: 'functional',
    prompt: 'Because of your problem, do you avoid heights?',
  },
  {
    id: 'p13',
    domain: 'physical',
    prompt: 'Does turning over in bed increase your problem?',
  },
  {
    id: 'f14',
    domain: 'functional',
    prompt:
      'Because of your problem, is it difficult for you to do strenuous housework or yard work?',
  },
  {
    id: 'e15',
    domain: 'emotional',
    prompt: 'Because of your problem, are you afraid people may think you are intoxicated?',
  },
  {
    id: 'f16',
    domain: 'functional',
    prompt: 'Because of your problem, is it difficult for you to go for a walk by yourself?',
  },
  {
    id: 'p17',
    domain: 'physical',
    prompt: 'Does walking down a sidewalk increase your problem?',
  },
  {
    id: 'e18',
    domain: 'emotional',
    prompt: 'Because of your problem, is it difficult for you to concentrate?',
  },
  {
    id: 'f19',
    domain: 'functional',
    prompt:
      'Because of your problem, is it difficult for you to go for a walk around your house in the dark?',
  },
  {
    id: 'e20',
    domain: 'emotional',
    prompt: 'Because of your problem, are you afraid to stay home alone?',
  },
  {
    id: 'e21',
    domain: 'emotional',
    prompt: 'Because of your problem, do you feel handicapped?',
  },
  {
    id: 'e22',
    domain: 'emotional',
    prompt:
      'Has your problem placed stress on your relationship with members of your family or friends?',
  },
  {
    id: 'e23',
    domain: 'emotional',
    prompt: 'Because of your problem, are you depressed?',
  },
  {
    id: 'f24',
    domain: 'functional',
    prompt: 'Does your problem interfere with your job or household responsibilities?',
  },
  {
    id: 'p25',
    domain: 'physical',
    prompt: 'Does bending over increase your problem?',
  },
]

const DHI_QUESTION_IDS = DHI_ITEMS.map((item) => item.id)

const PHYSICAL_IDS = DHI_ITEMS.filter((i) => i.domain === 'physical').map((i) => i.id)
const EMOTIONAL_IDS = DHI_ITEMS.filter((i) => i.domain === 'emotional').map((i) => i.id)
const FUNCTIONAL_IDS = DHI_ITEMS.filter((i) => i.domain === 'functional').map((i) => i.id)

export const DHI_QUESTIONNAIRE: QuestionnaireSchema = {
  schemaVersion: 1,
  attribution: {
    shortText: 'DHI: Jacobson GP, Newman CW (1990). Arch Otolaryngol Head Neck Surg 116(4):424-7.',
    fullText:
      'Dizziness Handicap Inventory (DHI).\n\n' +
      'Jacobson GP, Newman CW: The development of the Dizziness Handicap Inventory. ' +
      'Arch Otolaryngol Head Neck Surg 1990;116(4):424-7.\n\n' +
      'Minimum clinically important difference (MCID): 18 points.\n\n' +
      'Catalog publication requires compliance clearance before use in production.',
    modalTitle: 'DHI attribution & licensing',
  },
  metadata: {
    description:
      'Full 25-item Dizziness Handicap Inventory with Physical, Emotional, and Functional subscales. Self-administered drill-down when Balance Likert screen > 5.',
    domain: 'clinical',
    category: 'balance',
    intendedPersonas: ['Patient'],
    intendedApps: ['ClinicalSuite'],
  },
  sections: [
    {
      id: 'dhi_items',
      title: 'Dizziness Handicap Inventory',
      description:
        'The purpose of this questionnaire is to identify difficulties that you may be experiencing because of your dizziness. Please answer every question.',
      order: 0,
    },
  ],
  questions: DHI_ITEMS.map((item, i) => ({
    id: item.id,
    type: 'single_select' as const,
    prompt: item.prompt,
    required: true,
    sectionId: 'dhi_items',
    order: i,
    options: [...DHI_OPTIONS],
  })),
  scoring: [
    {
      kind: 'declarative',
      name: 'dhi_total',
      description:
        'Sum of Yes (4), Sometimes (2), No (0) across 25 items. Range 0-100. MCID = 18 points.',
      terms: DHI_QUESTION_IDS.map((questionId) => ({
        questionId,
        optionWeights: DHI_OPTION_WEIGHTS,
      })),
      subscales: [
        { name: 'physical', termQuestionIds: PHYSICAL_IDS },
        { name: 'emotional', termQuestionIds: EMOTIONAL_IDS },
        { name: 'functional', termQuestionIds: FUNCTIONAL_IDS },
      ],
    },
  ],
}
