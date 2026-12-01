import type { ApiClient } from '@quiver/api-client'
import {
  P02_UNAIDED_RESULTS_SCREEN_ID,
  SCREEN_REGISTRY,
  TEST_SCREENS,
  type PresentableScreen,
  type ScreenDataSource,
} from '@quiver/care-presenter'
import { CARE_PRESENTER_TEST_SCREEN_KEYS } from '@quiver/types'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { usePresenter } from '../PresenterProvider'
import { resolvePresenterReturnPath } from '../presenterRuntime'
import { StaffPresenterProvider } from '../StaffPresenterProvider'
import {
  STAFF_SCREEN_DATA_SOURCE_ENTRIES,
  buildStaffScreenRegistry,
  type StaffScreenDataSourceDeps,
} from '../staffScreenRegistry'

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () =>
    ({
      carePresenter: {
        active: vi.fn().mockResolvedValue({ session: null }),
        start: vi.fn(),
        resume: vi.fn(),
        heartbeat: vi.fn(),
        recordScreen: vi.fn(),
        recordHidden: vi.fn(),
        changeVisit: vi.fn(),
        suspend: vi.fn(),
        end: vi.fn(),
        listForPatient: vi.fn(),
      },
    }) as unknown as ApiClient,
}))

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => ({
    data: { careVisitWorkspaceEnabled: false },
    isLoading: false,
  }),
}))

const fakeDeps: StaffScreenDataSourceDeps = {
  client: {} as ApiClient,
  getXOrgContext: () => 'practice-slug',
}

function fakeCareScreen(key = 'care-audiogram', dataSource?: ScreenDataSource): PresentableScreen {
  const { dataSource: _unused, ...base } = TEST_SCREENS[0]!
  return {
    ...base,
    key,
    name: 'Audiogram',
    isTestScreen: false,
    enabled: true,
    ...(dataSource != null ? { dataSource } : {}),
  }
}

describe('staffScreenRegistry & StaffPresenterProvider (QVR-268-AC5a, BH268P-4)', () => {
  it('keeps CARE_PRESENTER_TEST_SCREEN_KEYS in exact lockstep with TEST_SCREENS (BH268P-4 CI guard)', () => {
    const registryTestKeys = TEST_SCREENS.map((s) => s.key).sort()
    const allowlistKeys = [...CARE_PRESENTER_TEST_SCREEN_KEYS].sort()
    expect(allowlistKeys).toEqual(registryTestKeys)
  })

  it('builds the real SCREEN_REGISTRY with STAFF_SCREEN_DATA_SOURCE_ENTRIES cleanly', () => {
    const off = buildStaffScreenRegistry(
      SCREEN_REGISTRY,
      fakeDeps,
      STAFF_SCREEN_DATA_SOURCE_ENTRIES,
      { careScreensEnabled: false },
    )
    const on = buildStaffScreenRegistry(
      SCREEN_REGISTRY,
      fakeDeps,
      STAFF_SCREEN_DATA_SOURCE_ENTRIES,
      { careScreensEnabled: true },
    )
    expect(off.every((s) => s.isTestScreen)).toBe(true)
    expect(off.some((s) => s.key === P02_UNAIDED_RESULTS_SCREEN_ID)).toBe(false)
    expect(on.length).toBeGreaterThanOrEqual(off.length)
    const p02 = on.find((s) => s.key === P02_UNAIDED_RESULTS_SCREEN_ID)
    expect(p02?.key).toBe('p02-unaided-results')
    expect(p02?.dataSource).toBeDefined()
  })

  it('hides non-test Care screens when careScreensEnabled is false and attaches dataSource when true', () => {
    const care = fakeCareScreen('care-audiogram')
    const base = [...TEST_SCREENS, care]
    const subscribe = vi.fn(() => () => {})
    const createDataSource = vi.fn(() => ({ subscribe }))

    const gatedOff = buildStaffScreenRegistry(
      base,
      fakeDeps,
      [{ screenKey: 'care-audiogram', createDataSource }],
      { careScreensEnabled: false },
    )
    expect(gatedOff.some((s) => s.key === 'care-audiogram')).toBe(false)
    expect(createDataSource).not.toHaveBeenCalled()

    const gatedOn = buildStaffScreenRegistry(
      base,
      fakeDeps,
      [{ screenKey: 'care-audiogram', createDataSource }],
      { careScreensEnabled: true },
    )
    const attached = gatedOn.find((s) => s.key === 'care-audiogram')
    expect(attached?.dataSource).toBeDefined()
    expect(createDataSource).toHaveBeenCalledWith(fakeDeps)
  })

  it('throws on duplicate base keys, duplicate entry keys, unknown entry keys, and dataSource override', () => {
    const dupBase = [fakeCareScreen('care-a'), fakeCareScreen('care-a')]
    expect(() => buildStaffScreenRegistry(dupBase, fakeDeps, [], { careScreensEnabled: true })).toThrow(
      /Duplicate base presenter screen key/,
    )

    const base = [fakeCareScreen('care-a')]
    expect(() =>
      buildStaffScreenRegistry(
        base,
        fakeDeps,
        [
          { screenKey: 'care-a', createDataSource: () => ({ subscribe: () => () => {} }) },
          { screenKey: 'care-a', createDataSource: () => ({ subscribe: () => () => {} }) },
        ],
        { careScreensEnabled: true },
      ),
    ).toThrow(/Duplicate staff screen data-source entry key/)

    expect(() =>
      buildStaffScreenRegistry(
        base,
        fakeDeps,
        [{ screenKey: 'care-missing', createDataSource: () => ({ subscribe: () => () => {} }) }],
        { careScreensEnabled: true },
      ),
    ).toThrow(/unknown screen/)

    const alreadyOwned = [fakeCareScreen('care-owned', { subscribe: () => () => {} })]
    expect(() =>
      buildStaffScreenRegistry(
        alreadyOwned,
        fakeDeps,
        [{ screenKey: 'care-owned', createDataSource: () => ({ subscribe: () => () => {} }) }],
        { careScreensEnabled: true },
      ),
    ).toThrow(/cannot override existing dataSource/)
  })

  it('wires StaffPresenterProvider screens and return path resolver based on careScreensEnabled', () => {
    function ScreenCountProbe() {
      const p = usePresenter()
      return <span data-testid="screen-keys">{p.screens.map((s) => s.key).join(',')}</span>
    }

    const care = fakeCareScreen('care-audiogram')
    const { unmount } = render(
      <MemoryRouter>
        <StaffPresenterProvider
          baseRegistry={[...TEST_SCREENS, care]}
          dataSourceEntries={[]}
          includeTestScreens
          careScreensEnabled={true}
        >
          <ScreenCountProbe />
        </StaffPresenterProvider>
      </MemoryRouter>,
    )

    expect(screen.getByTestId('screen-keys').textContent).toContain('care-audiogram')
    expect(
      resolvePresenterReturnPath({ patientSlug: 'pat1', visitSlug: 'vis1' }, '/fallback'),
    ).toBe('/clinical-review/pat1/visits/vis1')
    unmount()
  })
})
