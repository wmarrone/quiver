export function marketingSupportListsQueryKey(args: {
  orgSlug: string | null
  xOrgContext: string | null
}) {
  return ['marketing', 'support-lists', args.orgSlug, args.xOrgContext] as const
}

export function marketingSupportListDetailQueryKey(args: {
  slug: string
  orgSlug: string | null
  xOrgContext: string | null
}) {
  return ['marketing', 'support-list', args.slug, args.orgSlug, args.xOrgContext] as const
}

export function marketingSupportListPreviewQueryKey(args: {
  slug: string | null
  orgSlug: string | null
  xOrgContext: string | null
}) {
  return ['marketing', 'support-list-preview', args.slug, args.orgSlug, args.xOrgContext] as const
}

export function marketingSupportListMembershipsQueryKey(args: {
  slug: string
  orgSlug: string | null
  xOrgContext: string | null
}) {
  return [
    'marketing',
    'support-list-memberships',
    args.slug,
    args.orgSlug,
    args.xOrgContext,
  ] as const
}

export function marketingSupportListRunsQueryKey(args: {
  slug: string
  orgSlug: string | null
  xOrgContext: string | null
}) {
  return ['marketing', 'support-list-runs', args.slug, args.orgSlug, args.xOrgContext] as const
}
