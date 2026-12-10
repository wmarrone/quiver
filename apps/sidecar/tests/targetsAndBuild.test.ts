// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildSidecar } from '../esbuild.config.mjs'
import { buildManifest } from '../src/manifest.js'
import {
  allowedOriginsForTarget,
  buildContentScriptMatches,
  buildHostPermissions,
  getSidecarTargetConfig,
  PROD_SUNO_ORIGIN,
  resolveSidecarTarget,
} from '../src/targets.js'
import { resolveSidecarVersion } from '../src/version.js'

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'quiver-sidecar-build-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('targets, manifest, and multi-channel build (QVR-243-AC1a, QVR-243-AC1b)', () => {
  it('resolves targets fail-closed in CI and defaults to dev locally (QVR-243-AC1b)', () => {
    expect(resolveSidecarTarget({})).toBe('dev')
    expect(resolveSidecarTarget({ SIDECAR_TARGET: 'test' })).toBe('test')
    expect(resolveSidecarTarget({ SIDECAR_TARGET: 'prod' })).toBe('prod')
    expect(() => resolveSidecarTarget({ CI: 'true' })).toThrow(/SIDECAR_TARGET is required in CI/)
    expect(() => resolveSidecarTarget({ GITHUB_ACTIONS: 'true' })).toThrow(
      /SIDECAR_TARGET is required in CI/,
    )
    expect(() => resolveSidecarTarget({ SIDECAR_TARGET: 'staging' })).toThrow(
      /Invalid SIDECAR_TARGET/,
    )
  })

  it('lists sidecar build-target and version variables under @quiver/sidecar#build env in turbo.json (QVR-243-AC1b)', () => {
    const turboPath = path.resolve(process.cwd(), '../../turbo.json')
    const turbo = JSON.parse(readFileSync(turboPath, 'utf8')) as {
      tasks?: Record<string, { env?: string[]; inputs?: string[] }>
    }
    const sidecarBuild = turbo.tasks?.['@quiver/sidecar#build']
    expect(sidecarBuild, 'turbo.json must define @quiver/sidecar#build').toBeDefined()

    const requiredEnv = [
      'SIDECAR_TARGET',
      'SIDECAR_VERSION',
      'SIDECAR_COMMIT_COUNT',
      'SIDECAR_GIT_DESCRIBE',
      'CI',
      'GITHUB_ACTIONS',
    ]
    for (const key of requiredEnv) {
      expect(
        sidecarBuild?.env,
        `@quiver/sidecar#build env must include ${key} for Turbo cache isolation`,
      ).toContain(key)
      expect(
        sidecarBuild?.inputs ?? [],
        `@quiver/sidecar#build inputs must not hold env var ${key}`,
      ).not.toContain(key)
    }
  })

  it('builds self-contained dev, test, and prod bundles with strict channel and path isolation (QVR-243-AC1a)', async () => {
    const devDir = makeTempDir()
    const testDir = makeTempDir()
    const prodDir = makeTempDir()

    await buildSidecar({ env: { SIDECAR_TARGET: 'dev' }, outdir: devDir, logLevel: 'silent' })
    await buildSidecar({
      env: {
        SIDECAR_TARGET: 'test',
        SIDECAR_COMMIT_COUNT: '1764',
        SIDECAR_GIT_DESCRIBE: 'v2026.11.24.1-5-gabc',
      },
      outdir: testDir,
      logLevel: 'silent',
    })
    await buildSidecar({
      env: { SIDECAR_TARGET: 'prod', SIDECAR_VERSION: 'v2026.04.09.1' },
      outdir: prodDir,
      logLevel: 'silent',
    })

    const devManifest = JSON.parse(readFileSync(path.join(devDir, 'manifest.json'), 'utf8'))
    const testManifest = JSON.parse(readFileSync(path.join(testDir, 'manifest.json'), 'utf8'))
    const prodManifest = JSON.parse(readFileSync(path.join(prodDir, 'manifest.json'), 'utf8'))

    // dev
    expect(devManifest.name).toBe('Arrow Care Bolt (Dev)')
    expect(devManifest.version).toBe('0.0.0.1')
    expect(devManifest.permissions).toEqual([])
    expect(devManifest.host_permissions).toEqual(['http://localhost:3000/*'])
    expect(devManifest.update_url).toBeUndefined()
    expect(devManifest.content_scripts[0].matches).toEqual(['http://localhost:5173/bolt/fixture/*'])

    // test (BH243P-5, BH243P2-1, BH243P3-1)
    expect(testManifest.name).toBe('Arrow Care Bolt (Test)')
    expect(testManifest.version).toBe('0.0.0.1764')
    expect(testManifest.version_name).toBe('test-v2026.11.24.1-5-gabc')
    expect(testManifest.permissions).toEqual([])
    expect(testManifest.host_permissions).toEqual(['https://api.arwaud.com/*'])
    expect(testManifest.content_scripts[0].matches).toEqual([
      'https://app.arwaud.com/bolt/fixture/*',
    ])
    expect(testManifest.content_scripts[1].matches).toEqual([
      'https://app.arwaud.com/bolt/fixture/*',
    ])
    expect(testManifest.update_url).toBe('https://app.arwaud.com/bolt/updates.xml')
    expect(testManifest.externally_connectable).toBeUndefined()
    expect(testManifest.key).toBeUndefined()

    // prod
    expect(prodManifest.name).toBe('Arrow Care Bolt')
    expect(prodManifest.version).toBe('2026.4.9.1')
    expect(prodManifest.version_name).toBe('v2026.04.09.1')
    expect(prodManifest.permissions).toEqual([])
    expect(prodManifest.host_permissions).toEqual([
      'https://app.suno.tech/*',
      'https://api.arrowaud.io/*',
    ])
    expect(prodManifest.content_scripts[0].matches).toEqual(['https://app.suno.tech/*'])
    expect(prodManifest.update_url).toBe('https://app.arrowaud.io/bolt/updates.xml')

    // Zero cross-channel leakage across emitted JS
    for (const file of ['content.js', 'main.js', 'worker.js', 'manifest.json']) {
      const testText = readFileSync(path.join(testDir, file), 'utf8')
      expect(testText).not.toContain('app.suno.tech')
      expect(testText).not.toContain('arrowaud.io')
      expect(testText).not.toContain('localhost')
      expect(testText).not.toContain('http://')

      const prodText = readFileSync(path.join(prodDir, file), 'utf8')
      expect(prodText).not.toContain('arwaud.com')
      expect(prodText).not.toContain('localhost')
      expect(prodText).not.toContain('127.0.0.1')
      expect(prodText).not.toContain('http://')
      expect(prodText).not.toContain('/bolt/fixture/')
    }

    // BH243P2-1: PROD_SUNO_ORIGIN owned directly in targets.ts
    expect(PROD_SUNO_ORIGIN).toBe('https://app.suno.tech')
    expect(
      buildHostPermissions('https://nonprod.suno.example', '', 'https://api.arwaud.com'),
    ).toEqual(['https://nonprod.suno.example/*', 'https://api.arwaud.com/*'])
    expect(buildContentScriptMatches('https://app.suno.tech', '')).toEqual([
      'https://app.suno.tech/*',
    ])
    expect(allowedOriginsForTarget(getSidecarTargetConfig('test'))).toEqual(
      new Set(['https://app.arwaud.com', 'https://api.arwaud.com']),
    )

    for (const target of ['dev', 'test', 'prod'] as const) {
      const cfg = getSidecarTargetConfig(target)
      expect(new URL(cfg.signInUrl).origin).toBe(cfg.webOrigin)
    }

    // Direct buildManifest coverage for all 3 targets
    const builtDev = buildManifest(getSidecarTargetConfig('dev'), resolveSidecarVersion('dev', {}))
    expect(builtDev.update_url).toBeUndefined()
    expect(builtDev.host_permissions).toEqual(['http://localhost:3000/*'])

    const builtTest = buildManifest(
      getSidecarTargetConfig('test'),
      resolveSidecarVersion('test', { SIDECAR_COMMIT_COUNT: '10', SIDECAR_GIT_DESCRIBE: 'sha1' }),
    )
    expect(builtTest.update_url).toBe('https://app.arwaud.com/bolt/updates.xml')
    expect(builtTest.version_name).toBe('test-sha1')

    const builtProd = buildManifest(
      getSidecarTargetConfig('prod'),
      resolveSidecarVersion('prod', { SIDECAR_VERSION: 'v2026.11.30.2' }),
    )
    expect(builtProd.update_url).toBe('https://app.arrowaud.io/bolt/updates.xml')
    expect(builtProd.version).toBe('2026.11.30.2')

    expect(() =>
      buildManifest(getSidecarTargetConfig('dev'), { version: '0.0.0.0', versionName: 'bad' }),
    ).toThrow(/Invalid Chrome MV3 manifest version/)
    expect(resolveSidecarVersion('test', { SIDECAR_COMMIT_COUNT: '5' })).toEqual({
      version: '0.0.0.5',
      versionName: 'test-5',
    })
    expect(() => resolveSidecarVersion('prod', {})).toThrow(/Invalid prod SIDECAR_VERSION/)
    expect(() => resolveSidecarVersion('prod', { SIDECAR_VERSION: 'v1999.01.01.1' })).toThrow(
      /Out-of-range prod SIDECAR_VERSION/,
    )
    expect(() => resolveSidecarVersion('prod', { SIDECAR_VERSION: 'v2026.04.09.0' })).toThrow(
      /Out-of-range prod SIDECAR_VERSION/,
    )
    expect(() => resolveSidecarVersion('test', {})).toThrow(/Invalid test SIDECAR_COMMIT_COUNT/)
  })
})
