import type { QuestionnaireSchema } from '../schemas/questionnaires.js'

export const CLINIC_PERSONA_QUESTIONNAIRE_SLUG = 'clinic-persona-assess'

export const CLINIC_PERSONA_QUESTIONNAIRE_TITLE = 'Audiology Clinic Persona Assessment'

const LIKERT_OPTIONS = [
  { code: '1', label: 'Strongly disagree' },
  { code: '2', label: 'Disagree' },
  { code: '3', label: 'Neutral' },
  { code: '4', label: 'Agree' },
  { code: '5', label: 'Strongly agree' },
  { code: 'dk', label: "Don't know / N/A" },
] as const

/** Question prompts grouped by section (from FEAT-39 persona assessment). */
const QUESTION_PROMPTS: Array<{ section: number; text: string }> = [
  // Section 1: Clinical Philosophy
  {
    section: 1,
    text: 'We prioritize hitting measurable hearing targets (REM, speech mapping) on every patient.',
  },
  {
    section: 1,
    text: 'Patient satisfaction matters more than strict adherence to fitting targets.',
  },
  { section: 1, text: 'Our fittings are consistent regardless of which provider performs them.' },
  {
    section: 1,
    text: 'Clinical decisions are guided more by data than individual provider judgment.',
  },
  // Section 2: Value Model
  { section: 2, text: 'Our goal is to maximize revenue per patient, not just volume.' },
  { section: 2, text: 'We intentionally keep pricing accessible to capture more patients.' },
  { section: 2, text: 'We offer structured product tiers or bundled options.' },
  { section: 2, text: 'We customize pricing and products case-by-case.' },
  // Section 3: Demand Engine
  { section: 3, text: 'We actively invest in marketing to generate new patients.' },
  { section: 3, text: 'Most of our growth comes from physician referrals.' },
  { section: 3, text: "If our schedule isn't full, we increase marketing efforts." },
  { section: 3, text: 'We rely more on reputation than outbound growth efforts.' },
  // Section 4: Operating Model
  { section: 4, text: 'Our clinic runs on clearly defined systems and processes.' },
  { section: 4, text: 'Providers have flexibility to do things their own way.' },
  { section: 4, text: 'We track and manage performance using KPIs.' },
  {
    section: 4,
    text: 'Our operations evolve organically rather than following a set structure.',
  },
  // Section 5: Payer / Revenue Mix
  { section: 5, text: 'TPAs and insurance are a core part of our business.' },
  { section: 5, text: 'We prioritize private pay over third-party programs.' },
  {
    section: 5,
    text: 'We would walk away from volume if it meant better margin quality.',
  },
  // Section 6: Capacity Model
  { section: 6, text: 'We optimize provider time to see as many patients as possible.' },
  {
    section: 6,
    text: 'We intentionally spend more time per patient to enhance the experience.',
  },
  {
    section: 6,
    text: 'Support staff (techs, assistants) play a major role in delivering care.',
  },
  // Section 7: Instinct & Operating Style
  {
    section: 7,
    text: 'I build close relationships with my reps and value their input in decisions.',
  },
  { section: 7, text: 'I trust my judgment over standardized protocols.' },
  {
    section: 7,
    text: 'I would rather deliver a great experience than maximize patient volume.',
  },
  {
    section: 7,
    text: 'I prefer having many options available, even if it makes decisions more complex.',
  },
  { section: 7, text: 'When growth slows, my instinct is to increase marketing.' },
  { section: 7, text: 'I see myself primarily as a clinician, not a business operator.' },
  {
    section: 7,
    text: 'I am comfortable delegating meaningful parts of care to support staff.',
  },
  {
    section: 7,
    text: 'I am comfortable charging significantly more if I believe in the value.',
  },
  {
    section: 7,
    text: 'I prefer refining what already works rather than adopting entirely new systems.',
  },
  {
    section: 7,
    text: 'I rely on external partners (OEMs, reps, peers) to validate key decisions.',
  },
]

const SECTIONS = [
  {
    id: 's1',
    title: 'Clinical Philosophy',
    description: 'How you think about clinical care delivery.',
    order: 0,
  },
  {
    id: 's2',
    title: 'Value Model',
    description: 'How you capture revenue per patient.',
    order: 1,
  },
  {
    id: 's3',
    title: 'Demand Engine',
    description: 'How you bring new patients in.',
    order: 2,
  },
  {
    id: 's4',
    title: 'Operating Model',
    description: 'How structured your operations are.',
    order: 3,
  },
  {
    id: 's5',
    title: 'Payer / Revenue Mix',
    description: 'Where your revenue comes from.',
    order: 4,
  },
  {
    id: 's6',
    title: 'Capacity Model',
    description: 'How you allocate provider time.',
    order: 5,
  },
  {
    id: 's7',
    title: 'Instinct & Operating Style',
    description: "The 'OMG you get me' layer — how you actually operate.",
    order: 6,
  },
] as const

/**
 * Clinic persona assessment (FEAT-39). Likert items use single_select with 1–5 + dk.
 * Proprietary scoring (reverse flags, axes, persona matrix) lives in the server module scorer.
 */
export const CLINIC_PERSONA_QUESTIONNAIRE: QuestionnaireSchema = {
  schemaVersion: 1,
  metadata: {
    description:
      '32-question diagnostic that profiles clinic business and clinical approach across six axes and identifies the best-matching clinic persona.',
    domain: 'business',
    category: 'persona',
    intendedPersonas: ['Provider', 'PracticeOwner'],
    intendedApps: ['BusinessSuite'],
  },
  sections: [...SECTIONS],
  questions: QUESTION_PROMPTS.map((q, i) => ({
    id: `q${i + 1}`,
    type: 'single_select' as const,
    prompt: q.text,
    required: true,
    sectionId: `s${q.section}`,
    order: i,
    options: [...LIKERT_OPTIONS],
  })),
  scoring: [
    {
      kind: 'module',
      name: 'clinic_persona',
      description: 'Distance-weighted persona match from six axis averages.',
      moduleName: 'clinic_persona',
      moduleVersion: '1',
    },
  ],
}
