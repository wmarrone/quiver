import console from 'node:console'
import crypto from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { buildDeterministicZip, buildUpdatesXml, signCrx3 } from './crx3.mjs'
import { loadTsModule } from './load-ts.mjs'
import { verifyCrxContents, verifySidecarBundle } from './verify-bundle.mjs'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const SIDECAR_ROOT = path.resolve(__dirname, '..')
const BUNDLE_FILES = ['manifest.json', 'content.js', 'main.js', 'worker.js']

/**
 * @param {{ distDir?: string; target?: string; keyFile: string; outputDir?: string }} opts
 */
export async function packageCrx({ distDir, target, keyFile, outputDir }) {
  const targetsMod = await loadTsModule(path.join(SIDECAR_ROOT, 'src/targets.ts'))
  const resolvedDist = distDir ?? path.join(SIDECAR_ROOT, 'dist')
  const resolvedOut = outputDir ?? resolvedDist
  const resolvedTarget = target ?? targetsMod.resolveSidecarTarget(process.env)

  if (resolvedTarget !== 'test' && resolvedTarget !== 'prod') {
    throw new Error(`CRX3 packaging supports "test" or "prod" only (refused "${resolvedTarget}")`)
  }
  if (!keyFile || keyFile.trim().length === 0) {
    throw new Error('Missing required --key-file <path> for CRX3 packaging')
  }

  const { manifest } = await verifySidecarBundle({
    distDir: resolvedDist,
    target: resolvedTarget,
  })
  const config = targetsMod.getSidecarTargetConfig(resolvedTarget)
  if (!config.crxBaseUrl || !config.updateUrl) {
    throw new Error(`Target "${resolvedTarget}" has no configured crxBaseUrl or updateUrl`)
  }

  const entries = []
  for (const name of BUNDLE_FILES) {
    const data = await readFile(path.join(resolvedDist, name))
    entries.push({ name, data })
  }

  const zipBytes = buildDeterministicZip(entries)
  const privateKeyPem = await readFile(keyFile, 'utf8')
  const { crxBytes, extensionId } = signCrx3(zipBytes, privateKeyPem)

  await verifyCrxContents({
    crxBytes,
    target: resolvedTarget,
    expectedExtensionId: extensionId,
    expectedVersion: manifest.version,
  })

  const crxFilename = `bolt-${manifest.version}.crx`
  const crxSha256 = crypto.createHash('sha256').update(crxBytes).digest('hex')
  const codebaseUrl = `${config.crxBaseUrl}/${crxFilename}`
  const updatesXml = buildUpdatesXml({
    extensionId,
    codebaseUrl,
    version: manifest.version,
  })

  await writeFile(path.join(resolvedOut, crxFilename), crxBytes)
  await writeFile(
    path.join(resolvedOut, `${crxFilename}.sha256`),
    `${crxSha256}  ${crxFilename}\n`,
    'utf8',
  )
  await writeFile(path.join(resolvedOut, 'updates.xml'), updatesXml, 'utf8')

  return {
    target: resolvedTarget,
    extensionId,
    version: manifest.version,
    crxFilename,
    codebaseUrl,
    updatesUrl: config.updateUrl,
    crxSha256,
    bytes: crxBytes.length,
  }
}

export function parseCliArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--key-file' && argv[i + 1]) args.keyFile = path.resolve(argv[++i])
    else if (argv[i] === '--dist' && argv[i + 1]) args.distDir = path.resolve(argv[++i])
    else if (argv[i] === '--target' && argv[i + 1]) args.target = argv[++i]
    else if (argv[i] === '--out' && argv[i + 1]) args.outputDir = path.resolve(argv[++i])
  }
  return args
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const summary = await packageCrx(parseCliArgs(process.argv.slice(2)))
  console.log(JSON.stringify(summary))
}
