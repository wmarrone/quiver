import type { Request } from 'express'
import type { Principal } from '../types/principal'

/**
 * Non-optional `Principal` for routes that run after `principal` / `withinOrg` middleware
 * (TypeScript cannot see per-route postconditions).
 */
export function requirePrincipal(req: Request): Principal {
   
  return req.principal!
}
