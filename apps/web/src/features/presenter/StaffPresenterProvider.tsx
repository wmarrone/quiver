import { P02_UNAIDED_RESULTS_SCREEN_ID, SCREEN_REGISTRY } from '@quiver/care-presenter'
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { unaidedResultsStore } from '@/features/careWorkspace/unaidedResultsStore'
import { useSessionQuery } from '@/hooks/useSession'
import { useApiClient } from '@/providers/ApiClientProvider'
import { PresenterProvider, usePresenter, type PresenterProviderProps } from './PresenterProvider'
import { getActivePresenterXOrgContext, setPresenterReturnPathResolver } from './presenterRuntime'
import { presenterViewPath, visitWorkspacePath } from './presenterSettings'
import {
  STAFF_SCREEN_DATA_SOURCE_ENTRIES,
  buildStaffScreenRegistry,
  type StaffScreenDataSourceEntry,
} from './staffScreenRegistry'

export interface StaffPresenterProviderProps extends Omit<PresenterProviderProps, 'registry'> {
  children: ReactNode
  baseRegistry?: PresenterProviderProps['registry']
  dataSourceEntries?: readonly StaffScreenDataSourceEntry[]
  /** Test seam to override session `careVisitWorkspaceEnabled`. */
  careScreensEnabled?: boolean
}

function StaffScreenShowObserver() {
  const client = useApiClient()
  const { session, state } = usePresenter()
  const lastShownKeyRef = useRef<string | null>(null)

  useEffect(() => {
    const liveKey = state.liveScreenKey
    if (session == null || liveKey !== P02_UNAIDED_RESULTS_SCREEN_ID) {
      lastShownKeyRef.current = null
      return
    }
    const token = `${session.nonce}::${session.visitSlug}::${liveKey}`
    if (lastShownKeyRef.current === token) return
    lastShownKeyRef.current = token
    void unaidedResultsStore.refreshForSession({
      patientSlug: session.patientSlug,
      visitSlug: session.visitSlug,
      xOrgContext: session.xOrgContext,
      client,
    })
  }, [client, session, state.liveScreenKey])

  return null
}

/**
 * Staff-side presenter wrapper (QVR-268). Supplies staff-only screen data sources and enforces the
 * Care-screen rollout gate while keeping `PresenterProvider` screen-agnostic.
 */
export function StaffPresenterProvider({
  children,
  baseRegistry = SCREEN_REGISTRY,
  dataSourceEntries,
  careScreensEnabled,
  ...rest
}: StaffPresenterProviderProps) {
  const client = useApiClient()
  const sessionQuery = useSessionQuery()
  const effectiveCareScreensEnabled =
    careScreensEnabled ?? sessionQuery.data?.careVisitWorkspaceEnabled === true

  useEffect(() => {
    return setPresenterReturnPathResolver((s) =>
      effectiveCareScreensEnabled
        ? visitWorkspacePath(s.patientSlug, s.visitSlug)
        : presenterViewPath(s.patientSlug),
    )
  }, [effectiveCareScreensEnabled])

  const staffRegistry = useMemo(() => {
    const resolvedEntries =
      dataSourceEntries ??
      (baseRegistry === SCREEN_REGISTRY ? STAFF_SCREEN_DATA_SOURCE_ENTRIES : [])
    return buildStaffScreenRegistry(
      baseRegistry,
      { client, getXOrgContext: getActivePresenterXOrgContext },
      resolvedEntries,
      { careScreensEnabled: effectiveCareScreensEnabled },
    )
  }, [baseRegistry, client, dataSourceEntries, effectiveCareScreensEnabled])

  return (
    <PresenterProvider {...rest} registry={staffRegistry}>
      <StaffScreenShowObserver />
      {children}
    </PresenterProvider>
  )
}
