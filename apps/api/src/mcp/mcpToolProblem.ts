import { isRecord } from './mcpToolContract'

/** Read and practice failures. Writes keep their own fixed-detail path. */
export function projectToolProblem(
  status: number,
  body: unknown,
): { status: number; problem: { type?: string; title?: string; status: number } } {
  if (!isRecord(body)) return { status, problem: { status } }
  return {
    status,
    problem: {
      ...(typeof body.type === 'string' ? { type: body.type } : {}),
      ...(typeof body.title === 'string' ? { title: body.title } : {}),
      status: typeof body.status === 'number' ? body.status : status,
    },
  }
}
