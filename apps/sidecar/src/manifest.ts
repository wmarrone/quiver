import type { SidecarTargetConfig } from './targets.js'
import { isValidChromeManifestVersion, type SidecarVersionInfo } from './version.js'

export type SidecarContentScriptManifest = {
  matches: string[]
  js: string[]
  run_at: 'document_idle'
  all_frames: false
  world: 'ISOLATED' | 'MAIN'
}

export type SidecarManifest = {
  manifest_version: 3
  name: string
  version: string
  version_name: string
  description: string
  permissions: []
  host_permissions: string[]
  background: { service_worker: 'worker.js' }
  content_scripts: [SidecarContentScriptManifest, SidecarContentScriptManifest]
  update_url?: string
}

export function buildManifest(
  config: SidecarTargetConfig,
  versionInfo: SidecarVersionInfo,
): SidecarManifest {
  if (!isValidChromeManifestVersion(versionInfo.version)) {
    throw new Error(`Invalid Chrome MV3 manifest version "${versionInfo.version}".`)
  }
  const matches = [...config.contentScriptMatches]
  const manifest: SidecarManifest = {
    manifest_version: 3,
    name: config.extensionName,
    version: versionInfo.version,
    version_name: versionInfo.versionName,
    description: 'Arrow Care Bolt clinic sidecar for Suno.',
    permissions: [],
    host_permissions: [...config.hostPermissions],
    background: { service_worker: 'worker.js' },
    content_scripts: [
      {
        matches,
        js: ['content.js'],
        run_at: 'document_idle',
        all_frames: false,
        world: 'ISOLATED',
      },
      {
        matches: [...config.contentScriptMatches],
        js: ['main.js'],
        run_at: 'document_idle',
        all_frames: false,
        world: 'MAIN',
      },
    ],
  }
  if (config.updateUrl != null) {
    manifest.update_url = config.updateUrl
  }
  return manifest
}
