import { patientIntakeChartResponseSchema } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { usePatientIntake } from '@/hooks/usePatientIntake'
import { patientIntakeChartKey } from '@/lib/clinicalReview/patientIntakeQueryKeys'
import { resetAllQueries } from '@/lib/resetAppState'

const mockGetPatientIntake = vi.fn()
let mockOrgSlug = 'org-clinic-a'
let mockXOrgContext: string | undefined = 'org-clinic-a'
let mockPracticeKey = 'practice-a'
let mockPhiEnabled = true

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    cdr: {
      getPatientIntake: (...args: unknown[]) => mockGetPatientIntake(...args),
    },
  }),
}))

vi.mock('@/hooks/useOrgContext', () => ({
  useOrgContext: () => ({ xOrgContext: mockXOrgContext }),
}))

vi.mock('@/hooks/useActiveOrgSlug', () => ({
  useActiveOrgSlug: () => mockOrgSlug,
}))

vi.mock('@/hooks/useClinicalPhiQueryEnabled', () => ({
  useClinicalPhiQueryEnabled: () => mockPhiEnabled,
  useClinicalPracticeKey: () => mockPracticeKey,
}))

function createWrapper(qc: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  }
}

describe('usePatientIntake hook (QVR-221 BH221C-4, Bob B4)', () => {
  beforeEach(() => {
    mockGetPatientIntake.mockReset()
    mockOrgSlug = 'org-clinic-a'
    mockXOrgContext = 'org-clinic-a'
    mockPracticeKey = 'practice-a'
    mockPhiEnabled = true
  })

  it('fetches via client.cdr.getPatientIntake with org context and validates response shape', async () => {
    const response = patientIntakeChartResponseSchema.parse({
      status: 'connected',
      assignmentActive: true,
      snapshots: [],
    })
    mockGetPatientIntake.mockResolvedValueOnce(response)

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { result } = renderHook(() => usePatientIntake('pat_syn_1', true), {
      wrapper: createWrapper(qc),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toEqual(response)
    expect(mockGetPatientIntake).toHaveBeenCalledWith('pat_syn_1', 'org-clinic-a')
  })

  it('does not fetch when disabled, when PHI access is off, or when patientSlug is empty', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    renderHook(() => usePatientIntake('pat_syn_1', false), { wrapper: createWrapper(qc) })
    renderHook(() => usePatientIntake('', true), { wrapper: createWrapper(qc) })

    mockPhiEnabled = false
    renderHook(() => usePatientIntake('pat_syn_1', true), { wrapper: createWrapper(qc) })

    expect(mockGetPatientIntake).not.toHaveBeenCalled()
  })

  it('isolates cache entries by org/context/practice key and clears PHI on resetAllQueries', async () => {
    const respA = patientIntakeChartResponseSchema.parse({
      status: 'connected',
      assignmentActive: true,
      snapshots: [],
    })
    const respB = patientIntakeChartResponseSchema.parse({
      status: 'not_connected',
      assignmentActive: false,
      snapshots: [],
    })
    mockGetPatientIntake.mockResolvedValueOnce(respA).mockResolvedValueOnce(respB)

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { result, rerender } = renderHook(() => usePatientIntake('pat_syn_1', true), {
      wrapper: createWrapper(qc),
    })

    await waitFor(() => expect(result.current.data?.status).toBe('connected'))

    // Switching org context must NOT serve org-clinic-a's cached PHI
    mockOrgSlug = 'org-clinic-b'
    mockXOrgContext = 'org-clinic-b'
    mockPracticeKey = 'practice-b'
    rerender()

    await waitFor(() => expect(result.current.data?.status).toBe('not_connected'))
    expect(mockGetPatientIntake).toHaveBeenNthCalledWith(2, 'pat_syn_1', 'org-clinic-b')

    const keyA = patientIntakeChartKey({
      orgSlug: 'org-clinic-a',
      xOrgContext: 'org-clinic-a',
      practiceKey: 'practice-a',
      patientSlug: 'pat_syn_1',
    })
    expect(qc.getQueryData(keyA)).toEqual(respA)

    await resetAllQueries(qc)
    await waitFor(() => expect(qc.getQueryData(keyA)).toBeUndefined())
  })
})
