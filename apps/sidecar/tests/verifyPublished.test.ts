// @vitest-environment node
import crypto from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { buildDeterministicZip, buildUpdatesXml, signCrx3 } from '../scripts/crx3.mjs'
import { verifyPublishedChannel } from '../scripts/verify-published.mjs'

function makeSignedArtifact(version = '2026.11.30.1') {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  const zip = buildDeterministicZip([
    { name: 'manifest.json', data: Buffer.from(JSON.stringify({ manifest_version: 3, version })) },
    { name: 'worker.js', data: Buffer.from('(() => {})();') },
  ])
  const { crxBytes, extensionId } = signCrx3(zip, pem)
  const crxSha256 = crypto.createHash('sha256').update(crxBytes).digest('hex')
  const crxUrl = `https://app.arrowaud.io/bolt/bolt-${version}.crx`
  const updatesUrl = 'https://app.arrowaud.io/bolt/updates.xml'
  const xml = buildUpdatesXml({ extensionId, codebaseUrl: crxUrl, version })
  return { crxBytes, extensionId, crxSha256, crxUrl, updatesUrl, xml, version }
}

function mockResponse(status: number, body: string | Buffer, contentType: string): Response {
  const raw = typeof body === 'string' ? Buffer.from(body, 'utf8') : body
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers({ 'content-type': contentType }),
    text: async () => raw.toString('utf8'),
    arrayBuffer: async () => raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
  } as unknown as Response
}

describe('verify-published.mjs post-deploy smoke gate (QVR-243-AC2c, BH243P-3, Bob #1)', () => {
  it('passes when updates.xml and CRX3 bytes match expected extensionId, version, signature, and SHA-256', async () => {
    const art = makeSignedArtifact()
    const fetchImpl = async (url: string | URL) => {
      const target = String(url)
      if (target === art.updatesUrl) return mockResponse(200, art.xml, 'application/xml')
      if (target === art.crxUrl)
        return mockResponse(200, art.crxBytes, 'application/x-chrome-extension')
      return mockResponse(404, 'not found', 'text/plain')
    }

    const result = await verifyPublishedChannel({
      updatesUrl: art.updatesUrl,
      expectedExtensionId: art.extensionId,
      expectedVersion: art.version,
      expectedCrxUrl: art.crxUrl,
      expectedCrxSha256: art.crxSha256,
      fetchImpl: fetchImpl as typeof fetch,
    })

    expect(result).toEqual({
      extensionId: art.extensionId,
      version: art.version,
      crxSha256: art.crxSha256,
      bytes: art.crxBytes.length,
    })
  })

  it('fails closed when CloudFront SPA fallback returns HTTP 200 HTML for updates.xml or .crx', async () => {
    const art = makeSignedArtifact()
    const htmlFallback = '<!doctype html><html><body>SPA index</body></html>'

    // updates.xml returns 200 HTML
    await expect(
      verifyPublishedChannel({
        updatesUrl: art.updatesUrl,
        expectedExtensionId: art.extensionId,
        expectedVersion: art.version,
        expectedCrxUrl: art.crxUrl,
        expectedCrxSha256: art.crxSha256,
        fetchImpl: (async () =>
          mockResponse(200, htmlFallback, 'text/html; charset=utf-8')) as typeof fetch,
      }),
    ).rejects.toThrow(/Content-Type/)

    // updates.xml returns 200 HTML masquerading with application/xml Content-Type
    await expect(
      verifyPublishedChannel({
        updatesUrl: art.updatesUrl,
        expectedExtensionId: art.extensionId,
        expectedVersion: art.version,
        expectedCrxUrl: art.crxUrl,
        expectedCrxSha256: art.crxSha256,
        fetchImpl: (async () => mockResponse(200, htmlFallback, 'application/xml')) as typeof fetch,
      }),
    ).rejects.toThrow(/HTML document/)

    // .crx returns 200 HTML fallback
    await expect(
      verifyPublishedChannel({
        updatesUrl: art.updatesUrl,
        expectedExtensionId: art.extensionId,
        expectedVersion: art.version,
        expectedCrxUrl: art.crxUrl,
        expectedCrxSha256: art.crxSha256,
        fetchImpl: (async (url: string | URL) =>
          String(url) === art.updatesUrl
            ? mockResponse(200, art.xml, 'application/xml')
            : mockResponse(200, htmlFallback, 'text/html')) as typeof fetch,
      }),
    ).rejects.toThrow(/CRX3 magic "Cr24"/)
  })

  it('fails on mismatched appid, mismatched version, or a 1-byte CRX tamper', async () => {
    const art = makeSignedArtifact()
    const cleanFetch = (async (url: string | URL) =>
      String(url) === art.updatesUrl
        ? mockResponse(200, art.xml, 'application/xml')
        : mockResponse(200, art.crxBytes, 'application/x-chrome-extension')) as typeof fetch

    await expect(
      verifyPublishedChannel({
        updatesUrl: art.updatesUrl,
        expectedExtensionId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        expectedVersion: art.version,
        expectedCrxUrl: art.crxUrl,
        expectedCrxSha256: art.crxSha256,
        fetchImpl: cleanFetch,
      }),
    ).rejects.toThrow(/appid/)

    await expect(
      verifyPublishedChannel({
        updatesUrl: art.updatesUrl,
        expectedExtensionId: art.extensionId,
        expectedVersion: '2026.11.30.2',
        expectedCrxUrl: art.crxUrl,
        expectedCrxSha256: art.crxSha256,
        fetchImpl: cleanFetch,
      }),
    ).rejects.toThrow(/version/)

    // 1-byte tamper in CRX body
    const tampered = Buffer.from(art.crxBytes)
    tampered[tampered.length - 1] ^= 0x01
    await expect(
      verifyPublishedChannel({
        updatesUrl: art.updatesUrl,
        expectedExtensionId: art.extensionId,
        expectedVersion: art.version,
        expectedCrxUrl: art.crxUrl,
        expectedCrxSha256: art.crxSha256,
        fetchImpl: (async (url: string | URL) =>
          String(url) === art.updatesUrl
            ? mockResponse(200, art.xml, 'application/xml')
            : mockResponse(200, tampered, 'application/x-chrome-extension')) as typeof fetch,
      }),
    ).rejects.toThrow()

    // Non-HTTPS URL rejected
    await expect(
      verifyPublishedChannel({
        updatesUrl: 'http://app.arrowaud.io/bolt/updates.xml',
        expectedExtensionId: art.extensionId,
        expectedVersion: art.version,
        expectedCrxUrl: art.crxUrl,
        expectedCrxSha256: art.crxSha256,
        fetchImpl: cleanFetch,
      }),
    ).rejects.toThrow(/https:\/\//)

    // Non-200 updates.xml and non-200 .crx rejected
    await expect(
      verifyPublishedChannel({
        updatesUrl: art.updatesUrl,
        expectedExtensionId: art.extensionId,
        expectedVersion: art.version,
        expectedCrxUrl: art.crxUrl,
        expectedCrxSha256: art.crxSha256,
        fetchImpl: (async () => mockResponse(503, 'err', 'text/plain')) as typeof fetch,
      }),
    ).rejects.toThrow(/HTTP 503/)

    await expect(
      verifyPublishedChannel({
        updatesUrl: art.updatesUrl,
        expectedExtensionId: art.extensionId,
        expectedVersion: art.version,
        expectedCrxUrl: art.crxUrl,
        expectedCrxSha256: art.crxSha256,
        fetchImpl: (async (url: string | URL) =>
          String(url) === art.updatesUrl
            ? mockResponse(200, art.xml, 'application/xml')
            : mockResponse(404, 'missing', 'text/plain')) as typeof fetch,
      }),
    ).rejects.toThrow(/HTTP 404/)

    // Codebase URL mismatch & SHA-256 mismatch
    await expect(
      verifyPublishedChannel({
        updatesUrl: art.updatesUrl,
        expectedExtensionId: art.extensionId,
        expectedVersion: art.version,
        expectedCrxUrl: 'https://app.arrowaud.io/bolt/bolt-other.crx',
        expectedCrxSha256: art.crxSha256,
        fetchImpl: cleanFetch,
      }),
    ).rejects.toThrow(/codebase/)

    await expect(
      verifyPublishedChannel({
        updatesUrl: art.updatesUrl,
        expectedExtensionId: art.extensionId,
        expectedVersion: art.version,
        expectedCrxUrl: art.crxUrl,
        expectedCrxSha256: '0'.repeat(64),
        fetchImpl: cleanFetch,
      }),
    ).rejects.toThrow(/SHA-256/)

    // CRX signed with a different key or different manifest version than updates.xml
    const otherArt = makeSignedArtifact('2026.11.30.9')
    await expect(
      verifyPublishedChannel({
        updatesUrl: art.updatesUrl,
        expectedExtensionId: art.extensionId,
        expectedVersion: art.version,
        expectedCrxUrl: art.crxUrl,
        expectedCrxSha256: art.crxSha256,
        fetchImpl: (async (url: string | URL) =>
          String(url) === art.updatesUrl
            ? mockResponse(200, art.xml, 'application/xml')
            : mockResponse(
                200,
                otherArt.crxBytes,
                'application/x-chrome-extension',
              )) as typeof fetch,
      }),
    ).rejects.toThrow(/extensionId/)

    const { parseCliArgs } = await import('../scripts/verify-published.mjs')
    expect(
      parseCliArgs([
        '--updates-url',
        art.updatesUrl,
        '--expected-extension-id',
        art.extensionId,
        '--expected-version',
        art.version,
        '--expected-crx-url',
        art.crxUrl,
        '--expected-sha256',
        art.crxSha256,
      ]),
    ).toEqual({
      updatesUrl: art.updatesUrl,
      expectedExtensionId: art.extensionId,
      expectedVersion: art.version,
      expectedCrxUrl: art.crxUrl,
      expectedCrxSha256: art.crxSha256,
    })
  })
})
