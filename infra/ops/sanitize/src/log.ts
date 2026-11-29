const REDACTED_KEYS = new Set(['password', 'pepper', 'authorization', 'token'])

function redactConnectionUrl(value: string): string {
  return value.replace(/([a-z][a-z0-9+.-]*:\/\/[^:@/\s]+):([^@/\s]+)@/gi, '$1:***@')
}

export function redactValue(value: unknown): unknown {
  if (typeof value === 'string') return redactConnectionUrl(value)
  if (Array.isArray(value)) return value.map((item) => redactValue(item))
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(value)) {
      out[key] = REDACTED_KEYS.has(key.toLowerCase()) ? '***' : redactValue(child)
    }
    return out
  }
  return value
}

export function logLine(message: string, fields?: Record<string, unknown>): string {
  const safe = fields === undefined ? message : `${message} ${JSON.stringify(redactValue(fields))}`
  return redactConnectionUrl(safe)
}

export function logInfo(message: string, fields?: Record<string, unknown>): void {
  process.stdout.write(`${logLine(message, fields)}\n`)
}

const COUNT_MESSAGE =
  /^(?:smoke fail [A-Za-z0-9_.[\]]+ count=\d+|[a-z][a-z0-9_]*\.[a-z][a-z0-9_]* count=\d+)$/
const ORPHAN_MESSAGE =
  /^(?:orphan foreign key [a-z][a-z0-9_]*\.[a-z][a-z0-9_]* count=\d+|empty id map [a-z][a-z0-9_]*\.[a-z][a-z0-9_]*|clear on required column [a-z][a-z0-9_]*\.[a-z][a-z0-9_]*|unexpected json type [a-z][a-z0-9_.[\]]+|dev operator refuses example\.com|auth domain belongs to another org|no active auth domain|restore refuses protected database|restore refuses non-local host)$/
const MYSQL_CODE = /^(?:ER|WARN)_[A-Z0-9_]+$/
const NODE_CODE = /^E[A-Z0-9_]+$/
const CODE_TOKEN = /^[A-Z][A-Z0-9_]+$/
const SCHEMA_PATH = /^[a-z][a-z0-9_]*(?:\.[a-z][A-Za-z0-9_]*|\[\])*(?:\.<other>)?$/

/**
 * Bare words that may appear in an operational error. A token that is not in this set, and not
 * one of the closed patterns below, is dropped. That is what keeps a name, an address, or a
 * cell value out of the log (R7.2).
 */
const WORDS = new Set(
  `a active addendum address after all already an and another answer any application applied arn as at aurora available bad be because become been before body bytes calendar caller cannot census change characters class clone code collision column command connection contain coverage database date deletes described destination determination did differs digits directory do dob does domain dump edition email empty enabled end endpoint entry equal equals error exactly exceeds exhausted exists exited expired failed fallback false fetch file first for format from gate generated guid has have hash host hour identifier identity if import index instance integer into invalid is it its json key like limit line live local longer looks manifest map match metadata minute minutes mismatch missing mode monitoring more must mysql mysqldump name needs negative newline no not null object of on one only operator or overwrite pack parameter pass password path pepper pinned plain platform polls population port positive probe prod purpose rds reap reaper record refuses refusing renewal required requires restore retries retention returned row run sample schema second secret server share shorter smoke snapshot so socket source sql start still stop table tag task teardown test than that the there this three to transform type unavailable unique unknown unmapped unparseable unsafe url user value version wait was watermark were when with within without write writes`.split(
    /\s+/,
  ),
)

const PASCAL = new Set(['CloneGroupId', 'DeletionProtection', 'GetSecretValue', 'RunTask'])

const ANCHORED_PREFIXES = [
  'map table absent',
  'map column absent',
  'unmapped table',
  'unclassified table',
  'unmapped column',
  'unmapped json path',
  'dropped json path',
  'unparseable json',
  'generated column action',
  'scrub_fake unique index shorter than 16',
  'scrub_fake shorter than format',
  'surrogate_int missing remap_domain',
  'wrong json type',
  'path write has no action',
  'secrets_null column absent',
  'secrets_null has no empty value',
  'id column absent',
  'non-positive id on',
  'dangling id',
  'scope_key mismatch',
  'trigger_key mismatch',
  'run_id is not a decimal id',
  'dangling foreign key',
  'cleared foreign key',
  'relaxed foreign key',
  'orphan foreign key',
  'empty id map',
  'clear on required column',
  'unexpected json type',
]

function driverCode(error: object): string | undefined {
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' && CODE_TOKEN.test(code) ? code : undefined
}

function driverErrno(error: object): number | undefined {
  const errno = (error as { errno?: unknown }).errno
  return typeof errno === 'number' && Number.isFinite(errno) ? errno : undefined
}

function isMysqlDriver(error: object): boolean {
  const raw = error as { code?: unknown; sql?: unknown; sqlMessage?: unknown }
  if (raw.sql !== undefined || raw.sqlMessage !== undefined) return true
  return typeof raw.code === 'string' && MYSQL_CODE.test(raw.code)
}

function nodeCode(error: object): string | undefined {
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' && NODE_CODE.test(code) ? code : undefined
}

function syscallOf(error: object): string | undefined {
  const syscall = (error as { syscall?: unknown }).syscall
  return typeof syscall === 'string' && /^[a-z]+$/.test(syscall) ? syscall : undefined
}

/** Command name only. A filesystem path in the Node message stays out. */
function systemDetail(error: object, code: string): string {
  const syscall = syscallOf(error)
  const message = error instanceof Error ? error.message : ''
  const spawn = /^spawn ([A-Za-z0-9_.-]+) /.exec(message)
  if (syscall === 'spawn' && spawn !== null) return `spawn ${spawn[1]} ${code}`
  if (syscall !== undefined) return `${syscall} ${code}`
  return code
}

function stripVersionSaw(message: string): string {
  if (!message.startsWith('mysqldump --version must contain 8.0.')) return message
  return message.replace(/\s*\(saw [\s\S]*\)$/, '')
}

function anchoredPath(message: string): boolean {
  if (!SCHEMA_PATH.test(message.slice(message.lastIndexOf(' ') + 1))) return false
  const prefix = message.slice(0, message.lastIndexOf(' '))
  return ANCHORED_PREFIXES.includes(prefix)
}

function tokenCore(raw: string): string {
  return raw.replace(/^[('"<>]+|[)'".,:<>]+$/g, '')
}

function safeToken(token: string): boolean {
  if (token.length === 0) return true
  if (WORDS.has(token.toLowerCase())) return true
  if (PASCAL.has(token)) return true
  if (/^[A-Z][A-Z0-9]*_[A-Z0-9_]+$/.test(token)) return true
  if (token === 'schema_mismatch' || token === 'safe_column_unknown') return true
  if (/^--[a-z0-9-]+$/.test(token)) return true
  if (/^(?:non|dev|copy)(?:-[a-z0-9]+)+$/.test(token)) return true
  if (/^quiver-[a-z0-9-]+$/.test(token)) return true
  if (/^quiver:[a-z0-9-]+$/.test(token)) return true
  if (/^sha-\d+$/.test(token)) return true
  if (/^@@[a-z0-9_]+$/.test(token)) return true
  if (/^\d{1,5}$/.test(token)) return true
  if (/^\d+\.\d+(?:\.\d+)?$/.test(token)) return true
  if (/^(?:[0-9a-f]{8}|[0-9a-f]{40}|[0-9a-f]{64})$/.test(token)) return true
  if (/^\d{8}-[0-9a-f]{8}$/.test(token)) return true
  if (/^[a-z0-9]+(?:-[a-z0-9]+)*\.(?:json|yaml|pem)$/.test(token)) return true
  if (token.toLowerCase() === 'yyyy-mm-dd') return true
  return false
}

/**
 * Operational text only. A message that names a schema path in a known slot is kept. Any other
 * message is kept only when every word is from the closed list. Cell values fail that test.
 */
export function operationalDetail(message: string): string | undefined {
  const text = stripVersionSaw(message)
  if (text.length === 0 || text.length > 240) return undefined
  if (COUNT_MESSAGE.test(text) || ORPHAN_MESSAGE.test(text)) return text
  if (text.includes('/') || text.includes('\\')) return undefined
  if (text.split(/\s+/).some((token) => token.includes('@') && !/^@@[a-z0-9_]+$/.test(token))) {
    return undefined
  }
  if (anchoredPath(text)) return text
  const tokens = text.split(/\s+/).map(tokenCore)
  if (tokens.every(safeToken)) return text
  return undefined
}

export function safeErrorFields(error: unknown): Record<string, string | number> {
  const name = error instanceof Error && error.name.length > 0 ? error.name : 'Error'
  if (error !== null && typeof error === 'object' && isMysqlDriver(error)) {
    const fields: Record<string, string | number> = { error: name, detail: 'sql error' }
    const code = driverCode(error)
    const errno = driverErrno(error)
    if (code !== undefined) fields.code = code
    if (errno !== undefined) fields.errno = errno
    return fields
  }
  if (error !== null && typeof error === 'object') {
    const code = nodeCode(error)
    if (code !== undefined) {
      const fields: Record<string, string | number> = {
        error: name,
        detail: systemDetail(error, code),
        code,
      }
      const errno = driverErrno(error)
      if (errno !== undefined) fields.errno = errno
      return fields
    }
  }
  const message = error instanceof Error ? error.message : ''
  if (COUNT_MESSAGE.test(message) || ORPHAN_MESSAGE.test(message)) {
    return { error: name, detail: message }
  }
  const detail = operationalDetail(message)
  if (detail !== undefined) return { error: name, detail }
  return { error: name }
}

export function logSafeError(
  message: string,
  error: unknown,
  fields?: Record<string, unknown>,
): void {
  logInfo(message, { ...fields, ...safeErrorFields(error) })
}
