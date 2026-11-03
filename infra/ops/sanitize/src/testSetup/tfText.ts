import { readdirSync, readFileSync } from 'node:fs'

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

/** `.tf` paths relative to `dir`, including files in subdirectories. */
export function tfFiles(dir: string): string[] {
  const found: string[] = []
  const walk = (rel: string): void => {
    for (const entry of readdirSync(new URL(rel, root), { withFileTypes: true })) {
      const path = `${rel}${entry.name}`
      if (entry.isDirectory()) walk(`${path}/`)
      else if (entry.name.endsWith('.tf')) found.push(path.slice(dir.length))
    }
  }
  walk(dir.endsWith('/') ? dir : `${dir}/`)
  return found.sort()
}

/** `resource "<type>" "<name>"` addresses, in source order. */
export function resourceAddresses(text: string): string[] {
  return [...text.matchAll(/^resource "([^"]+)" "([^"]+)"/gm)].map(
    (match) => `${match[1]}.${match[2]}`,
  )
}

/** Quoted strings and bare references inside one `field = [ ... ]` assignment. */
export function bracketValues(block: string, field: string): string[] {
  const match = block.match(new RegExp(`${field}\\s*=\\s*\\[([^\\]]*)]`, 's'))
  if (!match?.[1]) return []
  return [...match[1].matchAll(/"([^"]*)"|([A-Za-z0-9_$.]+)/g)]
    .map((item) => item[1] ?? item[2])
    .filter((value): value is string => Boolean(value))
}

/** The `data "aws_iam_policy_document" "<name>"` block, through the next resource. */
export function documentBlock(text: string, name: string): string {
  const marker = `data "aws_iam_policy_document" "${name}"`
  const start = text.indexOf(marker)
  const rest = text.slice(start)
  const next = rest.indexOf('\nresource "', marker.length)
  return next === -1 ? rest : rest.slice(0, next)
}

export function sids(block: string): string[] {
  return [...block.matchAll(/sid\s*=\s*"([^"]+)"/g)].map((match) => match[1] ?? '')
}

/** `aws_iam_role_policy` names in `dir` whose role is the prod deploy role. */
export function deployRolePolicies(dir: string): string[] {
  const prefix = dir.endsWith('/') ? dir : `${dir}/`
  const names: string[] = []
  for (const file of tfFiles(prefix)) {
    const text = read(prefix + file)
    for (const match of text.matchAll(/resource "aws_iam_role_policy" "([^"]+)" \{([^}]*)\}/g)) {
      if (match[2]?.includes('module.iam_deploy_prod_role.role_name')) names.push(match[1] ?? '')
    }
  }
  return names.sort()
}
