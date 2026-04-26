import type { DataSource } from "typeorm";
import { AuditLog } from "../entities/AuditLog";

const APPEND_ONLY_MSG = "audit_log is append-only";

/** Blocks mutating ORM entry points; inserts still use the base repository. */
export const appendOnlyAuditLogGuards = {
  update: (): never => {
    throw new Error(`${APPEND_ONLY_MSG}: update() is not allowed`);
  },
  delete: (): never => {
    throw new Error(`${APPEND_ONLY_MSG}: delete() is not allowed`);
  },
  remove: (): never => {
    throw new Error(`${APPEND_ONLY_MSG}: remove() is not allowed`);
  },
  softDelete: (): never => {
    throw new Error(`${APPEND_ONLY_MSG}: softDelete() is not allowed`);
  },
} as const;

export function getAppendOnlyAuditLogRepository(dataSource: DataSource) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TypeORM's extend() merges a partial override
  return dataSource.getRepository(AuditLog).extend(appendOnlyAuditLogGuards as any);
}
