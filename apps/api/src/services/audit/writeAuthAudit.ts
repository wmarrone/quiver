import type { DataSource } from "typeorm";
import { AuditLog } from "../../entities/AuditLog";

export type AuthAuditEvent = {
  action: string;
  actorUserId: number | null;
  actorOrgId: number;
  resourceType: string;
  resourceId: number;
  details: Record<string, unknown>;
  ipAddress: string;
};

/**
 * Appends an audit row. Plan 05 will centralize; Plan 04 calls it directly.
 */
export async function writeAuthAudit(dataSource: DataSource, event: AuthAuditEvent): Promise<void> {
  await dataSource.getRepository(AuditLog).insert({
    actorUserId: event.actorUserId,
    actorOrgId: event.actorOrgId,
    action: event.action,
    resourceType: event.resourceType,
    resourceId: event.resourceId,
    details: event.details,
    ipAddress: event.ipAddress,
    // TypeORM 0.3 insert typing is overly strict for `json` columns
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
}
