import { SCREEN_REGISTRY } from '@quiver/care-presenter'
import { useEffect, useMemo, type ReactNode } from 'react'
import { useSessionQuery } from '@/hooks/useSession'
import { useApiClient } from '@/providers/ApiClientProvider'
import { PresenterProvider, type PresenterProviderProps } from './PresenterProvider'
import {
  getActivePresenterXOrgContext,
  setPresenterReturnPathResolver,
} from './presenterRuntime'
import { presenterViewPath, visitWorkspacePath } from './presenterSettings'
import {
  STAFF_SCREEN_DATA_SOURCE_ENTRIES,
  buildStaffScreenRegistry,
  type StaffScreenDataSourceEntry,
} from './staffScreenRegistry'

export interface StaffPresenterProviderProps
  extends Omit<PresenterProviderProps, 'registry'> {
  children: ReactNode
  baseRegistry?: PresenterProviderProps['registry']
  dataSourceEntries?: readonly StaffScreenDataSourceEntry[]
  /** Test seam to override session `careVisitWorkspaceEnabled`. */
  careScreensEnabled?: boolean
}

/**
 * Staff-side presenter wrapper (QVR-268). Supplies staff-only screen data sources and enforces the
 * Care-screen rollout gate while keeping `PresenterProvider` screen-agnostic.
 */
export function StaffPresenterProvider({
  children,
  baseRegistry = SCREEN_REGISTRY,
  dataSourceEntries = STAFF_SCREEN_DATA_SOURCE_ENTRIES,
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

  const staffRegistry = useMemo(
    () =>
      buildStaffScreenRegistry(
        baseRegistry,
        { client, getXOrgContext: getActivePresenterXOrgContext },
        dataSourceEntries,
        { careScreensEnabled: effectiveCareScreensEnabled },
      ),
    [baseRegistry, client, dataSourceEntries, effectiveCareScreensEnabled],
  )

  return (
    <PresenterProvider {...rest} registry={staffRegistry}>
      {children}
    </PresenterProvider>
  )
}
