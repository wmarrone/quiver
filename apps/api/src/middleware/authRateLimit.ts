import { createHash } from "node:crypto";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import type { Request, RequestHandler, Response } from "express";

function hashEmailKey(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase(), "utf8").digest("hex");
}

const rateLimitJsonHandler = (_req: Request, res: Response): void => {
  if (!res.headersSent) {
    res.status(200).json({ redirectUrl: null });
  }
};

/**
 * Per-IP: 5 attempts / 60s. On limit, still 200 with `{ redirectUrl: null }` (no leak).
 */
export const authInitiateRateLimitByIp: RequestHandler = rateLimit({
  windowMs: 60_000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => ipKeyGenerator(req.ip ?? "0.0.0.0"),
  handler: rateLimitJsonHandler,
});

/**
 * Per-email: 10 attempts / 60s (hashed, lowercased).
 */
export const authInitiateRateLimitByEmail: RequestHandler = rateLimit({
  windowMs: 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const body = req.body as { email?: unknown } | undefined;
    const e = body != null && typeof body.email === "string" ? body.email : "";
    if (e.length > 0) {
      return `em:${hashEmailKey(e)}`;
    }
    return `ip:${ipKeyGenerator(req.ip ?? "0.0.0.0")}`;
  },
  handler: rateLimitJsonHandler,
});
