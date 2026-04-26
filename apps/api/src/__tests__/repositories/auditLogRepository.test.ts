import { describe, expect, it } from "vitest";
import { appendOnlyAuditLogGuards } from "../../repositories/auditLogRepository";

describe("appendOnlyAuditLogGuards", () => {
  it("throws on update", () => {
    expect(() => appendOnlyAuditLogGuards.update()).toThrow(/append-only/);
  });
  it("throws on delete", () => {
    expect(() => appendOnlyAuditLogGuards.delete()).toThrow(/append-only/);
  });
  it("throws on remove", () => {
    expect(() => appendOnlyAuditLogGuards.remove()).toThrow(/append-only/);
  });
  it("throws on softDelete", () => {
    expect(() => appendOnlyAuditLogGuards.softDelete()).toThrow(/append-only/);
  });
});
