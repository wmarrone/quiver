import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DOCK_PREFERENCE_KEY } from '../src/dockPreference.js'
import {
  applyArrowView,
  clearSidecarPanel,
  mountSidecarPanel,
  resetSidecarDock,
  SIDECAR_HOST_ID,
  SIDECAR_RESERVE_STYLE_ID,
} from '../src/panel.js'
import { syncSidecar } from '../src/sync.js'
import { APP_ORIGIN } from '../src/classify.js'

function srcFiles(): string[] {
  const dir = path.join(process.cwd(), 'src')
  return readdirSync(dir)
    .filter((name) => name.endsWith('.ts'))
    .map((name) => path.join(dir, name))
}

function joinedSource(files: string[]): string {
  return files.map((file) => readFileSync(file, 'utf8')).join('\n')
}

describe('observe-only static invariants (QVR-243-AC5a)', () => {
  it('bans EHR mutation APIs, .value reads across all src/, storage/cookie APIs, and console.*', () => {
    const files = srcFiles()
    expect(files.some((file) => file.endsWith(`${path.sep}extras.ts`))).toBe(false)

    const source = joinedSource(files)
    expect(source).not.toContain('.cli' + 'ck(')
    expect(source).not.toContain('.sub' + 'mit(')
    expect(source).not.toContain('request' + 'Submit')
    expect(source).not.toContain('dispatch' + 'Event')
    expect(source).not.toContain('.foc' + 'us(')
    expect(source).not.toContain('.val' + 'ue')
    expect(source).not.toContain('cons' + 'ole.')
    expect(source).not.toContain('document.' + 'cookie')
    expect(source).not.toContain('chrome.' + 'cookies')
    expect(source).not.toContain('chrome.' + 'storage')
    expect(source).not.toContain('session' + 'Storage')
    expect(source).not.toContain('indexed' + 'DB')
    expect(source).not.toContain('XMLHttp' + 'Request')
    expect(source).not.toContain('Web' + 'Socket')
    expect(source).not.toContain('Event' + 'Source')
    expect(source).not.toContain('send' + 'Beacon')
    expect(source).not.toContain('history.pushState')
    expect(source).not.toContain('history.replaceState')
    expect(source).not.toContain('chrome.' + 'tabs')
    expect(source).not.toContain('chrome.' + 'windows')
    expect(source).not.toContain('chrome.' + 'scripting')
    expect(source).not.toContain('location.' + 'assign')
    expect(source).not.toContain('location.' + 'replace')
    expect(source).not.toContain('location.' + 'reload')
    expect(source).not.toContain('window.' + 'location =')
    expect(source).not.toContain('location.' + 'href =')

    const nonWorker = files.filter((file) => !file.endsWith(`${path.sep}workerHandler.ts`))
    expect(joinedSource(nonWorker)).not.toContain('fet' + 'ch(')
    const workerHandler = readFileSync(path.join(process.cwd(), 'src/workerHandler.ts'), 'utf8')
    expect(workerHandler).toContain('fetchImpl')
  })
})

describe('observe-only runtime 3-write allowlist (QVR-243-AC5a)', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    resetSidecarDock()
    clearSidecarPanel(document)
    document.documentElement.innerHTML =
      '<head></head><body><main id="suno-app"><p id="suno-text">Suno Chart</p></main></body>'
  })

  it('writes only #quiver-sidecar-host, #quiver-sidecar-reserve + html dock attrs, and quiver-sidecar-dock localStorage', () => {
    const consoleSpy = vi.spyOn(console, 'log')
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem')
    const sunoBefore = document.getElementById('suno-app')?.outerHTML

    syncSidecar(document, `${APP_ORIGIN}/patients/9000001`)
    applyArrowView(document, {
      kind: 'linked',
      viewer: {
        slug: 'u1',
        displayName: 'Jane Doe',
        email: 'jane@clinic.test',
        isImpersonating: false,
      },
      staffMatch: 'not_observed',
      matches: [
        {
          orgSlug: 'org1',
          orgName: 'Arrow Clinic',
          locationSlug: 'loc1',
          locationName: 'Main St',
        },
      ],
      patient: {
        kind: 'found',
        patients: [
          {
            slug: 'pat1',
            displayName: 'Ada Testpatient',
            dateOfBirth: '1952-03-04',
            orgSlug: 'org1',
            orgName: 'Arrow Clinic',
            locationName: 'Main St',
          },
        ],
      },
    })

    const host = document.getElementById(SIDECAR_HOST_ID)
    expect(host).not.toBeNull()
    expect(document.getElementById(SIDECAR_RESERVE_STYLE_ID)).not.toBeNull()
    expect(document.documentElement.dataset.quiverSidecarDock).toBe('right')

    // Exercise dock controls & diagnostics toggle
    host?.shadowRoot
      ?.querySelector('[data-quiver-dock-edge="bottom"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    host?.shadowRoot
      ?.querySelector('[data-quiver-dock-edge="min"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    host?.shadowRoot
      ?.querySelector('.quiver-launcher')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    host?.shadowRoot
      ?.querySelector('[data-quiver-diag-toggle]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))

    // Suno page markup untouched
    expect(document.getElementById('suno-app')?.outerHTML).toBe(sunoBefore)

    // Only the named dock preference key was written to localStorage, with exact 3-key shape & zero PHI
    const writtenKeys = new Set(setItemSpy.mock.calls.map(([key]) => key))
    expect([...writtenKeys]).toEqual([DOCK_PREFERENCE_KEY])
    const stored = JSON.parse(localStorage.getItem(DOCK_PREFERENCE_KEY) ?? '{}') as Record<
      string,
      unknown
    >
    expect(Object.keys(stored).sort()).toEqual(['edge', 'minimized', 'size'])
    const dumpedStorage = JSON.stringify(stored)
    expect(dumpedStorage).not.toContain('Ada')
    expect(dumpedStorage).not.toContain('1952')
    expect(dumpedStorage).not.toContain('Jane')
    expect(sessionStorage.length).toBe(0)
    expect(consoleSpy).not.toHaveBeenCalled()

    mountSidecarPanel(document, { kind: 'loading' })
    setItemSpy.mockRestore()
    consoleSpy.mockRestore()
  })
})
