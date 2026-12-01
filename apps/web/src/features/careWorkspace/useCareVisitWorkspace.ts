import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { parseCareVisitWorkspaceConflict } from '@quiver/api-client'
import {
  deriveWorkspaceStepStatuses,
  type CareVisitWorkspaceResponse,
  type CareVisitWorkspaceSectionKey,
  type CareVisitWorkspaceVersionConflict,
  type PatchCareVisitWorkspaceRequest,
} from '@quiver/types'
import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import {
  useClinicalPhiQueryEnabled,
  useClinicalPracticeKey,
} from '@/hooks/useClinicalPhiQueryEnabled'
import { useOrgContext } from '@/hooks/useOrgContext'
import { useSessionQuery } from '@/hooks/useSession'
import { useApiClient } from '@/providers/ApiClientProvider'

export function careVisitWorkspaceQueryKey(args: {
  patientSlug: string
  visitSlug: string
  xOrgContext: string | undefined
  orgSlug: string | null
  practiceKey: string | null
}) {
  return [
    'careVisitWorkspace',
    args.patientSlug,
    args.visitSlug,
    args.xOrgContext ?? null,
    args.orgSlug,
    args.practiceKey,
  ] as const
}

/** Reads the DB-backed platform rollout gate from the session payload (QVR-268-AC1c). */
export function useCareVisitWorkspaceGate(): { enabled: boolean; isLoading: boolean } {
  const sessionQuery = useSessionQuery()
  return {
    enabled: sessionQuery.data?.careVisitWorkspaceEnabled === true,
    isLoading: sessionQuery.isLoading,
  }
}

export function useCareVisitWorkspace(
  patientSlug: string | undefined,
  visitSlug: string | undefined,
  options?: { enabled?: boolean },
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  const gate = useCareVisitWorkspaceGate()

  const enabled =
    (options?.enabled ?? true) &&
    gate.enabled &&
    phiEnabled &&
    patientSlug != null &&
    patientSlug.length > 0 &&
    visitSlug != null &&
    visitSlug.length > 0

  return useQuery({
    queryKey: careVisitWorkspaceQueryKey({
      patientSlug: patientSlug ?? '',
      visitSlug: visitSlug ?? '',
      xOrgContext,
      orgSlug,
      practiceKey,
    }),
    queryFn: () => client.careVisitWorkspace.get(patientSlug!, visitSlug!, xOrgContext),
    enabled,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

export function usePatchCareVisitWorkspaceSection(patientSlug: string, visitSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const practiceKey = useClinicalPracticeKey()
  const [conflict, setConflict] = useState<CareVisitWorkspaceVersionConflict | null>(null)

  const queryKey = careVisitWorkspaceQueryKey({
    patientSlug,
    visitSlug,
    xOrgContext,
    orgSlug,
    practiceKey,
  })

  const mutation = useMutation({
    mutationFn: (body: PatchCareVisitWorkspaceRequest) =>
      client.careVisitWorkspace.patchSection(patientSlug, visitSlug, body, xOrgContext),
    onSuccess: (patched) => {
      setConflict(null)
      qc.setQueryData<CareVisitWorkspaceResponse>(queryKey, (prev) => {
        if (prev == null) return prev
        const key = patched.sectionKey as CareVisitWorkspaceSectionKey
        const nextSections = {
          ...prev.sections,
          [key]: { data: patched.data, version: patched.version },
        }
        // Never mutate activePriorReferralHold or priorReferralHoldUnknown in the cache (Bob R2 #2).
        return {
          ...prev,
          workspaceSlug: patched.workspaceSlug,
          sections: nextSections,
          stepStatuses: deriveWorkspaceStepStatuses(nextSections),
        }
      })
    },
    onError: (err) => {
      const parsedConflict = parseCareVisitWorkspaceConflict(err)
      if (parsedConflict != null) {
        setConflict(parsedConflict)
        void qc.invalidateQueries({ queryKey })
      }
    },
  })

  return {
    ...mutation,
    conflict,
    clearConflict: () => setConflict(null),
  }
}
