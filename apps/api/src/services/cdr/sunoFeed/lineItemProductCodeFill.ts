import {
  SUNO_PRODUCT_SUBTYPES,
  SUNO_PRODUCT_TYPES,
  sunoProductSubtypeLabelToCode,
  sunoProductTypeLabelToCode,
} from '../../../cdr/adapters/suno/sunoCodeSets'

export type LabelCodeWhen = {
  label: string
  code: string
}

type LabelEntry = { readonly label: string }

function lineItemTypeCodeWhens(): LabelCodeWhen[] {
  return whensFrom(SUNO_PRODUCT_TYPES, sunoProductTypeLabelToCode)
}

function lineItemSubtypeCodeWhens(): LabelCodeWhen[] {
  return whensFrom(SUNO_PRODUCT_SUBTYPES, sunoProductSubtypeLabelToCode)
}

export function lineItemTypeCodeFillSql(): string {
  return fillNullCodeSql('type_code', 'item_type', lineItemTypeCodeWhens())
}

export function lineItemSubtypeCodeFillSql(): string {
  return fillNullCodeSql('subtype_code', 'item_subtype', lineItemSubtypeCodeWhens())
}

function whensFrom(
  entries: readonly LabelEntry[],
  toCode: (label: string) => string | null,
): LabelCodeWhen[] {
  const whens: LabelCodeWhen[] = []
  for (const entry of entries) {
    const code = toCode(entry.label)
    if (code == null) continue
    whens.push({ label: entry.label, code })
  }
  return whens
}

function fillNullCodeSql(
  codeColumn: 'type_code' | 'subtype_code',
  labelColumn: 'item_type' | 'item_subtype',
  whens: readonly LabelCodeWhen[],
): string {
  const branches = whens
    .map(
      (when) =>
        `WHEN TRIM(\`${labelColumn}\`) COLLATE utf8mb4_bin = ${sqlString(when.label)} THEN ${sqlString(when.code)}`,
    )
    .join('\n        ')
  const labels = whens.map((when) => sqlString(when.label)).join(', ')
  return `
    UPDATE \`cdr_line_item\`
      SET \`${codeColumn}\` = CASE
        ${branches}
        ELSE \`${codeColumn}\`
      END
      WHERE \`${codeColumn}\` IS NULL
        AND TRIM(\`${labelColumn}\`) COLLATE utf8mb4_bin IN (${labels})
  `
}

function sqlString(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "''")}'`
}
