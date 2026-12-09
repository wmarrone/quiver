import { readFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { verifyCrx3Signature } from './crx3.mjs'
import { loadTsModule } from './load-ts.mjs'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const SIDECAR_ROOT = path.resolve(__dirname, '..')

const REQUIRED_FILES = ['manifest.json', 'content.js', 'main.js', 'worker.js']
const ALLOWED_WORKER_API_ROUTES = new Set(['/api/suno/sidecar/clinic', '/api/cdr/patients'])
const REQUIRED_WORKER_ROUTES = ['/auth/session', '/api/suno/sidecar/clinic', '/api/cdr/patients']
const LAUNCH_LOOKUP_ROUTE_PATTERN =
  /`\/api\/cdr\/patients\/\$\{[a-zA-Z0-9_$.()]+\}\/launch-lookup`/g
const PRIVATE_KEY_MARKER = `${'PRIVATE'} ${'KEY'}`
const URL_TOKEN_PATTERN = /https?:\/\/[^'"`\s<>\\),;]+/gi
const NON_GET_METHOD_PATTERN = /['"](?:POST|PUT|PATCH|DELETE)['"]/g
const CONTENT_NETWORK_PATTERN =
  /\bfetch\s*\(|\b(?:XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b/
const API_ROUTE_PATTERN = /\/api\/[a-zA-Z0-9/_-]+/g

function arraysEqual(a, b) {
  return (
    Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i])
  )
}

function assertManifestInvariants(manifest, config, versionMod, errors) {
  if (manifest.manifest_version !== 3) errors.push('manifest_version must be 3')
  if (manifest.name !== config.extensionName) {
    errors.push(`manifest.name "${manifest.name}" !== "${config.extensionName}"`)
  }
  if (!versionMod.isValidChromeManifestVersion(manifest.version)) {
    errors.push(`manifest.version "${manifest.version}" is not a valid Chrome MV3 version`)
  }
  if (!arraysEqual(manifest.permissions, [])) errors.push('manifest.permissions must be []')
  if (!arraysEqual(manifest.host_permissions, [...config.hostPermissions])) {
    errors.push(
      `manifest.host_permissions ${JSON.stringify(manifest.host_permissions)} !== ${JSON.stringify(config.hostPermissions)}`,
    )
  }
  if ('externally_connectable' in manifest)
    errors.push('manifest must not set externally_connectable')
  if ('key' in manifest) errors.push('manifest must not embed key')
  if (manifest.background?.service_worker !== 'worker.js') {
    errors.push('manifest.background.service_worker must be "worker.js"')
  }
  const expectedUpdateUrl = config.updateUrl ?? undefined
  if (manifest.update_url !== expectedUpdateUrl) {
    errors.push(`manifest.update_url "${manifest.update_url}" !== "${expectedUpdateUrl}"`)
  }

  const scripts = manifest.content_scripts
  if (!Array.isArray(scripts) || scripts.length !== 2) {
    errors.push('manifest.content_scripts must contain exactly 2 entries')
    return
  }
  const expectedOrder = [
    { js: ['content.js'], world: 'ISOLATED' },
    { js: ['main.js'], world: 'MAIN' },
  ]
  for (let i = 0; i < expectedOrder.length; i++) {
    const entry = scripts[i]
    const exp = expectedOrder[i]
    if (!arraysEqual(entry.matches, [...config.contentScriptMatches])) {
      errors.push(`content_scripts[${i}].matches mismatch`)
    }
    if (!arraysEqual(entry.js, exp.js)) errors.push(`content_scripts[${i}].js mismatch`)
    if (entry.world !== exp.world) errors.push(`content_scripts[${i}].world mismatch`)
    if (entry.run_at !== 'document_idle')
      errors.push(`content_scripts[${i}].run_at must be document_idle`)
    if (entry.all_frames !== false) errors.push(`content_scripts[${i}].all_frames must be false`)
    if ('match_about_blank' in entry)
      errors.push(`content_scripts[${i}] must not set match_about_blank`)
  }
}

function scanOriginsAndHygiene(fileContents, target, config, targetsMod, errors) {
  const forbidden = targetsMod.FORBIDDEN_ORIGINS_BY_TARGET[target]
  const allowedOrigins = targetsMod.allowedOriginsForTarget(config)

  for (const [name, text] of Object.entries(fileContents)) {
    const lower = text.toLowerCase()
    for (const token of forbidden) {
      if (lower.includes(token.toLowerCase())) {
        errors.push(`${name} contains forbidden token "${token}" for target "${target}"`)
      }
    }
    if (text.includes(PRIVATE_KEY_MARKER)) errors.push(`${name} contains private key marker`)
    if (/\bconsole\s*\./.test(text)) errors.push(`${name} contains console.* call`)
    if (text.includes('@quiver/api-client') || /\bZodError\b/.test(text)) {
      errors.push(`${name} bundles forbidden client/schema dependency`)
    }

    const urls = text.match(URL_TOKEN_PATTERN) ?? []
    for (const rawUrl of urls) {
      let origin
      try {
        origin = new URL(rawUrl.replace(/\*+$/, '')).origin
      } catch {
        errors.push(`${name} contains unparseable URL "${rawUrl}"`)
        continue
      }
      if (!allowedOrigins.has(origin)) {
        errors.push(`${name} contains unauthorized origin "${origin}" for target "${target}"`)
      }
    }
  }
}

function scanScriptBoundaries(fileContents, errors) {
  for (const script of ['content.js', 'main.js']) {
    if (CONTENT_NETWORK_PATTERN.test(fileContents[script])) {
      errors.push(`${script} contains a forbidden network constructor`)
    }
  }

  const worker = fileContents['worker.js']
  if (NON_GET_METHOD_PATTERN.test(worker)) {
    errors.push('worker.js contains a non-GET HTTP method literal')
  }
  for (const route of REQUIRED_WORKER_ROUTES) {
    if (!worker.includes(route)) errors.push(`worker.js missing required route "${route}"`)
  }
  const launchLookupMatches = worker.match(LAUNCH_LOOKUP_ROUTE_PATTERN) ?? []
  if (launchLookupMatches.length !== 1) {
    errors.push(
      `worker.js must contain exactly 1 interpolated "/api/cdr/patients/\${...}/launch-lookup" route (found ${launchLookupMatches.length})`,
    )
  }
  const workerWithoutLaunchLookup = worker.replace(LAUNCH_LOOKUP_ROUTE_PATTERN, '""')
  const foundApiRoutes = workerWithoutLaunchLookup.match(API_ROUTE_PATTERN) ?? []
  for (const route of foundApiRoutes) {
    if (!ALLOWED_WORKER_API_ROUTES.has(route)) {
      errors.push(`worker.js contains unexpected API route "${route}"`)
    }
  }
}

export async function verifyBundleFiles({ fileContents, target }) {
  const targetsMod = await loadTsModule(path.join(SIDECAR_ROOT, 'src/targets.ts'))
  const versionMod = await loadTsModule(path.join(SIDECAR_ROOT, 'src/version.ts'))
  if (!targetsMod.isSidecarTarget(target)) {
    throw new Error(`Invalid target "${target}" for bundle verification`)
  }
  const config = targetsMod.getSidecarTargetConfig(target)
  const errors = []

  for (const name of REQUIRED_FILES) {
    if (typeof fileContents[name] !== 'string' || fileContents[name].length === 0) {
      errors.push(`Missing required bundle file "${name}"`)
    }
  }
  if (errors.length > 0) {
    throw new Error(`Sidecar bundle verification failed (${target}):\n- ${errors.join('\n- ')}`)
  }

  let manifest
  try {
    manifest = JSON.parse(fileContents['manifest.json'])
  } catch {
    throw new Error(`Sidecar bundle verification failed (${target}): manifest.json is invalid JSON`)
  }

  assertManifestInvariants(manifest, config, versionMod, errors)
  scanOriginsAndHygiene(fileContents, target, config, targetsMod, errors)
  scanScriptBoundaries(fileContents, errors)

  if (errors.length > 0) {
    throw new Error(`Sidecar bundle verification failed (${target}):\n- ${errors.join('\n- ')}`)
  }
  return { target, manifest }
}

export async function verifySidecarBundle(options = {}) {
  const targetsMod = await loadTsModule(path.join(SIDECAR_ROOT, 'src/targets.ts'))
  const distDir = options.distDir ?? path.join(SIDECAR_ROOT, 'dist')
  const target = options.target ?? targetsMod.resolveSidecarTarget(options.env ?? process.env)
  const fileContents = {}
  for (const name of REQUIRED_FILES) {
    fileContents[name] = await readFile(path.join(distDir, name), 'utf8')
  }
  return verifyBundleFiles({ fileContents, target })
}

export async function verifyCrxContents({
  crxBytes,
  target,
  expectedExtensionId,
  expectedVersion,
}) {
  const verified = verifyCrx3Signature(crxBytes)
  if (expectedExtensionId && verified.extensionId !== expectedExtensionId) {
    throw new Error(
      `CRX3 extensionId mismatch: got "${verified.extensionId}", expected "${expectedExtensionId}"`,
    )
  }
  if (expectedVersion && verified.manifestVersion !== expectedVersion) {
    throw new Error(
      `CRX3 manifest version mismatch: got "${verified.manifestVersion}", expected "${expectedVersion}"`,
    )
  }
  const fileContents = {}
  for (const [name, buf] of verified.zipEntries.entries()) {
    fileContents[name] = buf.toString('utf8')
  }
  await verifyBundleFiles({ fileContents, target })
  return verified
}

export function parseCliArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dist' && argv[i + 1]) args.distDir = path.resolve(argv[++i])
    else if (argv[i] === '--target' && argv[i + 1]) args.target = argv[++i]
  }
  return args
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const parsed = parseCliArgs(process.argv.slice(2))
  await verifySidecarBundle(parsed)
}
