import { z } from 'zod'

export const gridSkipSchema = z
  .object({
    enabled: z.boolean().default(false),
    prompt: z.string().min(1).max(2000).optional(),
  })
  .strict()

export type GridSkip = z.infer<typeof gridSkipSchema>

export function gridSkipIssues(
  rows: readonly { id: string }[],
  skip: { enabled: boolean; prompt?: string } | undefined,
): string[] {
  if (skip?.enabled !== true) return []
  const issues: string[] = []
  if (skip.prompt == null) issues.push('skip prompt is required')
  if (rows.some((row) => row.id === 'skip')) issues.push('row id skip is reserved')
  return issues
}
