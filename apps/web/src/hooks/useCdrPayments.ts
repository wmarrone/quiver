import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import { keepPreviousPageIfFiltersMatch } from '@/hooks/useCdrListPaging'
import {
  useClinicalPhiQueryEnabled,
  useClinicalPracticeKey,
} from '@/hooks/useClinicalPhiQueryEnabled'
import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { CdrPaymentsListQuery } from '@quiver/api-client'
import { useQuery } from '@tanstack/react-query'

const PAYMENT_FILTER_KEYS = [
  'q',
  'limit',
  'sort',
  'order',
  'patientSlug',
  'invoiceSlug',
  'lineItemSlug',
  'locationSlug',
  'staffSlug',
  'transactionType',
  'includeDeactivated',
] as const

export function useCdrPayments(query: CdrPaymentsListQuery) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useQuery({
    queryKey: [
      'cdrPayments',
      { ...query, xOrgContext: xOrgContext ?? null, orgSlug, practice: practiceKey },
    ],
    queryFn: () => client.cdr.listPayments(query, xOrgContext),
    enabled: phiEnabled,
    placeholderData: keepPreviousPageIfFiltersMatch(query, PAYMENT_FILTER_KEYS),
  })
}

export function useCdrPayment(slug: string | undefined) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useQuery({
    queryKey: ['cdrPayment', slug, xOrgContext ?? null, orgSlug, practiceKey],
    queryFn: () => client.cdr.getPayment(slug!, xOrgContext),
    enabled: phiEnabled && slug != null && slug.length > 0,
  })
}
