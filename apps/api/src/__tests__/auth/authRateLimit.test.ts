import express from "express";
import rateLimit from "express-rate-limit";
import request from "supertest";
import { describe, expect, it } from "vitest";

/**
 * Exercises the same success handler pattern as `authRateLimit.ts` (200 + no leak).
 * Uses an isolated `rateLimit()` instance to avoid clobbering the module singletons used by the app.
 */
describe("auth initiate rate limit behavior", () => {
  it("returns 200 { redirectUrl: null } when max is exceeded (no 429 / no leak)", async () => {
    const r = rateLimit({
      windowMs: 60_000,
      max: 2,
      standardHeaders: false,
      keyGenerator: () => "k-isolated",
      handler: (_q, res) => {
        if (!res.headersSent) {
          res.status(200).json({ redirectUrl: null });
        }
      },
    });
    const app = express();
    app.post("/auth/initiate", r, (_q, res) => {
      res.status(200).json({ redirectUrl: "https://x" });
    });
    await request(app).post("/auth/initiate").send({ email: "a@a.com" });
    await request(app).post("/auth/initiate").send({ email: "a@a.com" });
    const res = await request(app).post("/auth/initiate").send({ email: "a@a.com" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ redirectUrl: null });
  });
});
