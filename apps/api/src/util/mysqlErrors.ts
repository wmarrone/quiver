import { QueryFailedError } from 'typeorm'

/** MySQL `ER_DUP_KEY` / duplicate key (e.g. unique index). */
export function isMysqlDuplicateKeyError(err: unknown): boolean {
  if (!(err instanceof QueryFailedError)) {
    return false
  }
  const driver = (err as QueryFailedError & { driverError?: { errno?: number } }).driverError
  return driver?.errno === 1062
}
