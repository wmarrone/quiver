import type { RequestHandler } from "express";

const MIN_INITIATE_MS = 150;

/**
 * Ensures a minimum wall-clock duration before the response body is sent (Plan 04 timing uniformity for `/auth/initiate`).
 * Patches `res.json` once per request.
 */
export function withMinDuration(floorMs: number = MIN_INITIATE_MS): RequestHandler {
  return (_req, res, next) => {
    if (res.headersSent) {
      next();
      return;
    }
    const start = Date.now();
    const origJson = res.json.bind(res) as (body: unknown) => ReturnType<typeof res.json>;
    res.json = (body: unknown) => {
      if (res.headersSent) {
        return res;
      }
      const wait = Math.max(0, floorMs - (Date.now() - start));
      if (wait === 0) {
        return origJson(body);
      }
      setTimeout(() => {
        if (!res.headersSent) {
          void origJson(body);
        }
      }, wait);
      return res;
    };
    next();
  };
}

export { MIN_INITIATE_MS };
