import { readFileSync } from 'node:fs'
import { checkSelectors, type EventSelectorDocument } from './selectors'

type Io = {
  read: (path: string) => string
  write: (line: string) => void
}

function values(flag: string, argv: readonly string[]): string[] {
  const found: string[] = []
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] !== flag) continue
    const value = argv[index + 1]
    if (value == null || value.startsWith('--')) return []
    found.push(value)
    index += 1
  }
  return found
}

function single(flag: string, argv: readonly string[]): string | undefined {
  const found = values(flag, argv)
  return found.length === 1 ? found[0] : undefined
}

function parseDocument(raw: string): EventSelectorDocument | undefined {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    return parsed as EventSelectorDocument
  } catch {
    return undefined
  }
}

function emit(write: (line: string) => void, failures: readonly string[]): number {
  if (failures.length === 0) {
    write('pass')
    return 0
  }
  for (const failure of failures) write(`fail ${failure}`)
  return 1
}

export function main(argv: readonly string[], io: Io): number {
  if (argv[0] !== 'check') return emit(io.write, ['usage'])
  const livePath = single('--live', argv)
  const baselinePath = single('--baseline', argv)
  const documentsPrefixes = values('--documents-prefix', argv)
  const packPrefix = single('--pack-prefix', argv)
  if (livePath == null || baselinePath == null || packPrefix == null) {
    return emit(io.write, ['usage'])
  }
  let liveRaw: string
  let baselineRaw: string
  try {
    liveRaw = io.read(livePath)
    baselineRaw = io.read(baselinePath)
  } catch {
    return emit(io.write, ['unreadable-input'])
  }
  const live = parseDocument(liveRaw)
  const baseline = parseDocument(baselineRaw)
  if (live == null || baseline == null) return emit(io.write, ['unreadable-input'])
  const result = checkSelectors({ live, baseline, documentsPrefixes, packPrefix })
  return emit(io.write, result.ok ? [] : result.failures)
}

if (process.argv[1]?.endsWith('cli.ts')) {
  process.exit(
    main(process.argv.slice(2), { read: (path) => readFileSync(path, 'utf8'), write: console.log }),
  )
}
