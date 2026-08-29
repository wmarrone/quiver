import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import { keepPreviousPageIfFiltersMatch } from '@/hooks/useCdrListPaging'
import {
  useClinicalPhiQueryEnabled,
  useClinicalPracticeKey,
} from '@/hooks/useClinicalPhiQueryEnabled'
import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { CdrInvoicesListQuery, CdrLineItemsListQuery } from '@quiver/api-client'
import { useQuery } from '@tanstack/react-query'

const INVOICE_FILTER_KEYS = [
  'q',
  'limit',
  'sort',
  'order',
  'patientSlug',
  'locationSlug',
  'staffSlug',
  'includeDeactivated',
] as const

const LINE_ITEM_FILTER_KEYS = [
  'q',
  'limit',
  'sort',
  'order',
  'patientSlug',
  'invoiceSlug',
  'lineItemSlug',
  'locationSlug',
  'staffSlug',
  'includeDeactivated',
] as const

export function useCdrInvoices(query: CdrInvoicesListQuery) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useQuery({
    queryKey: [
      'cdrInvoices',
      { ...query, xOrgContext: xOrgContext ?? null, orgSlug, practice: practiceKey },
    ],
    queryFn: () => client.cdr.listInvoices(query, xOrgContext),
    enabled: phiEnabled,
    placeholderData: keepPreviousPageIfFiltersMatch(query, INVOICE_FILTER_KEYS),
  })
}

export function useCdrInvoice(slug: string | undefined) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useQuery({
    queryKey: ['cdrInvoice', slug, xOrgContext ?? null, orgSlug, practiceKey],
    queryFn: () => client.cdr.getInvoice(slug!, xOrgContext),
    enabled: phiEnabled && slug != null && slug.length > 0,
  })
}

export function useCdrLineItems(query: CdrLineItemsListQuery, enabled = true) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useQuery({
    queryKey: [
      'cdrLineItems',
      { ...query, xOrgContext: xOrgContext ?? null, orgSlug, practice: practiceKey },
    ],
    queryFn: () => client.cdr.listLineItems(query, xOrgContext),
    enabled: phiEnabled && enabled,
    placeholderData: keepPreviousPageIfFiltersMatch(query, LINE_ITEM_FILTER_KEYS),
  })
}
