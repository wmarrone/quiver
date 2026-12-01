import AdminQuestionnaireDetailRoute from '@/routes/admin/questionnaires/[slug]/[version]'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

let mockDetail: {
  id: number
  slug: string
  version: number
  title: string
  status: 'draft' | 'published' | 'retired'
  isPhi: boolean
  isAssignable: boolean
  schema: {
    schemaVersion: 1
    sections: Array<{ id: string; title: string; order: number }>
    questions: Array<{
      id: string
      sectionId: string
      order: number
      type: 'free_text'
      prompt: string
      required: boolean
    }>
  }
}

vi.mock('@/hooks/useQuestionnaires', () => ({
  useQuestionnaireDetail: () => ({ data: mockDetail, isLoading: false }),
  usePublishQuestionnaire: () => ({ isPending: false, mutate: vi.fn() }),
  useDeprecateQuestionnaire: () => ({ isPending: false, mutate: vi.fn() }),
  useSubmitTestQuestionnaire: () => ({ isPending: false, mutate: vi.fn() }),
  useCreateTestAssignment: () => ({ isPending: false, mutate: vi.fn() }),
}))

function renderDetail(slug: string) {
  return render(
    <MemoryRouter initialEntries={[`/admin/questionnaires/${slug}/1`]}>
      <Routes>
        <Route
          path="/admin/questionnaires/:slug/:version"
          element={<AdminQuestionnaireDetailRoute />}
        />
      </Routes>
    </MemoryRouter>,
  )
}

describe('AdminQuestionnaireDetailRoute non-assignable template handling (QVR-45 / BH45R-1)', () => {
  beforeEach(() => {
    mockDetail = {
      id: 1,
      slug: 'arrow-patient-intake',
      version: 1,
      title: 'Arrow Patient Intake',
      status: 'published',
      isPhi: true,
      isAssignable: false,
      schema: {
        schemaVersion: 1,
        sections: [{ id: 'sec_1', title: 'Section I', order: 1 }],
        questions: [
          {
            id: 'full_name',
            sectionId: 'sec_1',
            order: 1,
            type: 'free_text',
            prompt: 'Full name',
            required: false,
          },
        ],
      },
    }
  })

  it('shows Render-only badge and hides guest test link & test runner when isAssignable is false', () => {
    renderDetail('arrow-patient-intake')
    expect(screen.getByText('Render-only (not assignable)')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create guest test link' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Test runner' })).not.toBeInTheDocument()
  })

  it('keeps guest test link and test runner available for assignable definitions', () => {
    mockDetail = {
      ...mockDetail,
      slug: 'stub-consulting',
      title: 'Consulting Intake',
      isAssignable: true,
    }
    renderDetail('stub-consulting')
    expect(screen.queryByText('Render-only (not assignable)')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create guest test link' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Test runner' })).toBeInTheDocument()
  })
})
