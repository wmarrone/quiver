/**
 * Replay missed NOAH ES `audit_log` rows from exported CloudWatch Logs JSONL.
 *
 * Each input line must be JSON with `{ "timestamp": "<ISO-8601>", "message": "<log line>" }`.
 * Prints counts only (no PHI or IDs).
 *
 * Usage:
 *   pnpm --filter @quiver/api exec tsx src/jobs/noah-es-audit-replay/run.ts --file export.jsonl --dry-run
 */
import 'dotenv/config'
import 'reflect-metadata'
import { readFileSync } from 'node:fs'
import { AppDataSource } from '../../db/data-source'
import {
  replayMissedNoahEsAuditEvents,
  type NoahEsAuditReplayInputLine,
} from '../../services/noahEs/noahEsAuditReplay'

function readInput(args: readonly string[]): string {
  const fileIdx = args.indexOf('--file')
  if (fileIdx >= 0 && args[fileIdx + 1]) {
    return readFileSync(args[fileIdx + 1], 'utf8')
  }
  return readFileSync(0, 'utf8')
}

function parseJsonLines(raw: string): NoahEsAuditReplayInputLine[] {
  const entries: NoahEsAuditReplayInputLine[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>
      entries.push({
        line: typeof obj.message === 'string' ? obj.message : '',
        timestampIso: typeof obj.timestamp === 'string' ? obj.timestamp : '',
      })
    } catch {
      entries.push({ line: '', timestampIso: '' })
    }
  }
  return entries
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const entries = parseJsonLines(readInput(args))

  await AppDataSource.initialize()
  try {
    const summary = await replayMissedNoahEsAuditEvents(AppDataSource, entries, { dryRun })
    console.log(
      `[noah-es-audit-replay] dryRun=${dryRun} replayed=${summary.replayed} skippedDuplicate=${summary.skippedDuplicate} unreplayable=${summary.unreplayable}`,
    )
  } finally {
    await AppDataSource.destroy()
  }
}

void main().catch((err: unknown) => {
  console.error('[noah-es-audit-replay] Failed:', err instanceof Error ? err.name : 'Error')
  process.exit(1)
})
