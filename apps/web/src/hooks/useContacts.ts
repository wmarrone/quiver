import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { ContactListQuery } from '@quiver/api-client'
import { useQuery } from '@tanstack/react-query'

export function useContactsList(query: ContactListQuery = {}) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['contacts', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.contacts.list(query, xOrgContext),
  })
}
