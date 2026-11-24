import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import type { MapEntry } from '../map/mapSchema.js'
import { identifierKey } from './identifierKey.js'

export type ArtifactKind = 'keys' | 'numeric_object' | 'string_array'

export interface KeyArtifact {
  column: string
  kind: ArtifactKind
  /** Map paths, without the table name. Empty for `numeric_object`. */
  paths: readonly string[]
}

function repoRoot(): string {
  return join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..')
}

function sourceFile(path: string): ts.SourceFile {
  return ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true)
}

interface Bound {
  node: ts.Node
  file: string
}

interface FileIndex {
  bindings: Map<string, ts.Node>
  /** Local name to the file and exported name it imports. */
  named: Map<string, { file: string; exportName: string }>
  /** `import * as name` to the resolved file. */
  namespaces: Map<string, string>
}

function resolveSpecifier(fromFile: string, specifier: string): string | undefined {
  if (!specifier.startsWith('.')) return undefined
  const base = join(dirname(fromFile), specifier).replace(/\.js$/, '')
  return `${base}.ts`
}

function indexFile(path: string): FileIndex {
  const file = sourceFile(path)
  const bindings = new Map<string, ts.Node>()
  const named = new Map<string, { file: string; exportName: string }>()
  const namespaces = new Map<string, string>()
  file.forEachChild((node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.importClause
    ) {
      const target = resolveSpecifier(path, node.moduleSpecifier.text)
      if (target === undefined) return
      const clause = node.importClause
      if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
        namespaces.set(clause.namedBindings.name.text, target)
      }
      if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const spec of clause.namedBindings.elements) {
          named.set(spec.name.text, {
            file: target,
            exportName: spec.propertyName?.text ?? spec.name.text,
          })
        }
      }
    }
    if (ts.isTypeAliasDeclaration(node)) bindings.set(node.name.text, node.type)
    if (ts.isVariableStatement(node)) {
      for (const decl of node.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.initializer !== undefined) {
          bindings.set(decl.name.text, decl.initializer)
        }
      }
    }
  })
  return { bindings, named, namespaces }
}

const fileCache = new Map<string, FileIndex>()

function fileIndex(path: string): FileIndex {
  const cached = fileCache.get(path)
  if (cached !== undefined) return cached
  const indexed = indexFile(path)
  fileCache.set(path, indexed)
  return indexed
}

function load(paths: readonly string[]): Map<string, ts.Node> {
  const all = new Map<string, ts.Node>()
  for (const path of paths) {
    for (const [name, node] of fileIndex(path).bindings) all.set(name, node)
  }
  return all
}

function bindingAt(file: string, name: string, seen: Set<string>): Bound | undefined {
  const key = `${file}\0${name}`
  if (seen.has(key)) return undefined
  const indexed = fileIndex(file)
  const local = indexed.bindings.get(name)
  if (local !== undefined) return { node: local, file }
  const imported = indexed.named.get(name)
  if (imported !== undefined) {
    seen.add(key)
    return bindingAt(imported.file, imported.exportName, seen)
  }
  return undefined
}

/** Modifiers that wrap a schema without adding keys. An unlisted wrapper throws. */
const ZOD_MODIFIERS = new Set(
  'optional strict min max default nullable refine superRefine int positive negative nonnegative nonpositive finite nullish describe readonly length email uuid url trim nonempty gt gte lt lte multipleOf catch regex datetime ip startsWith endsWith includes'.split(
    ' ',
  ),
)

/** Builders with no nested identifier key. `transform`, `pipe`, and `brand` are absent. */
const ZOD_LEAVES = new Set(
  'string number boolean bigint date enum nativeEnum literal null undefined void any unknown never nan record instanceof promise'.split(
    ' ',
  ),
)

function refuseUnlistedZod(node: ts.Node): void {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return
  const name = node.expression.name.text
  if (ZOD_LEAVES.has(name) || ZOD_MODIFIERS.has(name)) return
  throw new Error(
    `json key reader stopped at .${name}(). Name it in the reader, or a wrapped key is skipped.`,
  )
}

function unwrap(node: ts.Node): ts.Node {
  if (ts.isParenthesizedTypeNode(node)) return unwrap(node.type)
  if (ts.isParenthesizedExpression(node)) return unwrap(node.expression)
  if (
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isTypeAssertionExpression(node)
  ) {
    return unwrap(node.expression)
  }
  if (ts.isTypeOperatorNode(node) && node.operator === ts.SyntaxKind.ReadonlyKeyword) {
    return unwrap(node.type)
  }
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    ZOD_MODIFIERS.has(node.expression.name.text)
  ) {
    return unwrap(node.expression.expression)
  }
  return node
}

function arrayElement(node: ts.Node): ts.Node | undefined {
  const inner = unwrap(node)
  if (ts.isArrayTypeNode(inner)) return inner.elementType
  if (
    ts.isTypeReferenceNode(inner) &&
    ts.isIdentifier(inner.typeName) &&
    inner.typeName.text === 'Array' &&
    inner.typeArguments?.[0] !== undefined
  ) {
    return inner.typeArguments[0]
  }
  if (
    ts.isCallExpression(inner) &&
    ts.isPropertyAccessExpression(inner.expression) &&
    inner.expression.name.text === 'array' &&
    inner.arguments[0] !== undefined
  ) {
    return inner.arguments[0]
  }
  return undefined
}

function isOpen(node: ts.Node): boolean {
  const inner = unwrap(node)
  if (!ts.isTypeReferenceNode(inner) || !ts.isIdentifier(inner.typeName)) return false
  return inner.typeName.text === 'Record' || inner.typeName.text === 'Partial'
}

function typeLiteralOf(
  node: ts.Node,
  bindings: Map<string, ts.Node>,
  seen: Set<string>,
): ts.TypeLiteralNode | undefined {
  const inner = unwrap(node)
  if (ts.isTypeLiteralNode(inner)) return inner
  if (ts.isTypeReferenceNode(inner) && ts.isIdentifier(inner.typeName)) {
    const name = inner.typeName.text
    if (seen.has(name)) return undefined
    const next = bindings.get(name)
    if (next === undefined) return undefined
    seen.add(name)
    return typeLiteralOf(next, bindings, seen)
  }
  return undefined
}

function collectType(
  node: ts.Node,
  prefix: string,
  mode: 'all' | 'id',
  bindings: Map<string, ts.Node>,
  out: Set<string>,
  seen: Set<string>,
): void {
  const inner = unwrap(node)
  if (ts.isUnionTypeNode(inner)) {
    for (const part of inner.types) collectType(part, prefix, mode, bindings, out, seen)
    return
  }
  const literal = typeLiteralOf(inner, bindings, seen)
  if (literal === undefined) return
  for (const member of literal.members) {
    if (
      !ts.isPropertySignature(member) ||
      !ts.isIdentifier(member.name) ||
      member.type === undefined
    ) {
      continue
    }
    const name = member.name.text
    const element = arrayElement(member.type)
    const segment = element === undefined ? name : `${name}[]`
    const path = prefix.length === 0 ? segment : `${prefix}.${segment}`
    if (mode === 'all' || identifierKey(name)) out.add(path)
    if (isOpen(member.type)) continue
    const child = element ?? member.type
    collectType(child, path, mode, bindings, out, seen)
  }
}

function collectZod(
  node: ts.Node,
  prefix: string,
  file: string,
  out: Set<string>,
  seen: Set<string>,
): void {
  const inner = unwrap(node)
  if (ts.isIdentifier(inner)) {
    const mark = `${file}\0${inner.text}\0${prefix}`
    if (seen.has(mark)) return
    seen.add(mark)
    const bound = bindingAt(file, inner.text, new Set())
    if (bound === undefined) return
    collectZod(bound.node, prefix, bound.file, out, seen)
    return
  }
  if (ts.isPropertyAccessExpression(inner) && ts.isIdentifier(inner.expression)) {
    const target = fileIndex(file).namespaces.get(inner.expression.text)
    if (target === undefined) return
    const bound = bindingAt(target, inner.name.text, new Set())
    if (bound === undefined) return
    collectZod(bound.node, prefix, bound.file, out, seen)
    return
  }
  const element = arrayElement(inner)
  if (element !== undefined) {
    collectZod(element, `${prefix}[]`, file, out, seen)
    return
  }
  if (ts.isCallExpression(inner) && ts.isPropertyAccessExpression(inner.expression)) {
    if (inner.expression.name.text === 'extend') {
      collectZod(inner.expression.expression, prefix, file, out, seen)
      if (inner.arguments[0] !== undefined) collectZod(inner.arguments[0], prefix, file, out, seen)
      return
    }
    if (inner.expression.name.text === 'object' && inner.arguments[0] !== undefined) {
      collectZod(inner.arguments[0], prefix, file, out, seen)
      return
    }
    if (inner.expression.name.text === 'discriminatedUnion' && inner.arguments[1] !== undefined) {
      collectZod(inner.arguments[1], prefix, file, out, seen)
      return
    }
    if (inner.expression.name.text === 'union' || inner.expression.name.text === 'tuple') {
      for (const arg of inner.arguments) collectZod(arg, prefix, file, out, seen)
      return
    }
  }
  if (ts.isArrayLiteralExpression(inner)) {
    for (const item of inner.elements) collectZod(item, prefix, file, out, seen)
    return
  }
  if (ts.isObjectLiteralExpression(inner)) {
    walkZodObject(inner, prefix, file, out, seen)
    return
  }
  refuseUnlistedZod(inner)
}

function walkZodObject(
  literal: ts.ObjectLiteralExpression,
  prefix: string,
  file: string,
  out: Set<string>,
  seen: Set<string>,
): void {
  for (const prop of literal.properties) {
    if (ts.isSpreadAssignment(prop)) {
      collectZod(prop.expression, prefix, file, out, seen)
      continue
    }
    if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue
    const name = prop.name.text
    const childElement = arrayElement(prop.initializer)
    const segment = childElement === undefined ? name : `${name}[]`
    const path = `${prefix}.${segment}`
    if (identifierKey(name)) out.add(path)
    collectZod(childElement ?? prop.initializer, path, file, out, seen)
  }
}

function sorted(values: Set<string>): string[] {
  return [...values].sort()
}

/** Walk one exported schema. An unlisted Zod call throws instead of skipping the keys inside it. */
export function zodKeyPaths(file: string, name: string): string[] {
  const binding = fileIndex(file).bindings.get(name)
  if (binding === undefined) throw new Error(`${name} was not found`)
  const keys = new Set<string>()
  collectZod(binding, 'schema', file, keys, new Set())
  return sorted(keys)
}

function typePaths(
  bindings: Map<string, ts.Node>,
  typeName: string,
  prefix: string,
  mode: 'all' | 'id',
): string[] {
  const node = bindings.get(typeName)
  if (node === undefined) throw new Error(`${typeName} type literal was not found`)
  const out = new Set<string>()
  collectType(node, prefix, mode, bindings, out, new Set([typeName]))
  return sorted(out)
}

export function memberSlugsPath(entityFile: string): string[] {
  const source = sourceFile(entityFile)
  let typeText: string | undefined
  const visit = (node: ts.Node): void => {
    if (typeText !== undefined) return
    if (!ts.isPropertyDeclaration(node) || node.type === undefined) {
      ts.forEachChild(node, visit)
      return
    }
    if (node.getFullText(source).includes("name: 'member_slugs_json'")) {
      typeText = node.type.getText(source)
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  if (typeText !== 'string[]') {
    throw new Error(
      'marketing_support_list_download_grant.member_slugs_json: the code type is no longer string[]. Update the map path.',
    )
  }
  return ['member_slugs_json[]']
}

const ZOD_FILES = [
  'packages/types/src/schemas/questionnaires.ts',
  'packages/types/src/schemas/questionnaires/itemTypes/shared.ts',
  'packages/types/src/schemas/questionnaires/itemTypes/scale.ts',
  'packages/types/src/schemas/questionnaires/itemTypes/scaleGrid.ts',
  'packages/types/src/schemas/questionnaires/itemTypes/rowGrid.ts',
  'packages/types/src/schemas/questionnaires/itemTypes/composite.ts',
  'packages/types/src/schemas/questionnaires/itemTypes/registry.ts',
  'packages/types/src/schemas/questionnaires/itemTypes/singleSelect.ts',
  'packages/types/src/schemas/questionnaires/itemTypes/multiSelect.ts',
  'packages/types/src/schemas/questionnaires/itemTypes/freeText.ts',
  'packages/types/src/schemas/questionnaires/itemTypes/numeric.ts',
  'packages/types/src/schemas/questionnaires/itemTypes/date.ts',
  'packages/types/src/schemas/questionnaires/itemTypes/boolean.ts',
  'packages/types/src/schemas/questionnaires/itemTypes/consent.ts',
]

function questionnaireKeys(root: string): string[] {
  const schemaFile = join(root, 'packages/types/src/schemas/questionnaires.ts')
  for (const path of ZOD_FILES) fileIndex(join(root, path))
  const schema = fileIndex(schemaFile).bindings.get('questionnaireSchema')
  if (schema === undefined) throw new Error('questionnaireSchema was not found')
  const keys = new Set<string>()
  collectZod(schema, 'schema', schemaFile, keys, new Set())
  return sorted(keys)
}

function typeArtifacts(root: string): KeyArtifact[] {
  const types = load([
    join(root, 'apps/api/src/services/noahEs/noahEsReferenceIds.ts'),
    join(root, 'packages/types/src/schemas/questionnaires.ts'),
    join(root, 'packages/types/src/api/vcpPlan.ts'),
    join(root, 'packages/types/src/archimedes/types.ts'),
    join(root, 'apps/api/src/entities/VcpPlanRevision.ts'),
    join(root, 'apps/api/src/entities/VcpPlanFrozenMonth.ts'),
  ])
  const model = typePaths(types, 'VcpPlanUnitModel', '', 'id')
  return [
    {
      column: 'noah_es_event.reference_ids_json',
      kind: 'keys',
      paths: typePaths(types, 'NoahEsReferenceId', 'reference_ids_json[]', 'all'),
    },
    {
      column: 'workflow_response.scores',
      kind: 'keys',
      paths: typePaths(types, 'StoredScore', 'scores[]', 'all'),
    },
    {
      column: 'vcp_plan_revision.working_snapshot',
      kind: 'keys',
      paths: typePaths(types, 'VcpPlanWorkingSnapshot', 'working_snapshot', 'id'),
    },
    {
      column: 'vcp_plan_frozen_month.payload',
      kind: 'keys',
      paths: typePaths(types, 'VcpPlanFrozenMonthPayload', 'payload', 'id'),
    },
    {
      column: 'vcp_plan.default_model',
      kind: 'keys',
      paths: model.map((path) => `default_model.${path}`),
    },
    { column: 'vcp_plan_unit.model', kind: 'keys', paths: model.map((path) => `model.${path}`) },
  ]
}

/** Code-defined keys for every path-mapped column except the vendor list. */
export function jsonKeyArtifacts(root = repoRoot()): KeyArtifact[] {
  return [
    ...typeArtifacts(root),
    { column: 'workflow_definition.schema', kind: 'keys', paths: questionnaireKeys(root) },
    {
      column: 'marketing_support_list_download_grant.member_slugs_json',
      kind: 'string_array',
      paths: memberSlugsPath(
        join(root, 'apps/api/src/entities/MarketingSupportListDownloadGrant.ts'),
      ),
    },
    {
      column: 'rpt_org_location_monthly_kpi_snapshot.primitives',
      kind: 'numeric_object',
      paths: [],
    },
  ]
}

function leafKey(path: string): string {
  const segment = path.split('.').pop() ?? path
  return segment.endsWith('[]') ? segment.slice(0, -2) : segment
}

/** Throws the developer-facing message when a code key has no map path. */
export function assertArtifactKeysMapped(entries: readonly MapEntry[], root?: string): void {
  for (const artifact of jsonKeyArtifacts(root)) {
    if (artifact.kind === 'numeric_object') continue
    const table = artifact.column.slice(0, artifact.column.indexOf('.'))
    for (const path of artifact.paths) {
      const mapped = entries.some((entry) => entry.table === table && entry.path === path)
      if (mapped) continue
      throw new Error(
        `${artifact.column}: key "${leafKey(path)}" has no map entry. Add a path entry for ${path}.`,
      )
    }
  }
}
