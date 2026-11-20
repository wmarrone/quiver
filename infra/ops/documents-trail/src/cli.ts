import { readFileSync, writeFileSync } from 'node:fs'
import {
  appendDocumentsGetObjectSelectors,
  checkSelectors,
  type EventSelectorDocument,
} from './selectors'

type Io = {
  read: (path: string) => string
  write: (line: string) => void
  writeFile: (path: string, text: string) => void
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

function readDocument(io: Io, path: string | undefined): EventSelectorDocument | 'usage' | 'bad' {
  if (path == null) return 'usage'
  try {
    const parsed = parseDocument(io.read(path))
    return parsed ?? 'bad'
  } catch {
    return 'bad'
  }
}

function runCheck(argv: readonly string[], io: Io): number {
  const livePath = single('--live', argv)
  const baselinePath = single('--baseline', argv)
  const documentsPrefixes = values('--documents-prefix', argv)
  const packPrefix = single('--pack-prefix', argv)
  if (livePath == null || baselinePath == null || packPrefix == null) {
    return emit(io.write, ['usage'])
  }
  const live = readDocument(io, livePath)
  const baseline = readDocument(io, baselinePath)
  if (live === 'usage' || baseline === 'usage') return emit(io.write, ['usage'])
  if (live === 'bad' || baseline === 'bad') return emit(io.write, ['unreadable-input'])
  const result = checkSelectors({ live, baseline, documentsPrefixes, packPrefix })
  return emit(io.write, result.ok ? [] : result.failures)
}

function runMerge(argv: readonly string[], io: Io): number {
  const baselinePath = single('--baseline', argv)
  const documentsPrefixes = values('--documents-prefix', argv)
  const outPath = single('--out', argv)
  if (baselinePath == null || outPath == null || documentsPrefixes.length === 0) {
    return emit(io.write, ['usage'])
  }
  const baseline = readDocument(io, baselinePath)
  if (baseline === 'usage') return emit(io.write, ['usage'])
  if (baseline === 'bad') return emit(io.write, ['unreadable-input'])
  const merged = appendDocumentsGetObjectSelectors(baseline, documentsPrefixes)
  if (!merged.ok) return emit(io.write, [merged.failure])
  try {
    io.writeFile(outPath, JSON.stringify(merged.merged))
  } catch {
    return emit(io.write, ['unreadable-input'])
  }
  return emit(io.write, [])
}

export function main(argv: readonly string[], io: Io): number {
  if (argv[0] === 'check') return runCheck(argv.slice(1), io)
  if (argv[0] === 'merge') return runMerge(argv.slice(1), io)
  return emit(io.write, ['usage'])
}

if (process.argv[1]?.endsWith('cli.ts')) {
  process.exit(
    main(process.argv.slice(2), {
      read: (path) => readFileSync(path, 'utf8'),
      write: console.log,
      writeFile: (path, text) => writeFileSync(path, text),
    }),
  )
}
