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

const COUNT_MESSAGE = /^(?:smoke fail [A-Za-z0-9_.]+ count=\d+|no practice-walk row)$/
const DRIVER_CODE = /^[A-Z][A-Z0-9_]+$/

function driverCode(error: object): string | undefined {
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' && DRIVER_CODE.test(code) ? code : undefined
}

function driverErrno(error: object): number | undefined {
  const errno = (error as { errno?: unknown }).errno
  return typeof errno === 'number' && Number.isFinite(errno) ? errno : undefined
}

function fromSql(error: object): boolean {
  const raw = error as { code?: unknown; errno?: unknown; sql?: unknown; sqlMessage?: unknown }
  return (
    raw.sql !== undefined ||
    raw.sqlMessage !== undefined ||
    typeof raw.code === 'string' ||
    typeof raw.errno === 'number'
  )
}

export function safeErrorFields(error: unknown): Record<string, string | number> {
  const name = error instanceof Error && error.name.length > 0 ? error.name : 'Error'
  if (error !== null && typeof error === 'object' && fromSql(error)) {
    const fields: Record<string, string | number> = { error: name, detail: 'sql error' }
    const code = driverCode(error)
    const errno = driverErrno(error)
    if (code !== undefined) fields.code = code
    if (errno !== undefined) fields.errno = errno
    return fields
  }
  const message = error instanceof Error ? error.message : ''
  if (COUNT_MESSAGE.test(message)) return { error: name, detail: message }
  return { error: name }
}

export function logSafeError(
  message: string,
  error: unknown,
  fields?: Record<string, unknown>,
): void {
  logInfo(message, { ...fields, ...safeErrorFields(error) })
}
