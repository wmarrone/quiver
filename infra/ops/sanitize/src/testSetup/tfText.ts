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

/** One `data "aws_iam_policy_document"` block, through the next data source or resource. */
export function documentBlock(text: string, name: string): string {
  const marker = `data "aws_iam_policy_document" "${name}"`
  const start = text.indexOf(marker)
  if (start < 0) return ''
  const rest = text.slice(start)
  const next = rest.slice(marker.length).search(/\n(?:data|resource) "/)
  return next === -1 ? rest : rest.slice(0, marker.length + next)
}

/** Actions the engineering-standards register allows on `Resource: "*"`. */
export function registeredStarActions(): Set<string> {
  const actions = new Set<string>()
  for (const line of read('docs/dev/engineering-standards.md').split('\n')) {
    const cell = line.split('|')[1] ?? ''
    if (!cell.includes('Resource: "*"')) continue
    const prefixed = [...cell.matchAll(/`([a-z0-9-]+:[A-Za-z0-9]+)`/g)].map(
      (match) => match[1] ?? '',
    )
    const service = prefixed[0]?.split(':')[0]
    for (const action of prefixed) actions.add(action)
    if (!service) continue
    for (const bare of cell.matchAll(/`([A-Z][A-Za-z0-9]+)`/g)) {
      actions.add(`${service}:${bare[1]}`)
    }
  }
  return actions
}

export function sids(block: string): string[] {
  return [...block.matchAll(/sid\s*=\s*"([^"]+)"/g)].map((match) => match[1] ?? '')
}

/** `aws_iam_role_policy` names in `dir` whose role is the prod deploy role. */
/** Names whose `environment` entry may hold a secret id or secret ARN, not the secret. */
export const SECRET_ID_ENVIRONMENT_NAMES = new Set([
  'SANITIZE_PEPPER_SECRET_ID',
  'SFTPGO_CONFIG_SECRET_ARN',
])

const SECRET_NAME = /PASSWORD|SECRET|TOKEN|PRIVATE|CREDENTIAL|API_KEY/
const SECRET_LITERAL = /password|secret|token|api[_-]?key/i

export type EnvironmentEntry = { name: string; value: string }

function balanced(text: string, start: number, open: string, close: string): string {
  let depth = 0
  let quoted = false
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]
    if (char === '"' && text[index - 1] !== '\\') quoted = !quoted
    if (quoted) continue
    if (char === open) depth += 1
    else if (char === close) {
      depth -= 1
      if (depth === 0) return text.slice(start, index + 1)
    }
  }
  return ''
}

function bodiesNamed(text: string, name: string): string[] {
  const bodies: string[] = []
  const pattern = new RegExp(`^\\s*${name}\\s*=\\s*([{\\[])`)
  let offset = 0
  for (const line of text.split('\n')) {
    const match = line.match(pattern)
    const opener = match?.[1]
    if (opener) {
      const body = balanced(text, offset + line.indexOf(opener), opener, opener === '{' ? '}' : ']')
      if (!body) throw new Error(`unparsed terraform block: ${name}`)
      bodies.push(body)
    }
    offset += line.length + 1
  }
  return bodies
}

function listEntries(body: string): EnvironmentEntry[] {
  const entries: EnvironmentEntry[] = []
  const inner = body.slice(1, -1)
  let index = 0
  while (index < inner.length) {
    const open = inner.indexOf('{', index)
    if (open < 0) break
    const object = balanced(inner, open, '{', '}')
    if (!object) throw new Error('unparsed terraform block: environment')
    const name = object.match(/name\s*=\s*"([^"]+)"/)?.[1]
    const value = object.match(/value\s*=\s*("(?:\\.|[^"])*"|[^\n,}]+)/)?.[1]?.trim() ?? ''
    if (name) entries.push({ name, value })
    index = open + object.length
  }
  return entries
}

function mapEntries(body: string): EnvironmentEntry[] {
  const entries: EnvironmentEntry[] = []
  for (const line of body.slice(1, -1).split('\n')) {
    const match = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (match?.[1]) entries.push({ name: match[1], value: match[2] ?? '' })
  }
  return entries
}

/** Environment entries from list blocks, map blocks, and a same-file local the block references. */
export function environmentEntries(text: string): EnvironmentEntry[] {
  const names = new Set<string>()
  for (const line of text.split('\n')) {
    const ref = line.match(/^\s*environment\s*=\s*local\.([A-Za-z0-9_]+)\s*$/)
    if (ref?.[1]) names.add(ref[1])
  }
  const bodies = [
    ...bodiesNamed(text, 'environment'),
    ...[...names].flatMap((name) => bodiesNamed(text, name)),
  ]
  return bodies.flatMap((body) => (body.startsWith('{') ? mapEntries(body) : listEntries(body)))
}

/** Secret-looking environment names. Secret-id names are the listed exception. */
export function plaintextEnvironmentNames(text: string): string[] {
  const found: string[] = []
  for (const entry of environmentEntries(text)) {
    const named = SECRET_NAME.test(entry.name) && !SECRET_ID_ENVIRONMENT_NAMES.has(entry.name)
    const literal = entry.value.startsWith('"') && SECRET_LITERAL.test(entry.value)
    if (named || literal) found.push(entry.name)
  }
  return found
}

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
