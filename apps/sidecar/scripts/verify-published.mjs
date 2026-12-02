import { Buffer } from 'node:buffer'
import console from 'node:console'
import crypto from 'node:crypto'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { parseUpdatesXml, verifyCrx3Signature } from './crx3.mjs'

const __filename = fileURLToPath(import.meta.url)

function assertHttpsUrl(rawUrl, label) {
  const parsed = new URL(rawUrl)
  if (parsed.protocol !== 'https:') {
    throw new Error(`${label} must use https://, got "${rawUrl}"`)
  }
}

export async function verifyPublishedChannel({
  updatesUrl,
  expectedExtensionId,
  expectedVersion,
  expectedCrxUrl,
  expectedCrxSha256,
  fetchImpl = globalThis.fetch,
}) {
  assertHttpsUrl(updatesUrl, 'updatesUrl')
  assertHttpsUrl(expectedCrxUrl, 'expectedCrxUrl')

  const xmlRes = await fetchImpl(updatesUrl, { cache: 'no-store' })
  if (xmlRes.status !== 200) {
    throw new Error(`Published updates.xml returned HTTP ${xmlRes.status}`)
  }
  const contentType = (xmlRes.headers.get('content-type') ?? '').toLowerCase()
  if (!contentType.includes('xml') || contentType.includes('html')) {
    throw new Error(`Published updates.xml has unexpected Content-Type "${contentType}"`)
  }

  const parsedXml = parseUpdatesXml(await xmlRes.text())
  if (parsedXml.appid !== expectedExtensionId) {
    throw new Error(
      `Published updates.xml appid "${parsedXml.appid}" !== expected "${expectedExtensionId}"`,
    )
  }
  if (parsedXml.version !== expectedVersion) {
    throw new Error(
      `Published updates.xml version "${parsedXml.version}" !== expected "${expectedVersion}"`,
    )
  }
  if (parsedXml.codebase !== expectedCrxUrl) {
    throw new Error(
      `Published updates.xml codebase "${parsedXml.codebase}" !== expected "${expectedCrxUrl}"`,
    )
  }

  const crxRes = await fetchImpl(parsedXml.codebase, { cache: 'no-store' })
  if (crxRes.status !== 200) {
    throw new Error(`Published CRX returned HTTP ${crxRes.status}`)
  }
  const crxBytes = Buffer.from(await crxRes.arrayBuffer())
  if (crxBytes.length < 12 || crxBytes.subarray(0, 4).toString('ascii') !== 'Cr24') {
    throw new Error(
      'Published CRX body does not start with CRX3 magic "Cr24" (possible HTML fallback)',
    )
  }

  const verified = verifyCrx3Signature(crxBytes)
  if (verified.extensionId !== expectedExtensionId) {
    throw new Error(
      `Published CRX extensionId "${verified.extensionId}" !== expected "${expectedExtensionId}"`,
    )
  }
  if (verified.manifestVersion !== expectedVersion) {
    throw new Error(
      `Published CRX manifest version "${verified.manifestVersion}" !== expected "${expectedVersion}"`,
    )
  }

  const actualSha256 = crypto.createHash('sha256').update(crxBytes).digest('hex')
  if (actualSha256 !== expectedCrxSha256.toLowerCase()) {
    throw new Error(
      `Published CRX SHA-256 "${actualSha256}" !== expected "${expectedCrxSha256.toLowerCase()}"`,
    )
  }

  return {
    extensionId: verified.extensionId,
    version: verified.manifestVersion,
    crxSha256: actualSha256,
    bytes: crxBytes.length,
  }
}

export function parseCliArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--updates-url' && argv[i + 1]) args.updatesUrl = argv[++i]
    else if (argv[i] === '--expected-extension-id' && argv[i + 1])
      args.expectedExtensionId = argv[++i]
    else if (argv[i] === '--expected-version' && argv[i + 1]) args.expectedVersion = argv[++i]
    else if (argv[i] === '--expected-crx-url' && argv[i + 1]) args.expectedCrxUrl = argv[++i]
    else if (argv[i] === '--expected-sha256' && argv[i + 1]) args.expectedCrxSha256 = argv[++i]
  }
  return args
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const result = await verifyPublishedChannel(parseCliArgs(process.argv.slice(2)))
  console.log(JSON.stringify(result))
}
