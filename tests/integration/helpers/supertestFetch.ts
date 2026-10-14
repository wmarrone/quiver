import type { Express } from 'express'
import request from 'supertest'

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT' | 'HEAD'

function supertestMethod(agent: request.Agent, method: Method, path: string): request.Test {
  switch (method) {
    case 'GET':
      return agent.get(path)
    case 'POST':
      return agent.post(path)
    case 'PATCH':
      return agent.patch(path)
    case 'DELETE':
      return agent.delete(path)
    case 'PUT':
      return agent.put(path)
    case 'HEAD':
      return agent.head(path)
    default:
      return agent.get(path)
  }
}

/**
 * Bridges `supertest` cookie sessions to `fetch` so {@link @quiver/api-client}'s `ApiClient` can run
 * against the same Express app with `credentials: 'include'`.
 */
export function createFetchForApp(
  app: Express,
  agent: request.Agent = request.agent(app),
): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : typeof (input as Request).url === 'string'
            ? (input as Request).url
            : String(input)
    const parsed = new URL(url, 'http://127.0.0.1')
    const pathWithQuery = `${parsed.pathname}${parsed.search}`
    const method = ((init?.method ?? 'GET') as string).toUpperCase() as Method
    const headers = new Headers(init?.headers ?? undefined)

    let chain = supertestMethod(agent, method, pathWithQuery)
    headers.forEach((value, key) => {
      chain = chain.set(key, value)
    })

    const body = init?.body
    if (
      body != null &&
      typeof body === 'string' &&
      method !== 'GET' &&
      method !== 'HEAD' &&
      method !== 'DELETE'
    ) {
      chain = chain.send(body).type('application/json')
    }

    const st = await chain
    const outHeaders = new Headers()
    const raw = st.headers as Record<string, string | string[] | undefined>
    for (const [k, v] of Object.entries(raw)) {
      if (v == null) continue
      if (Array.isArray(v)) {
        for (const item of v) {
          outHeaders.append(k, item)
        }
      } else {
        outHeaders.set(k, v)
      }
    }
    // Fetch forbids a body on 204, 205, and 304. Supertest still yields an empty string.
    const responseBody =
      st.status === 204 || st.status === 205 || st.status === 304 ? null : st.text
    return new Response(responseBody, { status: st.status, headers: outHeaders })
  }
}
