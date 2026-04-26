import { describe, expect, it } from "vitest";
import { generateSlug } from "../slug.js";

const SLUG_RE = /^[a-z0-9]{24}$/;

describe("generateSlug", () => {
  it("produces 24-char lowercase alphanumeric strings", () => {
    const s = generateSlug();
    expect(s).toMatch(SLUG_RE);
  });

  it("has no collisions in 10k samples", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 10_000; i++) {
      const s = generateSlug();
      expect(s).toMatch(SLUG_RE);
      expect(seen.has(s)).toBe(false);
      seen.add(s);
    }
  });
});
