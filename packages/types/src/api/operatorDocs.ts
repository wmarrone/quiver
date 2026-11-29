export type OperatorDocGroup =
  | 'platform'
  | 'identity'
  | 'clinical'
  | 'integrations'
  | 'operations'
  | 'reference'

export type OperatorDocListItem = {
  slug: string
  title: string
  group: OperatorDocGroup
}

export type OperatorDocListResponse = {
  items: OperatorDocListItem[]
  groups: { key: OperatorDocGroup; label: string }[]
}

export type OperatorDocDetailResponse = {
  slug: string
  title: string
  group: OperatorDocGroup
  markdown: string
}

export type OperatorDocSearchHit = {
  slug: string
  title: string
  group: OperatorDocGroup
  snippet: string
}

export type OperatorDocsSearchResponse = {
  query: string
  items: OperatorDocSearchHit[]
}
