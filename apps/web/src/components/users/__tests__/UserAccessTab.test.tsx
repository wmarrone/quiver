import { UserAccessTab } from '@/components/users/UserAccessTab'
import { useUserAccess, useUserAccessHistory } from '@/hooks/useAccessVisibility'
import type { UserAccessHistoryResponse, UserAccessResponse } from '@quiver/types'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/hooks/useAccessVisibility', () => ({
  useUserAccess: vi.fn(),
  useUserAccessHistory: vi.fn(),
}))

const mockUseUserAccess = vi.mocked(useUserAccess)
const mockUseUserAccessHistory = vi.mocked(useUserAccessHistory)

function makeAccessSummary(): UserAccessResponse {
  return {
    userSlug: 'usr-abc',
    displayName: 'Alex Rivera',
    email: 'alex@network.example',
    hats: [
      {
        org: {
          slug: 'net-abc',
          name: 'Apex Network',
          type: 1,
          isPracticeGroup: false,
        },
        isHomeOrg: true,
        isAdmin: false,
        isProvider: false,
        roleKeys: ['org_user'],
        roleLabel: 'User',
        nonclinicalScope: {
          scope: 'unrestricted',
          operatingUnits: [],
        },
        features: [
          {
            featureKey: 'operational.facilities.manage',
            label: 'Manage facilities',
            granted: true,
            plainReason: 'granted by assignment',
            assignment: {
              slug: 'asgn-1',
              allPractices: false,
              scopeLabel: '1 practice',
              practices: [{ slug: 'prac-1', name: 'North Clinic' }],
              grantedAt: '2026-11-27T18:00:00.000Z',
              grantedVia: 'web',
              reasonCode: 'onboarding',
              grantedBy: { slug: 'usr-admin', name: 'Pat Admin' },
            },
          },
          {
            featureKey: 'operational.equipment.manage',
            label: 'Manage equipment',
            granted: false,
            reason: 'not-assigned',
            plainReason: 'not assigned',
          },
        ],
      },
    ],
  }
}

function makeHistoryPage(): UserAccessHistoryResponse {
  return {
    userSlug: 'usr-abc',
    items: [
      {
        id: '101',
        action: 'FEATURE_ASSIGNMENT_GRANTED',
        createdAt: '2026-11-27T18:00:00.000Z',
        actorUserSlug: 'usr-admin',
        actorName: 'Pat Admin',
        orgSlug: 'net-abc',
        orgName: 'Apex Network',
        channel: 'web',
        details: {
          featureKey: 'operational.facilities.manage',
          practices: ['prac-1'],
        },
      },
    ],
    nextCursor: null,
  }
}

describe('UserAccessTab', () => {
  it('renders effective features with plain-language reasons, practice badges, and access history', () => {
    mockUseUserAccess.mockReturnValue({
      data: makeAccessSummary(),
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useUserAccess>)

    mockUseUserAccessHistory.mockReturnValue({
      data: { pages: [makeHistoryPage()], pageParams: [undefined] },
      isLoading: false,
      isError: false,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: vi.fn(),
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useUserAccessHistory>)

    render(<UserAccessTab userSlug="usr-abc" />)

    expect(screen.getByText('Effective access')).toBeInTheDocument()
    expect(screen.getAllByText('Apex Network').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('Manage facilities')).toBeInTheDocument()
    expect(screen.getByText('granted by assignment')).toBeInTheDocument()
    expect(screen.getByText('North Clinic')).toBeInTheDocument()
    expect(screen.getByText('Manage equipment')).toBeInTheDocument()
    expect(screen.getByText('not assigned')).toBeInTheDocument()
    expect(screen.getByText('Access history')).toBeInTheDocument()
    expect(screen.getByText('Pat Admin')).toBeInTheDocument()
    expect(screen.getByText('web')).toBeInTheDocument()
  })

  it('renders error fallback when effective access fails to load', () => {
    mockUseUserAccess.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useUserAccess>)

    mockUseUserAccessHistory.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: vi.fn(),
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useUserAccessHistory>)

    render(<UserAccessTab userSlug="usr-abc" />)

    expect(screen.getByText('Could not load effective access.')).toBeInTheDocument()
  })
})
