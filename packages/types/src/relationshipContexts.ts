export interface RelationshipContextDefinition {
  readonly code: number;
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly isHierarchical: boolean;
}

export const RELATIONSHIP_CONTEXTS: readonly RelationshipContextDefinition[] = [
  {
    code: 0,
    key: "owner",
    name: "Owner",
    description: "Ownership / primary authority over the target org.",
    isHierarchical: true,
  },
  {
    code: 1,
    key: "franchise",
    name: "Franchise",
    description: "Franchise relationship (typical source: franchisor).",
    isHierarchical: true,
  },
  {
    code: 2,
    key: "support_service",
    name: "Support Service",
    description: "Support service relationship (typical source: support_service org type).",
    isHierarchical: true,
  },
  {
    code: 3,
    key: "buying_group",
    name: "Buying Group",
    description: "Buying group relationship (typical source: buying_group org type).",
    isHierarchical: true,
  },
  {
    code: 4,
    key: "vendor",
    name: "Vendor",
    description: "Vendor / supplier relationship (non-hierarchical).",
    isHierarchical: false,
  },
  {
    code: 5,
    key: "partner",
    name: "Partner",
    description: "Partnership (non-hierarchical).",
    isHierarchical: false,
  },
] as const;

export type RelationshipContextKey = (typeof RELATIONSHIP_CONTEXTS)[number]["key"];

/** Fast membership test: codes where `isHierarchical` is true. */
export const HIERARCHICAL_CONTEXTS: ReadonlySet<number> = new Set(
  RELATIONSHIP_CONTEXTS.filter((c) => c.isHierarchical).map((c) => c.code),
);

export const RELATIONSHIP_CONTEXT_BY_CODE: ReadonlyMap<
  number,
  RelationshipContextDefinition
> = new Map(RELATIONSHIP_CONTEXTS.map((c) => [c.code, c]));

export const RELATIONSHIP_CONTEXT_BY_KEY: ReadonlyMap<
  string,
  RelationshipContextDefinition
> = new Map(RELATIONSHIP_CONTEXTS.map((c) => [c.key, c]));
