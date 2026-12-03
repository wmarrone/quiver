// @vitest-environment node
import crypto from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildSidecar } from '../esbuild.config.mjs'
import {
  buildDeterministicZip,
  buildUpdatesXml,
  parseUpdatesXml,
  signCrx3,
  verifyCrx3Signature,
} from '../scripts/crx3.mjs'
import { packageCrx } from '../scripts/package-crx.mjs'
import { isValidChromeManifestVersion, resolveSidecarVersion } from '../src/version.js'

const tempDirs: string[] = []
const PRIVATE_KEY_MARKER = `${'PRIVATE'} ${'KEY'}`

function makeTempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'quiver-sidecar-crx-'))
  tempDirs.push(dir)
  return dir
}

function generateRsaPem(modulusLength = 2048): string {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength })
  return privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('CRX3 deterministic packaging & signing (QVR-243-AC2a)', () => {
  it('produces byte-identical ZIP and CRX3 artifacts with consistent updates.xml across test and prod', async () => {
    const keyDir = makeTempDir()
    const keyAPath = path.join(keyDir, 'key-a.pem')
    const keyBPath = path.join(keyDir, 'key-b.pem')
    writeFileSync(keyAPath, generateRsaPem(2048), { mode: 0o600 })
    writeFileSync(keyBPath, generateRsaPem(2048), { mode: 0o600 })

    // Package test twice with identical commit count -> byte-identical CRX3
    const testDir1 = makeTempDir()
    const testDir2 = makeTempDir()
    await buildSidecar({
      env: { SIDECAR_TARGET: 'test', SIDECAR_COMMIT_COUNT: '1764' },
      outdir: testDir1,
      logLevel: 'silent',
    })
    await buildSidecar({
      env: { SIDECAR_TARGET: 'test', SIDECAR_COMMIT_COUNT: '1764' },
      outdir: testDir2,
      logLevel: 'silent',
    })

    const res1 = await packageCrx({ distDir: testDir1, target: 'test', keyFile: keyAPath })
    const res2 = await packageCrx({ distDir: testDir2, target: 'test', keyFile: keyAPath })

    expect(res1.version).toBe('0.0.0.1764')
    expect(res1.updatesUrl).toBe('https://app.arwaud.com/bolt/updates.xml')
    expect(res1.extensionId).toMatch(/^[a-p]{32}$/)
    expect(res1.extensionId).toBe(res2.extensionId)
    expect(res1.crxSha256).toBe(res2.crxSha256)
    expect(readFileSync(path.join(testDir1, res1.crxFilename))).toEqual(
      readFileSync(path.join(testDir2, res2.crxFilename)),
    )

    // Cross-file consistency for test
    const testCrxBytes = readFileSync(path.join(testDir1, res1.crxFilename))
    const verifiedTest = verifyCrx3Signature(testCrxBytes)
    expect(verifiedTest.extensionId).toBe(res1.extensionId)
    expect(verifiedTest.manifestVersion).toBe('0.0.0.1764')
    expect(verifiedTest.manifest.update_url).toBe('https://app.arwaud.com/bolt/updates.xml')

    const parsedTestXml = parseUpdatesXml(readFileSync(path.join(testDir1, 'updates.xml'), 'utf8'))
    expect(parsedTestXml).toEqual({
      appid: res1.extensionId,
      codebase: 'https://app.arwaud.com/bolt/bolt-0.0.0.1764.crx',
      version: '0.0.0.1764',
    })

    // Package prod with distinct key -> distinct extensionId, stripped calver version
    const prodDir = makeTempDir()
    await buildSidecar({
      env: { SIDECAR_TARGET: 'prod', SIDECAR_VERSION: 'v2026.04.09.1' },
      outdir: prodDir,
      logLevel: 'silent',
    })
    const prodRes = await packageCrx({ distDir: prodDir, target: 'prod', keyFile: keyBPath })
    expect(prodRes.version).toBe('2026.4.9.1')
    expect(prodRes.updatesUrl).toBe('https://app.arrowaud.io/bolt/updates.xml')
    expect(prodRes.extensionId).not.toBe(res1.extensionId)

    const prodCrxBytes = readFileSync(path.join(prodDir, prodRes.crxFilename))
    const verifiedProd = verifyCrx3Signature(prodCrxBytes)
    expect(verifiedProd.manifestVersion).toBe('2026.4.9.1')
    expect(verifiedProd.manifest.update_url).toBe('https://app.arrowaud.io/bolt/updates.xml')

    const parsedProdXml = parseUpdatesXml(readFileSync(path.join(prodDir, 'updates.xml'), 'utf8'))
    expect(parsedProdXml).toEqual({
      appid: prodRes.extensionId,
      codebase: 'https://app.arrowaud.io/bolt/bolt-2026.4.9.1.crx',
      version: '2026.4.9.1',
    })

    // Zero private key bytes leaked anywhere in CRX or dist
    expect(testCrxBytes.toString('latin1')).not.toContain(PRIVATE_KEY_MARKER)
    expect(prodCrxBytes.toString('latin1')).not.toContain(PRIVATE_KEY_MARKER)
    expect(readFileSync(path.join(prodDir, 'updates.xml'), 'utf8')).not.toContain(
      PRIVATE_KEY_MARKER,
    )

    // Refuses dev packaging and missing keyFile
    await expect(
      packageCrx({ distDir: prodDir, target: 'dev', keyFile: keyBPath }),
    ).rejects.toThrow(/refused "dev"/)
    await expect(packageCrx({ distDir: prodDir, target: 'prod', keyFile: '' })).rejects.toThrow(
      /Missing required --key-file/,
    )

    // Supports explicit outputDir separate from distDir
    const outDir = makeTempDir()
    const sepRes = await packageCrx({
      distDir: prodDir,
      outputDir: outDir,
      target: 'prod',
      keyFile: keyBPath,
    })
    expect(readFileSync(path.join(outDir, sepRes.crxFilename))).toEqual(prodCrxBytes)
  })

  it('rejects tampered CRX3 signatures, invalid headers/keys, bad ZIP entries, and malformed XML', async () => {
    const { extractZipEntries } = await import('../scripts/crx3.mjs')
    const { verifyCrxContents } = await import('../scripts/verify-bundle.mjs')
    const pem = generateRsaPem(2048)
    const zip = buildDeterministicZip([
      { name: 'manifest.json', data: Buffer.from(JSON.stringify({ version: '1.0.0.1' })) },
      { name: 'a.txt', data: Buffer.from('hello') },
    ])
    const { crxBytes, extensionId } = signCrx3(zip, pem)
    expect(verifyCrx3Signature(crxBytes).manifestVersion).toBe('1.0.0.1')
    expect(extractZipEntries(zip).get('a.txt')?.toString('utf8')).toBe('hello')

    // Tampered CRX3 signature
    const tampered = Buffer.from(crxBytes)
    tampered[tampered.length - 1] ^= 0xff
    expect(() => verifyCrx3Signature(tampered)).toThrow()

    // Bad CRX3 magic, version, header length
    expect(() => verifyCrx3Signature(Buffer.from('NOPE000000000000'))).toThrow(/Cr24/)
    const badVer = Buffer.from(crxBytes)
    badVer.writeUInt32LE(2, 4)
    expect(() => verifyCrx3Signature(badVer)).toThrow(/Unsupported CRX version/)
    const badHdr = Buffer.from(crxBytes)
    badHdr.writeUInt32LE(0, 8)
    expect(() => verifyCrx3Signature(badHdr)).toThrow(/Invalid CRX3 header length/)

    // Non-RSA key rejected
    const { privateKey: edKey } = crypto.generateKeyPairSync('ed25519')
    const edPem = edKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    expect(() => signCrx3(zip, edPem)).toThrow(/requires an RSA key/)

    // CRX without manifest.json rejected
    const noManifestZip = buildDeterministicZip([{ name: 'worker.js', data: Buffer.from('1') }])
    expect(() => verifyCrx3Signature(signCrx3(noManifestZip, pem).crxBytes)).toThrow(
      /missing manifest\.json/,
    )

    // verifyCrxContents mismatches
    await expect(
      verifyCrxContents({
        crxBytes,
        target: 'prod',
        expectedExtensionId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        expectedVersion: '1.0.0.1',
      }),
    ).rejects.toThrow(/extensionId mismatch/)
    await expect(
      verifyCrxContents({
        crxBytes,
        target: 'prod',
        expectedExtensionId: extensionId,
        expectedVersion: '9.9.9.9',
      }),
    ).rejects.toThrow(/manifest version mismatch/)

    // Invalid ZIP entry names, duplicates, and corrupt ZIP extraction
    expect(() => buildDeterministicZip([{ name: '../escape.js', data: Buffer.from('x') }])).toThrow(
      /Invalid ZIP entry path/,
    )
    expect(() =>
      buildDeterministicZip([
        { name: 'a.js', data: Buffer.from('1') },
        { name: 'a.js', data: Buffer.from('2') },
      ]),
    ).toThrow(/Duplicate ZIP entry/)
    expect(() => extractZipEntries(Buffer.from('not-a-zip'))).toThrow(
      /missing end-of-central-directory/,
    )

    // updates.xml validation & parsing failures
    expect(() =>
      buildUpdatesXml({
        extensionId: 'invalid',
        codebaseUrl: 'https://app.arrowaud.io/bolt/x.crx',
        version: '1.0.0.1',
      }),
    ).toThrow(/Invalid Chrome extension ID/)
    expect(() =>
      buildUpdatesXml({
        extensionId,
        codebaseUrl: 'http://app.arrowaud.io/bolt/x.crx',
        version: '1.0.0.1',
      }),
    ).toThrow(/Invalid updates\.xml codebase URL/)
    expect(() =>
      buildUpdatesXml({
        extensionId,
        codebaseUrl: 'https://app.arrowaud.io/bolt/x.crx',
        version: 'bad',
      }),
    ).toThrow(/Invalid updates\.xml version/)
    expect(() => parseUpdatesXml('')).toThrow(/empty/)
    expect(() => parseUpdatesXml('<other />')).toThrow(/<gupdate>/)
    expect(() => parseUpdatesXml('<gupdate protocol="1.0"></gupdate>')).toThrow(/xmlns/)
    expect(() =>
      parseUpdatesXml(
        '<gupdate xmlns="http://www.google.com/update2/response" protocol="2.0"></gupdate>',
      ),
    ).toThrow(/<app>/)
    expect(() =>
      parseUpdatesXml(
        `<gupdate xmlns="http://www.google.com/update2/response" protocol="2.0"><app appid="${extensionId}"></app></gupdate>`,
      ),
    ).toThrow(/<updatecheck>/)
    expect(() =>
      parseUpdatesXml(
        '<gupdate xmlns="http://www.google.com/update2/response" protocol="2.0"><app appid="bad"><updatecheck codebase="" version="" /></app></gupdate>',
      ),
    ).toThrow(/missing valid appid/)
  })
})

describe('version mapping negative cases & monotonicity (QVR-243-AC2b)', () => {
  it('enforces Chrome MV3 uint16 rules and monotonic test commit counts', async () => {
    expect(resolveSidecarVersion('test', { SIDECAR_COMMIT_COUNT: '1764' }).version).toBe(
      '0.0.0.1764',
    )
    expect(resolveSidecarVersion('test', { SIDECAR_COMMIT_COUNT: '1765' }).version).toBe(
      '0.0.0.1765',
    )
    expect(resolveSidecarVersion('test', { SIDECAR_COMMIT_COUNT: '65535' }).version).toBe(
      '0.0.0.65535',
    )
    expect(resolveSidecarVersion('test', { SIDECAR_COMMIT_COUNT: '65536' }).version).toBe('0.0.1.0')

    // Negative cases
    expect(() =>
      resolveSidecarVersion('prod', { SIDECAR_VERSION: 'v2026.11.24.1-139-g56909403' }),
    ).toThrow(/Invalid prod SIDECAR_VERSION/)
    expect(() => resolveSidecarVersion('prod', { SIDECAR_VERSION: 'v2026.02.31.1' })).toThrow(
      /Out-of-range prod SIDECAR_VERSION/,
    )
    expect(() => resolveSidecarVersion('prod', { SIDECAR_VERSION: 'v2026.04.09.65536' })).toThrow(
      /Out-of-range prod SIDECAR_VERSION/,
    )
    expect(() => resolveSidecarVersion('test', { SIDECAR_COMMIT_COUNT: '0' })).toThrow(
      /Invalid test SIDECAR_COMMIT_COUNT/,
    )
    expect(() => resolveSidecarVersion('test', { SIDECAR_COMMIT_COUNT: '4294967296' })).toThrow(
      /Out-of-range test SIDECAR_COMMIT_COUNT/,
    )

    expect(isValidChromeManifestVersion('')).toBe(false)
    expect(isValidChromeManifestVersion('0.0.0.0')).toBe(false)
    expect(isValidChromeManifestVersion('2026.04.09.1')).toBe(false)
    expect(isValidChromeManifestVersion('65536.0.0.1')).toBe(false)
    expect(isValidChromeManifestVersion('2026.4.9.1')).toBe(true)
    expect(isValidChromeManifestVersion('1.2.3.4.5')).toBe(false)

    // CLI arg parsers match workflow flags
    const { parseCliArgs: parsePkgArgs } = await import('../scripts/package-crx.mjs')
    const { parseCliArgs: parseVerifyArgs } = await import('../scripts/verify-bundle.mjs')
    expect(
      parsePkgArgs(['--key-file', 'k.pem', '--dist', 'dist', '--target', 'prod', '--out', 'out']),
    ).toMatchObject({ target: 'prod' })
    expect(parseVerifyArgs(['--dist', 'dist', '--target', 'test'])).toMatchObject({
      target: 'test',
    })

    // Rejects RSA-1024 keys
    const weakPem = generateRsaPem(1024)
    const zip = buildDeterministicZip([
      { name: 'manifest.json', data: Buffer.from(JSON.stringify({ version: '1.0.0.1' })) },
    ])
    expect(() => signCrx3(zip, weakPem)).toThrow(/at least a 2048-bit RSA key/)
  })
})
