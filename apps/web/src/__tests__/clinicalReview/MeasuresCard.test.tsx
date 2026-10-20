import { MeasuresCard } from '@/components/clinicalReview/PatientDetail/MeasuresCard'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError } from '@quiver/api-client'
import type { CdrPatientLiveDetailResponse } from '@quiver/types'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    message: vi.fn(),
  },
}))

const mutateAsync = vi.fn()

vi.mock('@/hooks/useCdrPatients', () => ({
  useCdrPatient: () => ({ data: undefined, refetch: vi.fn() }),
  useSyncPatientClinicalMeasuresMutation: () => ({
    mutateAsync,
    isPending: false,
  }),
  useClinicalMeasuresSyncRun: () => ({ data: undefined }),
}))

const detail: CdrPatientLiveDetailResponse = {
  kind: 'patient',
  noahPatientNotice: null,
  patient: {
    slug: 'pat1',
    givenName: 'Jane',
    familyName: 'Doe',
    displayFullName: 'Jane Doe',
    dateOfBirth: null,
    ehrId: '501',
    ehrUpdatedAt: null,
    deactivatedAt: null,
    middleName: null,
    preferredName: null,
    sex: null,
    gender: null,
    email: null,
    phone: null,
    addressLine1: null,
    addressLine2: null,
    city: null,
    state: null,
    postalCode: null,
    country: null,
    preferredClinicEhrId: null,
    preferredProviderEhrId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  policies: [],
  preferredClinic: null,
  preferredProvider: null,
  measures: [],
  latestCapture: null,
  rawPayloadAccess: 'granted',
}

describe('MeasuresCard clinical measures sync', () => {
  beforeEach(() => {
    mutateAsync.mockReset()
    vi.mocked(toast.success).mockClear()
    vi.mocked(toast.error).mockClear()
  })

  it('toasts the 422 title when the patient CSV gate is closed', async () => {
    mutateAsync.mockRejectedValue(
      new ApiError({
        type: '/problems/validation-failed',
        title: 'Patient CSV has not been imported',
        status: 422,
      }),
    )
    const user = userEvent.setup()
    render(<MeasuresCard data={detail} showSyncClinicalMeasures />)

    await user.click(screen.getByRole('button', { name: /sync from ehr/i }))
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Patient CSV has not been imported')
    })
    expect(toast.success).not.toHaveBeenCalled()
  })
})
