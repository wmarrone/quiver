import { readFileSync } from 'node:fs'

const root = new URL('../../../../..', import.meta.url)

/** Text of a repo file, for tests that read Terraform source. */
export function read(rel: string): string {
  return readFileSync(new URL(rel, root), 'utf8')
}

/** Statement blocks of one policy document, keyed by `sid`. */
export function statementBlocks(text: string): Map<string, string> {
  const blocks = new Map<string, string>()
  for (const part of text.split(/\n {2}statement \{/)) {
    const sid = part.match(/sid\s*=\s*"([^"]+)"/)
    if (sid) blocks.set(sid[1], part)
  }
  return blocks
}

export const sanitizeDir = 'infra/envs/sanitize/'
