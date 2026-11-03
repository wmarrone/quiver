import type { ProblemResult } from '../../middleware/problemJson'

/**
 * What an IWMS read service returns. Services never write to `res`; the
 * controller sends `body` with `res.json` or maps the problem.
 */
export type IwmsReadResult<T> = { kind: 'ok'; body: T } | ProblemResult

export function readOk<T>(body: T): IwmsReadResult<T> {
  return { kind: 'ok', body }
}
