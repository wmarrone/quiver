import { useSessionQuery } from '@/hooks/useSession'

/** Active home org slug from the session — use as a React Query key dimension. */
export function useActiveOrgSlug(): string | null {
  const { data } = useSessionQuery()
  return data?.principal?.orgSlug ?? null
}
