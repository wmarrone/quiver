import { describe, expect, it } from "vitest";
import { sessionCookieConfig } from "../../app";

describe("session cookies (Plan 04 §7.3)", () => {
  it("exposes required attributes", () => {
    expect(sessionCookieConfig.httpOnly).toBe(true);
    expect(sessionCookieConfig.sameSite).toBe("lax");
    expect(sessionCookieConfig.path).toBe("/");
    expect(typeof sessionCookieConfig.secure).toBe("boolean");
  });
});
