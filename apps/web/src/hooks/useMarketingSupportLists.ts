import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  CreateMarketingSupportListRequest,
  MarketingSupportListPreviewRequest,
  PatchMarketingSupportListRequest,
} from '@quiver/types'
import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import { useOrgContext } from '@/hooks/useOrgContext'
import {
  marketingSupportListDetailQueryKey,
  marketingSupportListMembershipsQueryKey,
  marketingSupportListPreviewQueryKey,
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
    queryFn: () =>
      client.marketingSupportLists.listMemberships(slug!, { page: 1, limit: 50 }, header),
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

export function usePreviewMarketingSupportList(slug: string | undefined) {
  const client = useApiClient()
  const { header } = useMarketingScope()
  return useMutation({
    mutationFn: (body: MarketingSupportListPreviewRequest) =>
      slug != null
        ? client.marketingSupportLists.previewSaved(slug, body, header)
        : client.marketingSupportLists.preview(body, header),
  })
}

export function useRunMarketingSupportList(slug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { orgSlug, xOrgContext, header } = useMarketingScope()
  return useMutation({
    mutationFn: () => client.marketingSupportLists.run(slug, undefined, header),
    onSuccess: () => {
      void qc.invalidateQueries({
        queryKey: marketingSupportListMembershipsQueryKey({ slug, orgSlug, xOrgContext }),
      })
      void qc.invalidateQueries({
        queryKey: marketingSupportListRunsQueryKey({ slug, orgSlug, xOrgContext }),
      })
      void qc.invalidateQueries({
        queryKey: marketingSupportListDetailQueryKey({ slug, orgSlug, xOrgContext }),
      })
      void qc.invalidateQueries({
        queryKey: marketingSupportListPreviewQueryKey({ slug, orgSlug, xOrgContext }),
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
