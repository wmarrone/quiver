import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  CreateMarketingSupportListRequest,
  MarketingSupportListMembershipItem,
  MarketingSupportListPreviewRequest,
  PatchMarketingSupportListRequest,
} from '@quiver/types'
import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import { useOrgContext } from '@/hooks/useOrgContext'
import {
  marketingSupportListDetailQueryKey,
  marketingSupportListMembershipsQueryKey,
  marketingSupportListRunsQueryKey,
  marketingSupportListsQueryKey,
} from '@/lib/marketing/queryKeys'
import { useApiClient } from '@/providers/ApiClientProvider'

function useMarketingScope() {
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  return { orgSlug, xOrgContext: xOrgContext ?? null, header: xOrgContext }
}

export function useMarketingSupportLists() {
  const client = useApiClient()
  const { orgSlug, xOrgContext, header } = useMarketingScope()
  return useQuery({
    queryKey: marketingSupportListsQueryKey({ orgSlug, xOrgContext }),
    queryFn: () => client.marketingSupportLists.list(header),
  })
}

export function useMarketingSupportList(slug: string | undefined) {
  const client = useApiClient()
  const { orgSlug, xOrgContext, header } = useMarketingScope()
  return useQuery({
    queryKey: marketingSupportListDetailQueryKey({ slug: slug ?? '', orgSlug, xOrgContext }),
    queryFn: () => client.marketingSupportLists.get(slug!, header),
    enabled: slug != null && slug.length > 0,
  })
}

export function useMarketingSupportListMemberships(slug: string | undefined) {
  const client = useApiClient()
  const { orgSlug, xOrgContext, header } = useMarketingScope()
  return useQuery({
    queryKey: marketingSupportListMembershipsQueryKey({ slug: slug ?? '', orgSlug, xOrgContext }),
    queryFn: async () => {
      const items: MarketingSupportListMembershipItem[] = []
      let page = 1
      let total = 0
      do {
        const response = await client.marketingSupportLists.listMemberships(
          slug!,
          { page, limit: 100 },
          header,
        )
        items.push(...response.items)
        total = response.total
        page += 1
      } while (items.length < total && page <= 500)
      return { items, total, page: 1, pageSize: items.length }
    },
    enabled: slug != null && slug.length > 0,
  })
}

export function useMarketingSupportListRuns(slug: string | undefined) {
  const client = useApiClient()
  const { orgSlug, xOrgContext, header } = useMarketingScope()
  return useQuery({
    queryKey: marketingSupportListRunsQueryKey({ slug: slug ?? '', orgSlug, xOrgContext }),
    queryFn: () => client.marketingSupportLists.listRuns(slug!, header),
    enabled: slug != null && slug.length > 0,
  })
}

export function useCreateMarketingSupportList() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { orgSlug, xOrgContext, header } = useMarketingScope()
  return useMutation({
    mutationFn: (body: CreateMarketingSupportListRequest) =>
      client.marketingSupportLists.create(body, header),
    onSuccess: () => {
      void qc.invalidateQueries({
        queryKey: marketingSupportListsQueryKey({ orgSlug, xOrgContext }),
      })
    },
  })
}

export function useUpdateMarketingSupportList(slug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { orgSlug, xOrgContext, header } = useMarketingScope()
  return useMutation({
    mutationFn: (body: PatchMarketingSupportListRequest) =>
      client.marketingSupportLists.update(slug, body, header),
    onSuccess: () => {
      void qc.invalidateQueries({
        queryKey: marketingSupportListDetailQueryKey({ slug, orgSlug, xOrgContext }),
      })
      void qc.invalidateQueries({
        queryKey: marketingSupportListsQueryKey({ orgSlug, xOrgContext }),
      })
    },
  })
}

function invalidateMarketingList(
  qc: ReturnType<typeof useQueryClient>,
  args: { slug: string; orgSlug: string | null; xOrgContext: string | null },
) {
  const { slug, orgSlug, xOrgContext } = args
  void qc.invalidateQueries({
    queryKey: marketingSupportListsQueryKey({ orgSlug, xOrgContext }),
  })
  void qc.invalidateQueries({
    queryKey: marketingSupportListDetailQueryKey({ slug, orgSlug, xOrgContext }),
  })
  void qc.invalidateQueries({
    queryKey: marketingSupportListMembershipsQueryKey({ slug, orgSlug, xOrgContext }),
  })
  void qc.invalidateQueries({
    queryKey: marketingSupportListRunsQueryKey({ slug, orgSlug, xOrgContext }),
  })
  void qc.invalidateQueries({
    queryKey: ['marketing', 'deliveries', slug, orgSlug, xOrgContext],
  })
  void qc.invalidateQueries({
    queryKey: ['marketing', 'downloads', slug, orgSlug, xOrgContext],
  })
}

export function usePreviewMarketingSupportList(slug: string | undefined) {
  const client = useApiClient()
  const { header } = useMarketingScope()
  return useMutation({
    mutationFn: (body: MarketingSupportListPreviewRequest & { signal?: AbortSignal }) => {
      const { signal, ...request } = body
      return slug != null
        ? client.marketingSupportLists.previewSaved(slug, request, header, signal)
        : client.marketingSupportLists.preview(request, header, signal)
    },
  })
}

export function useRunMarketingSupportList(slug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { orgSlug, xOrgContext, header } = useMarketingScope()
  return useMutation({
    mutationFn: () => client.marketingSupportLists.run(slug, undefined, header),
    onSuccess: () => {
      invalidateMarketingList(qc, { slug, orgSlug, xOrgContext })
    },
  })
}

export function useDuplicateMarketingSupportList() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { orgSlug, xOrgContext, header } = useMarketingScope()
  return useMutation({
    mutationFn: (slug: string) => client.marketingSupportLists.duplicate(slug, header),
    onSuccess: () => {
      void qc.invalidateQueries({
        queryKey: marketingSupportListsQueryKey({ orgSlug, xOrgContext }),
      })
    },
  })
}

export function usePauseMarketingSupportList() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { orgSlug, xOrgContext, header } = useMarketingScope()
  return useMutation({
    mutationFn: (slug: string) =>
      client.marketingSupportLists.update(slug, { status: 'paused' }, header),
    onSuccess: () => {
      void qc.invalidateQueries({
        queryKey: marketingSupportListsQueryKey({ orgSlug, xOrgContext }),
      })
    },
  })
}

export function useRunSavedMarketingSupportList() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { orgSlug, xOrgContext, header } = useMarketingScope()
  return useMutation({
    mutationFn: (slug: string) => client.marketingSupportLists.run(slug, undefined, header),
    onSuccess: (_data, slug) => {
      invalidateMarketingList(qc, { slug, orgSlug, xOrgContext })
    },
  })
}

export function useSendMarketingWebhook(slug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { orgSlug, xOrgContext, header } = useMarketingScope()
  return useMutation({
    mutationFn: (memberSlugs?: string[]) =>
      client.marketingSupportLists.sendWebhook(slug, { memberSlugs }, header),
    onSuccess: () => {
      invalidateMarketingList(qc, { slug, orgSlug, xOrgContext })
    },
  })
}

export function useIssueMarketingDownload(slug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { orgSlug, xOrgContext, header } = useMarketingScope()
  return useMutation({
    mutationFn: (emails: string[]) =>
      client.marketingSupportLists.issueDownload(slug, { emails }, header),
    onSuccess: () => {
      invalidateMarketingList(qc, { slug, orgSlug, xOrgContext })
    },
  })
}

export function useMarketingDeliveries(slug: string | undefined) {
  const client = useApiClient()
  const { orgSlug, xOrgContext, header } = useMarketingScope()
  return useQuery({
    queryKey: ['marketing', 'deliveries', slug ?? '', orgSlug, xOrgContext],
    queryFn: () => client.marketingSupportLists.listDeliveries(slug!, header),
    enabled: slug != null && slug.length > 0 && slug !== 'new',
  })
}

export function useBulkActivateMarketingMemberships(listSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { orgSlug, xOrgContext, header } = useMarketingScope()
  return useMutation({
    mutationFn: (memberSlugs: string[]) =>
      client.marketingSupportLists.bulkActivate(
        listSlug,
        { memberSlugs, channel: 'manual' },
        header,
      ),
    onSuccess: () => {
      void qc.invalidateQueries({
        queryKey: marketingSupportListMembershipsQueryKey({ slug: listSlug, orgSlug, xOrgContext }),
      })
    },
  })
}

export function useMarketingDownloads(slug: string | undefined) {
  const client = useApiClient()
  const { orgSlug, xOrgContext, header } = useMarketingScope()
  return useQuery({
    queryKey: ['marketing', 'downloads', slug ?? '', orgSlug, xOrgContext],
    queryFn: () => client.marketingSupportLists.listDownloads(slug!, header),
    enabled: slug != null && slug.length > 0 && slug !== 'new',
  })
}

export function useRevokeMarketingDownload(slug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { orgSlug, xOrgContext, header } = useMarketingScope()
  return useMutation({
    mutationFn: (grantSlug: string) =>
      client.marketingSupportLists.revokeDownload(slug, grantSlug, header),
    onSuccess: () => {
      void qc.invalidateQueries({
        queryKey: ['marketing', 'downloads', slug, orgSlug, xOrgContext],
      })
    },
  })
}

export function useActivateMarketingMembership(listSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { orgSlug, xOrgContext, header } = useMarketingScope()
  return useMutation({
    mutationFn: (memberSlug: string) =>
      client.marketingSupportLists.activate(listSlug, memberSlug, { channel: 'manual' }, header),
    onSuccess: () => {
      void qc.invalidateQueries({
        queryKey: marketingSupportListMembershipsQueryKey({ slug: listSlug, orgSlug, xOrgContext }),
      })
    },
  })
}
