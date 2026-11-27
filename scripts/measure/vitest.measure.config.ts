import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { defineConfig, type UserConfig } from 'vitest/config'
import { applyMeasureCoverage } from './coverageConfig.js'

type ViteConfigLoader = {
  loadConfigFromFile: (
    options: { command: 'serve'; mode: string },
    configFile: string,
  ) => Promise<{ config: unknown } | null>
}

/** Vitest 3's own Vite 7. A root Vite pin would rewire plugin-react onto that copy. */
async function viteFromVitest(): Promise<ViteConfigLoader> {
  const fromHere = createRequire(import.meta.url)
  const vitestPackage = fromHere.resolve('vitest/package.json')
  const viteEntry = createRequire(vitestPackage).resolve('vite')
  return import(pathToFileURL(viteEntry).href) as Promise<ViteConfigLoader>
}

function requiredEnv(name: string): string {
  const value = process.env[name]
  if (value == null || value.length === 0) {
    throw new Error(`${name} is required to run coverage measure mode`)
  }
  return value
}

/**
 * Runtime wrapper. CI keeps using each package's own Vitest config.
 * This file is selected only by `pnpm measure --coverage`.
 *
 * Vite loads the source config so `__dirname` in those files still works.
 * A plain dynamic import treats them as ESM and throws.
 */
export default defineConfig(async () => {
  const sourceConfig = requiredEnv('MEASURE_SOURCE_CONFIG')
  const reportsDirectory = requiredEnv('MEASURE_REPORTS_DIR')
  const packageRoot = requiredEnv('MEASURE_PACKAGE_ROOT')
  const include = requiredEnv('MEASURE_COVERAGE_INCLUDE')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)

  const { loadConfigFromFile } = await viteFromVitest()
  const loaded = await loadConfigFromFile({ command: 'serve', mode: 'test' }, sourceConfig)
  if (loaded == null) {
    throw new Error(`Vitest config did not load: ${sourceConfig}`)
  }
  let source: unknown = loaded.config
  if (typeof source === 'function') {
    source = await (
      source as (env: { command: 'serve'; mode: string }) => Promise<UserConfig> | UserConfig
    )({
      command: 'serve',
      mode: 'test',
    })
  }
  if (source == null || typeof source !== 'object') {
    throw new Error(`Vitest config did not export an object: ${sourceConfig}`)
  }
  return {
    ...applyMeasureCoverage(source as UserConfig, {
      reportsDirectory,
      include,
      packageRoot: path.resolve(packageRoot),
    }),
    envFile: false,
  }
})
