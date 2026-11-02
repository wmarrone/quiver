import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

export type PrimitiveKind = 'number' | 'number[]' | 'string[]' | 'other'

export interface PrimitiveField {
  name: string
  kind: PrimitiveKind
}

function repoRoot(): string {
  return join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..')
}

function defaultTypeFile(): string {
  return join(repoRoot(), 'apps/api/src/services/vcp/vcpPlannerPrimitiveTypes.ts')
}

function propertyKind(node: ts.TypeNode | undefined): PrimitiveKind {
  if (node === undefined) return 'other'
  if (node.kind === ts.SyntaxKind.NumberKeyword) return 'number'
  if (!ts.isArrayTypeNode(node)) return 'other'
  if (node.elementType.kind === ts.SyntaxKind.NumberKeyword) return 'number[]'
  if (node.elementType.kind === ts.SyntaxKind.StringKeyword) return 'string[]'
  return 'other'
}

function typeLiteral(source: ts.SourceFile): ts.TypeLiteralNode {
  let found: ts.TypeLiteralNode | undefined
  source.forEachChild((node) => {
    if (!ts.isTypeAliasDeclaration(node) || node.name.text !== 'PlannerPrimitives') return
    if (ts.isTypeLiteralNode(node.type)) found = node.type
  })
  if (found === undefined) throw new Error('PlannerPrimitives type literal was not found')
  return found
}

function fieldOf(member: ts.TypeElement): PrimitiveField | undefined {
  if (!ts.isPropertySignature(member) || !ts.isIdentifier(member.name)) return undefined
  return { name: member.name.text, kind: propertyKind(member.type) }
}

/** Keys of `PlannerPrimitives`, read from the type alias. Not a text search. */
export function plannerPrimitiveFields(filePath = defaultTypeFile()): PrimitiveField[] {
  const source = ts.createSourceFile(
    filePath,
    readFileSync(filePath, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  )
  const fields: PrimitiveField[] = []
  for (const member of typeLiteral(source).members) {
    const field = fieldOf(member)
    if (field !== undefined) fields.push(field)
  }
  return fields
}
