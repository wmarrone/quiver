import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { questionnaireSchema, type QuestionnaireAnswers } from '@quiver/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const schema = questionnaireSchema.parse({
  schemaVersion: 1,
  sections: [{ id: 'main', title: 'Main', order: 0 }],
  questions: [
    {
      id: 'ear_surgery',
      type: 'composite',
      prompt: 'Surgery history',
      required: true,
      sectionId: 'main',
      order: 0,
      subFields: [
        {
          id: 'had',
          type: 'boolean',
          prompt: 'Had surgery',
          required: true,
          trueLabel: 'Yes',
          falseLabel: 'No',
        },
        {
          id: 'details',
          type: 'free_text',
          prompt: 'Surgery details',
          required: false,
          multiline: false,
          showIf: { operator: 'equals', path: 'ear_surgery.had', value: true },
        },
      ],
    },
  ],
})

const response: {
  definitionTitle: string
  definitionVersion: number
  status: string
  isTest: boolean
  submittedAt: string
  updatedAt: string
  answers: QuestionnaireAnswers
  scores: never[]
  scoringProvenance: never[]
  signature?: {
    attestations: {
      slug: string
      questionId: string
      typedName: string
      nameEdited: boolean
      isProxy: boolean
      relationship: string | null
      authority: string | null
      authorityDescription: string | null
      attestedAt: string
      deviceClass: string
      verificationMethod: string
      unverified: boolean
      signedDocumentKeys: string[]
      excludedDocumentKeys: string[]
    }[]
  }
} = {
  definitionTitle: 'Intake',
  definitionVersion: 1,
  status: 'submitted',
  isTest: true,
  submittedAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  answers: {
    'ear_surgery.had': false,
    'ear_surgery.details': '=1+1<script>',
  } as QuestionnaireAnswers,
  scores: [],
  scoringProvenance: [],
}

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    consentDocuments: { copy: vi.fn(), withdraw: vi.fn() },
  }),
}))

vi.mock('@/hooks/useFeatureAccess', () => ({
  useFeatureAccessQuery: () => ({ data: { features: [] as string[] } }),
}))

vi.mock('@/hooks/useQuestionnaires', () => ({
  useQuestionnaireResponse: () => ({ data: response, isLoading: false, error: null }),
  useQuestionnaireDetail: () => ({ data: { title: 'Intake', schema } }),
}))

vi.mock('react-router-dom', async () => {
  /* eslint-disable @typescript-eslint/consistent-type-imports -- vitest importActual typing */
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  /* eslint-enable @typescript-eslint/consistent-type-imports */
  return {
    ...actual,
    useParams: () => ({ slug: 'intake', responseId: '4' }),
  }
})

import AdminQuestionnaireResponseDetailRoute from '../[slug]/responses/[responseId]'

describe('AdminQuestionnaireResponseDetailRoute', () => {
  beforeEach(() => {
    response.answers = { 'ear_surgery.had': false }
    response.signature = undefined
  })

  function renderRoute() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AdminQuestionnaireResponseDetailRoute />
        </MemoryRouter>
      </QueryClientProvider>,
    )
  }

  it('responseDetailListsSubFieldPrompts', () => {
    const { unmount } = renderRoute()
    expect(screen.getByText('Had surgery')).toBeInTheDocument()
    expect(screen.getByText('No')).toBeInTheDocument()
    expect(screen.queryByText('Surgery details')).not.toBeInTheDocument()
    unmount()
    response.answers = { 'ear_surgery.had': true, 'ear_surgery.details': '=1+1<script>' }
    renderRoute()
    expect(screen.getByText('=1+1<script>')).toBeInTheDocument()
    expect(document.querySelector('script')).toBeNull()
    expect(screen.getByText('=1+1<script>').textContent).toBe('=1+1<script>')
  })

  it('renders read-only signature details including Obtain at visit and Unverified badge', () => {
    response.signature = {
      attestations: [
        {
          slug: 'att-1',
          questionId: 'sig',
          typedName: 'Pat Caregiver',
          nameEdited: true,
          isProxy: true,
          relationship: 'caregiver',
          authority: null,
          authorityDescription: null,
          attestedAt: '2026-03-12T18:00:00.000Z',
          deviceClass: 'remote/chrome',
          verificationMethod: 'none',
          unverified: true,
          signedDocumentKeys: ['treatment_consent'],
          excludedDocumentKeys: ['roi_hipaa'],
        },
      ],
    }
    renderRoute()
    expect(screen.getByText('Signed by a proxy: Pat Caregiver')).toBeInTheDocument()
    expect(screen.getByText('Name edited')).toBeInTheDocument()
    expect(screen.getByText('Unverified')).toBeInTheDocument()
    expect(screen.getByText('Obtain at visit')).toBeInTheDocument()
    expect(screen.getByText('roi_hipaa')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Verified' })).toBeNull()
  })
})
