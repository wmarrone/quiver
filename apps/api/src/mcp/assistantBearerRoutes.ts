import type { Request } from 'express'

/** Deny-by-default. Exact method and `baseUrl + path`. No slash folding and no case folding. */
export const ASSISTANT_BEARER_READ_ROUTES = [
  'GET /api/org-profile',
  'GET /api/locations',
  'GET /api/operating-units',
  'GET /api/ops-scope/practices',
  'GET /api/definitions',
] as const

export type AssistantBearerReadRoute = (typeof ASSISTANT_BEARER_READ_ROUTES)[number]

export function assistantBearerRouteKey(req: Pick<Request, 'method' | 'baseUrl' | 'path'>): string {
  return `${req.method} ${req.baseUrl}${req.path}`
}

export function isAssistantBearerReadRoute(
  req: Pick<Request, 'method' | 'baseUrl' | 'path'>,
): boolean {
  return (ASSISTANT_BEARER_READ_ROUTES as readonly string[]).includes(assistantBearerRouteKey(req))
}
