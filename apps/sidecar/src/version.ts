import type { SidecarTarget } from './targets.js'

export type SidecarVersionInfo = {
  version: string
  versionName: string
}

const CALVER_TAG_PATTERN = /^v(\d{4})\.(\d{2})\.(\d{2})\.(\d+)$/
const POSITIVE_INT_PATTERN = /^[1-9]\d*$/
const VERSION_SEGMENT_PATTERN = /^(?:0|[1-9]\d*)$/
const MAX_UINT16 = 65535
const MAX_UINT32 = 4_294_967_295

export function isValidChromeManifestVersion(version: string): boolean {
  if (typeof version !== 'string' || version.length === 0) return false
  const parts = version.split('.')
  if (parts.length < 1 || parts.length > 4) return false
  let nonZero = false
  for (const part of parts) {
    if (!VERSION_SEGMENT_PATTERN.test(part)) return false
    const num = Number(part)
    if (!Number.isInteger(num) || num < 0 || num > MAX_UINT16) return false
    if (num > 0) nonZero = true
  }
  return nonZero
}

function isRealCalendarDate(year: number, month: number, day: number): boolean {
  const probe = new Date(Date.UTC(year, month - 1, day))
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  )
}

function resolveProdVersion(rawTag: string): SidecarVersionInfo {
  const match = CALVER_TAG_PATTERN.exec(rawTag)
  if (!match) {
    throw new Error(
      `Invalid prod SIDECAR_VERSION "${rawTag}". Expected calver tag "vYYYY.MM.DD.N".`,
    )
  }
  const year = Number.parseInt(match[1] ?? '', 10)
  const month = Number.parseInt(match[2] ?? '', 10)
  const day = Number.parseInt(match[3] ?? '', 10)
  const counter = Number.parseInt(match[4] ?? '', 10)
  if (
    year < 2000 ||
    year > MAX_UINT16 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    !isRealCalendarDate(year, month, day) ||
    counter < 1 ||
    counter > MAX_UINT16
  ) {
    throw new Error(`Out-of-range prod SIDECAR_VERSION "${rawTag}".`)
  }
  const version = `${year}.${month}.${day}.${counter}`
  return { version, versionName: rawTag }
}

function resolveTestVersion(rawCount: string, gitDescribe: string | undefined): SidecarVersionInfo {
  if (!POSITIVE_INT_PATTERN.test(rawCount)) {
    throw new Error(
      `Invalid test SIDECAR_COMMIT_COUNT "${rawCount}". Expected positive integer 1..${MAX_UINT32}.`,
    )
  }
  const count = Number(rawCount)
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_UINT32) {
    throw new Error(`Out-of-range test SIDECAR_COMMIT_COUNT "${rawCount}".`)
  }
  const hi = Math.floor(count / 65536)
  const lo = count % 65536
  const version = `0.0.${hi}.${lo}`
  const suffix = gitDescribe?.trim()
  const versionName = suffix && suffix.length > 0 ? `test-${suffix}` : `test-${count}`
  return { version, versionName }
}

export function resolveSidecarVersion(
  target: SidecarTarget,
  env: Readonly<Record<string, string | undefined>>,
): SidecarVersionInfo {
  if (target === 'dev') {
    return { version: '0.0.0.1', versionName: 'dev' }
  }
  if (target === 'prod') {
    return resolveProdVersion(env.SIDECAR_VERSION?.trim() ?? '')
  }
  return resolveTestVersion(env.SIDECAR_COMMIT_COUNT?.trim() ?? '', env.SIDECAR_GIT_DESCRIBE)
}
