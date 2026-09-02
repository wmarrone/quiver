import { RequireAnyFeatureLayout } from '@/routes/RequireAnyFeatureLayout'
import { RequireFeatureLayout } from '@/routes/RequireFeatureLayout'
import type { FeatureAccessResponse } from '@quiver/types'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const mockAccess = vi.fn()

vi.mock('@/hooks/useFeatureAccess', () => ({
  useFeatureAccessQuery: () => mockAccess(),
}))

function access(granted: boolean, visible = true): FeatureAccessResponse {
  return {
    features: granted ? ['bullseye.viewer'] : [],
    decisions: {
      'bullseye.viewer': {
        granted,
        visible,
        reason: granted ? undefined : 'not-granted',
      },
    } as FeatureAccessResponse['decisions'],
  }
}

function renderFeature(query: {
  data?: FeatureAccessResponse | null
  isLoading?: boolean
  isError?: boolean
}) {
  mockAccess.mockReturnValue({
    data: query.data ?? null,
    isLoading: query.isLoading ?? false,
    isError: query.isError ?? false,
  })
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route element={<RequireFeatureLayout feature="bullseye.viewer" />}>
          <Route path="/" element={<div>outlet-ok</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

function renderAny(query: {
  data?: FeatureAccessResponse | null
  isLoading?: boolean
  isError?: boolean
}) {
  mockAccess.mockReturnValue({
    data: query.data ?? null,
    isLoading: query.isLoading ?? false,
    isError: query.isError ?? false,
  })
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route
          element={<RequireAnyFeatureLayout features={['bullseye.viewer', 'bullseye.simulator']} />}
        >
          <Route path="/" element={<div>outlet-ok</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

describe('RequireFeatureLayout', () => {
  beforeEach(() => {
    mockAccess.mockReset()
  })

  it('renders the outlet when granted is true', () => {
    renderFeature({ data: access(true) })
    expect(screen.getByText('outlet-ok')).toBeInTheDocument()
  })

  it('renders the outlet when granted is true even if visible is false', () => {
    renderFeature({ data: access(true, false) })
    expect(screen.getByText('outlet-ok')).toBeInTheDocument()
  })

  it('denies when granted is false', () => {
    renderFeature({ data: access(false) })
    expect(screen.getByText('Access denied')).toBeInTheDocument()
    expect(screen.queryByText('outlet-ok')).not.toBeInTheDocument()
  })

  it('denies when the query errors', () => {
    renderFeature({ data: access(true), isError: true })
    expect(screen.getByText('Access denied')).toBeInTheDocument()
  })

  it('renders Not found when notFoundWhenDenied and the flag is off', () => {
    mockAccess.mockReturnValue({
      data: access(false),
      isLoading: false,
      isError: false,
    })
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<RequireFeatureLayout feature="bullseye.viewer" notFoundWhenDenied />}>
            <Route path="/" element={<div>outlet-ok</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByText('Not found')).toBeInTheDocument()
    expect(screen.queryByText('Access denied')).not.toBeInTheDocument()
    expect(screen.queryByText('outlet-ok')).not.toBeInTheDocument()
  })
})

describe('RequireAnyFeatureLayout', () => {
  beforeEach(() => {
    mockAccess.mockReset()
  })

  it('renders the outlet when any listed feature is granted', () => {
    renderAny({ data: access(true) })
    expect(screen.getByText('outlet-ok')).toBeInTheDocument()
  })

  it('renders the outlet when granted is true even if visible is false', () => {
    renderAny({ data: access(true, false) })
    expect(screen.getByText('outlet-ok')).toBeInTheDocument()
  })

  it('denies when none of the listed features are granted', () => {
    renderAny({ data: access(false) })
    expect(screen.getByText('Access denied')).toBeInTheDocument()
    expect(screen.queryByText('outlet-ok')).not.toBeInTheDocument()
  })

  it('denies when the query errors', () => {
    renderAny({ data: access(true), isError: true })
    expect(screen.getByText('Access denied')).toBeInTheDocument()
  })
})
