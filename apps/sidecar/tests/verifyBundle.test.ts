// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildSidecar } from '../esbuild.config.mjs'
import { verifyBundleFiles, verifySidecarBundle } from '../scripts/verify-bundle.mjs'

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'quiver-sidecar-verify-'))
  tempDirs.push(dir)
  return dir
}

function readBundleFiles(dir: string): Record<string, string> {
  return {
    'manifest.json': readFileSync(path.join(dir, 'manifest.json'), 'utf8'),
    'content.js': readFileSync(path.join(dir, 'content.js'), 'utf8'),
    'main.js': readFileSync(path.join(dir, 'main.js'), 'utf8'),
    'worker.js': readFileSync(path.join(dir, 'worker.js'), 'utf8'),
  }
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('verify-bundle.mjs security & channel-isolation gate (QVR-243-AC1c)', () => {
  it('passes clean dev, test, and prod bundles', async () => {
    const devDir = makeTempDir()
    const testDir = makeTempDir()
    const prodDir = makeTempDir()

    await buildSidecar({ env: { SIDECAR_TARGET: 'dev' }, outdir: devDir, logLevel: 'silent' })
    await buildSidecar({
      env: { SIDECAR_TARGET: 'test', SIDECAR_COMMIT_COUNT: '1764' },
      outdir: testDir,
      logLevel: 'silent',
    })
    await buildSidecar({
      env: { SIDECAR_TARGET: 'prod', SIDECAR_VERSION: 'v2026.11.30.1' },
      outdir: prodDir,
      logLevel: 'silent',
    })

    await expect(verifySidecarBundle({ distDir: devDir, target: 'dev' })).resolves.toMatchObject({
      target: 'dev',
    })
    await expect(verifySidecarBundle({ distDir: testDir, target: 'test' })).resolves.toMatchObject({
      target: 'test',
    })
    await expect(verifySidecarBundle({ distDir: prodDir, target: 'prod' })).resolves.toMatchObject({
      target: 'prod',
    })
  })

  it('rejects every forbidden cross-channel leak, permission widening, and boundary violation', async () => {
    const testDir = makeTempDir()
    const prodDir = makeTempDir()
    await buildSidecar({
      env: { SIDECAR_TARGET: 'test', SIDECAR_COMMIT_COUNT: '1764' },
      outdir: testDir,
      logLevel: 'silent',
    })
    await buildSidecar({
      env: { SIDECAR_TARGET: 'prod', SIDECAR_VERSION: 'v2026.11.30.1' },
      outdir: prodDir,
      logLevel: 'silent',
    })

    const cleanTest = readBundleFiles(testDir)
    const cleanProd = readBundleFiles(prodDir)

    // BH243P-5: live Suno leaked into test
    await expect(
      verifyBundleFiles({
        target: 'test',
        fileContents: {
          ...cleanTest,
          'content.js': `${cleanTest['content.js']}\n"https://app.suno.tech"`,
        },
      }),
    ).rejects.toThrow(/forbidden token/)

    // BH243P-5: test/dev/fixture origin leaked into prod
    await expect(
      verifyBundleFiles({
        target: 'prod',
        fileContents: {
          ...cleanProd,
          'worker.js': `${cleanProd['worker.js']}\n"https://api.arwaud.com"`,
        },
      }),
    ).rejects.toThrow(/forbidden token/)

    // localhost / http:// leaked into prod
    await expect(
      verifyBundleFiles({
        target: 'prod',
        fileContents: {
          ...cleanProd,
          'content.js': `${cleanProd['content.js']}\n"http://localhost:3000"`,
        },
      }),
    ).rejects.toThrow(/forbidden token/)

    // BH243P3-1: test host_permissions widening to include fixture host
    const widenedHostManifest = JSON.parse(cleanTest['manifest.json'])
    widenedHostManifest.host_permissions = ['https://app.arwaud.com/*', 'https://api.arwaud.com/*']
    await expect(
      verifyBundleFiles({
        target: 'test',
        fileContents: { ...cleanTest, 'manifest.json': JSON.stringify(widenedHostManifest) },
      }),
    ).rejects.toThrow(/host_permissions/)

    // BH243P2-1: test content_scripts.matches widening from /bolt/fixture/* to /*
    const widenedMatchManifest = JSON.parse(cleanTest['manifest.json'])
    widenedMatchManifest.content_scripts[0].matches = ['https://app.arwaud.com/*']
    await expect(
      verifyBundleFiles({
        target: 'test',
        fileContents: { ...cleanTest, 'manifest.json': JSON.stringify(widenedMatchManifest) },
      }),
    ).rejects.toThrow(/content_scripts\[0\]\.matches/)

    // Non-empty permissions or externally_connectable or all_frames: true
    const badPermManifest = JSON.parse(cleanProd['manifest.json'])
    badPermManifest.permissions = ['cookies']
    badPermManifest.externally_connectable = { matches: ['https://app.suno.tech/*'] }
    badPermManifest.content_scripts[0].all_frames = true
    await expect(
      verifyBundleFiles({
        target: 'prod',
        fileContents: { ...cleanProd, 'manifest.json': JSON.stringify(badPermManifest) },
      }),
    ).rejects.toThrow(/permissions must be \[\]/)

    // Non-GET method in worker.js
    await expect(
      verifyBundleFiles({
        target: 'prod',
        fileContents: { ...cleanProd, 'worker.js': `${cleanProd['worker.js']}\nconst m = "POST";` },
      }),
    ).rejects.toThrow(/non-GET HTTP method/)

    // Unauthorized API route in worker.js
    await expect(
      verifyBundleFiles({
        target: 'prod',
        fileContents: {
          ...cleanProd,
          'worker.js': `${cleanProd['worker.js']}\nconst r = "/api/admin/users";`,
        },
      }),
    ).rejects.toThrow(/unexpected API route/)

    // Forbidden network call in content.js
    await expect(
      verifyBundleFiles({
        target: 'prod',
        fileContents: {
          ...cleanProd,
          'content.js': `${cleanProd['content.js']}\nfetch("https://app.suno.tech");`,
        },
      }),
    ).rejects.toThrow(/forbidden network constructor/)

    // console.* and private key markers
    await expect(
      verifyBundleFiles({
        target: 'prod',
        fileContents: {
          ...cleanProd,
          'content.js': `${cleanProd['content.js']}\nconsole.log("x");`,
        },
      }),
    ).rejects.toThrow(/console\.\*/)

    await expect(
      verifyBundleFiles({
        target: 'prod',
        fileContents: {
          ...cleanProd,
          'worker.js': `${cleanProd['worker.js']}\n// ${'PRIVATE'} ${'KEY'}`,
        },
      }),
    ).rejects.toThrow(/private key marker/)

    // Bundled @quiver/api-client or ZodError
    await expect(
      verifyBundleFiles({
        target: 'prod',
        fileContents: { ...cleanProd, 'worker.js': `${cleanProd['worker.js']}\nclass ZodError {}` },
      }),
    ).rejects.toThrow(/forbidden client\/schema dependency/)

    // Invalid target, missing file, invalid JSON manifest
    await expect(verifyBundleFiles({ target: 'staging', fileContents: cleanProd })).rejects.toThrow(
      /Invalid target/,
    )
    await expect(
      verifyBundleFiles({ target: 'prod', fileContents: { ...cleanProd, 'worker.js': '' } }),
    ).rejects.toThrow(/Missing required bundle file/)
    await expect(
      verifyBundleFiles({
        target: 'prod',
        fileContents: { ...cleanProd, 'manifest.json': '{bad' },
      }),
    ).rejects.toThrow(/invalid JSON/)

    // Manifest invariants: version, name, host_permissions, externally_connectable, key, service_worker, update_url, content_scripts
    const baseManifest = JSON.parse(cleanProd['manifest.json'])
    await expect(
      verifyBundleFiles({
        target: 'prod',
        fileContents: {
          ...cleanProd,
          'manifest.json': JSON.stringify({
            ...baseManifest,
            manifest_version: 2,
            name: 'Wrong',
            version: '0.0.0.0',
            host_permissions: ['https://app.suno.tech/*'],
            externally_connectable: { matches: ['https://app.suno.tech/*'] },
            key: 'MIIBIjAN',
            background: { service_worker: 'other.js' },
            update_url: 'https://app.arrowaud.io/other.xml',
            content_scripts: [],
          }),
        },
      }),
    ).rejects.toThrow(/manifest_version must be 3/)

    await expect(
      verifyBundleFiles({
        target: 'prod',
        fileContents: {
          ...cleanProd,
          'manifest.json': JSON.stringify({
            ...baseManifest,
            content_scripts: [
              {
                matches: ['https://app.suno.tech/sub/*'],
                js: ['wrong.js'],
                world: 'MAIN',
                run_at: 'document_start',
                all_frames: true,
                match_about_blank: true,
              },
              baseManifest.content_scripts[1],
            ],
          }),
        },
      }),
    ).rejects.toThrow(/content_scripts\[0\]/)

    // Unparseable URL and unauthorized origin
    await expect(
      verifyBundleFiles({
        target: 'prod',
        fileContents: {
          ...cleanProd,
          'worker.js': `${cleanProd['worker.js']}\n"https://evil.example/x"`,
        },
      }),
    ).rejects.toThrow(/unauthorized origin/)
    await expect(
      verifyBundleFiles({
        target: 'prod',
        fileContents: {
          ...cleanProd,
          'worker.js': `${cleanProd['worker.js']}\n"https://[invalid"`,
        },
      }),
    ).rejects.toThrow(/unparseable URL/)

    // Missing required worker route
    await expect(
      verifyBundleFiles({
        target: 'prod',
        fileContents: {
          ...cleanProd,
          'worker.js': cleanProd['worker.js'].replaceAll('/auth/session', '/auth/other'),
        },
      }),
    ).rejects.toThrow(/missing required route/)

    // BH245P-1 / Bob #1 / BH245C-3b: enforce strict 4th-route negative checks across dev, test, and prod
    const devDir = makeTempDir()
    await buildSidecar({ env: { SIDECAR_TARGET: 'dev' }, outdir: devDir, logLevel: 'silent' })
    const cleanDev = readBundleFiles(devDir)

    for (const [target, clean] of [
      ['dev', cleanDev],
      ['test', cleanTest],
      ['prod', cleanProd],
    ] as const) {
      await expect(
        verifyBundleFiles({
          target,
          fileContents: {
            ...clean,
            'worker.js': `${clean['worker.js']}\nconst bad = \`/api/cdr/patients/\${slug}/workspace\`;`,
          },
        }),
      ).rejects.toThrow(/unexpected API route/)

      await expect(
        verifyBundleFiles({
          target,
          fileContents: {
            ...clean,
            'worker.js': `${clean['worker.js']}\nconst bad = \`/api/cdr/patients/\${slug}/visits\`;`,
          },
        }),
      ).rejects.toThrow(/unexpected API route/)

      // Two launch-lookup occurrences fail closed
      await expect(
        verifyBundleFiles({
          target,
          fileContents: {
            ...clean,
            'worker.js': `${clean['worker.js']}\nconst dup = \`/api/cdr/patients/\${slug}/launch-lookup\`;`,
          },
        }),
      ).rejects.toThrow(/exactly 1 interpolated/)

      // Missing /launch-lookup fails closed
      await expect(
        verifyBundleFiles({
          target,
          fileContents: {
            ...clean,
            'worker.js': clean['worker.js'].replaceAll('/launch-lookup', '/other-lookup'),
          },
        }),
      ).rejects.toThrow(/exactly 1 interpolated/)

      // Plain literal /api/cdr/patients/other fails closed
      await expect(
        verifyBundleFiles({
          target,
          fileContents: {
            ...clean,
            'worker.js': `${clean['worker.js']}\nconst bad = "/api/cdr/patients/other";`,
          },
        }),
      ).rejects.toThrow(/unexpected API route/)
    }
  })
})
