import type { Request, Response } from 'express'
import { sendProblemResult } from '../middleware/problemJson'
import { logNonclinicalScopeDenial } from '../services/authz/resolveNonclinicalScope'
import type { IwmsReadResult } from '../services/iwmsReads/readResult'
import type { Principal } from '../types/principal'

/** Sends a read service result. A scope denial logs `AUTHZ_FORBIDDEN` before the 403. */
export async function sendIwmsRead<T>(
  req: Request,
  res: Response,
  principal: Principal,
  result: IwmsReadResult<T>,
): Promise<void> {
  if (result.kind === 'ok') {
    res.json(result.body)
    return
  }
  if (result.scopeDenial === true) await logNonclinicalScopeDenial(req, principal)
  sendProblemResult(res, result)
}
