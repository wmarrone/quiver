import { describe, expect, it } from "vitest";
import { createSignedOAuthState, parseSignedOAuthState } from "../../services/auth/oauthState";

const secret = "0".repeat(32);

describe("oauthState", () => {
  it("round-trips and validates HMAC", () => {
    const state = createSignedOAuthState("https://app.example.com/", secret);
    const p = parseSignedOAuthState(state, secret);
    expect(p?.next).toBe("https://app.example.com/");
  });

  it("rejects tampered state", () => {
    const state = createSignedOAuthState("https://app.example.com/", secret);
    const b = state.slice(0, -2) + (state.at(-1) === "A" ? "B" : "A");
    expect(parseSignedOAuthState(b, secret)).toBeNull();
  });

  it("rejects wrong secret", () => {
    const state = createSignedOAuthState("https://app.example.com/", secret);
    expect(parseSignedOAuthState(state, "1".repeat(32))).toBeNull();
  });
});
