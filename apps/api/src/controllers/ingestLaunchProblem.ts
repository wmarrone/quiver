import type { Response } from 'express'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { IngestAcceptingClosedError, OrgIngestBusyError } from '../services/cdr/ingestRunRegistry'

/** Returns true when the response was already sent for an ingest-launch gate error. */
export function sendIngestLaunchProblem(res: Response, e: unknown, fallbackTitle: string): boolean {
  if (e instanceof OrgIngestBusyError) {
    sendProblem(
      res,
      409,
      PROBLEM_TYPES.conflict,
      'Ingest already running',
      'This organization already has an ingest run in progress',
    )
    return true
  }
  if (e instanceof IngestAcceptingClosedError) {
    sendProblem(res, 503, PROBLEM_TYPES.internalError, 'Service shutting down', e.message)
    return true
  }
  sendProblem(
    res,
    409,
    PROBLEM_TYPES.conflict,
    fallbackTitle,
    e instanceof Error ? e.message : String(e),
  )
  return true
}
