import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { assertBadValueAddendum } from '../badValues/addendum.js'
import { assertDetermined, loadMap, type LoadedClassification } from '../map/loadMap.js'

const execFileAsync = promisify(execFile)

export const RUN_ID_PATTERN = /^\d{8}-[0-9a-f]{8}$/

export function assertRunId(runId: string): void {
  if (runId.includes('prod') || runId.includes('test')) {
    throw new Error('run id must not contain prod or test')
  }
  if (!RUN_ID_PATTERN.test(runId)) throw new Error('run id must match ^\\d{8}-[0-9a-f]{8}$')
}

export function assertMysqldumpVersion(text: string): void {
  if (!text.includes('8.0.')) {
    throw new Error(`mysqldump --version must contain 8.0. (saw ${text.trim()})`)
  }
}

export async function readMysqldumpVersion(
  execImpl: (cmd: string, args: readonly string[]) => Promise<{ stdout: string }> = execMysqldump,
): Promise<string> {
  const { stdout } = await execImpl('mysqldump', ['--version'])
  return stdout
}

async function execMysqldump(cmd: string, args: readonly string[]): Promise<{ stdout: string }> {
  const { stdout } = await execFileAsync(cmd, [...args])
  return { stdout: String(stdout) }
}

export interface PreflightInput {
  runId: string
  mapPath: string
  determinationPath: string
  mysqldumpVersion: () => Promise<string>
  source?: 'local' | 'prod-clone'
  /** Fixture pin for tests. Production omits this and the constant stays null. */
  addendumPin?: string | null
}

/** mysqldump 8.0, a determination for the map bytes, and the run id. No AWS calls. */
export async function preflight(input: PreflightInput): Promise<LoadedClassification> {
  const version = await input.mysqldumpVersion()
  assertMysqldumpVersion(version)
  const loaded = loadMap(input.mapPath)
  assertBadValueAddendum({
    source: input.source ?? 'prod-clone',
    pin: input.addendumPin,
    determinationPath: input.determinationPath,
    mapVersion: loaded.map.map_version,
    mapSha256: loaded.mapSha256,
  })
  assertDetermined(
    loaded.mapSha256,
    loaded.map.map_version,
    input.determinationPath,
    input.source ?? 'prod-clone',
  )
  assertRunId(input.runId)
  return loaded
}
