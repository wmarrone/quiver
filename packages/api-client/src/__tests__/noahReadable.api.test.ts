import { describe, expect, it } from 'vitest'
import { createCdrApi } from '../cdr.js'
import type { ApiRequester } from '../client.js'

function requester(body: unknown): {
  client: ApiRequester
  calls: Array<{ method: string; path: string; xOrgContext?: string }>
} {
  const calls: Array<{ method: string; path: string; xOrgContext?: string }> = []
  const client = {
    async request(method: string, path: string, options?: { xOrgContext?: string }) {
      calls.push({ method, path, xOrgContext: options?.xOrgContext })
      return body
    },
    getHttpContext() {
      throw new Error('unused')
    },
  } as ApiRequester
  return { client, calls }
}

describe('Noah readable view client', () => {
  it('requests the readable path for one capture and parses the outcome', async () => {
    const { client, calls } = requester({
      captureSlug: 'capslug',
      outcome: { kind: 'not_displayed', reason: 'no_view_for_record' },
    })
    const parsed = await createCdrApi(client).getNoahActionReadable('patslug', 'capslug', 'orgslug')
    expect(calls).toEqual([
      {
        method: 'GET',
        path: '/api/cdr/noah/patients/patslug/actions/capslug/readable',
        xOrgContext: 'orgslug',
      },
    ])
    expect(parsed.outcome).toEqual({ kind: 'not_displayed', reason: 'no_view_for_record' })
  })

  it('rejects a body with a key the schema does not allow', async () => {
    const { client } = requester({
      captureSlug: 'capslug',
      outcome: { kind: 'not_displayed', reason: 'no_view_for_record' },
      rawPayload: { secret: true },
    })
    await expect(createCdrApi(client).getNoahActionReadable('patslug', 'capslug')).rejects.toThrow()
  })

  it('rejects notice text sent by the server', async () => {
    const { client } = requester({
      captureSlug: 'capslug',
      outcome: {
        kind: 'view',
        family: 'hearing_instrument_fitting',
        title: 'Hearing instrument fitting, left ear',
        sections: [{ kind: 'notice', notice: 'encrypted_part', text: 'server sentence' }],
        notShown: { unregistered: 0, unparsed: 0 },
      },
    })
    await expect(createCdrApi(client).getNoahActionReadable('patslug', 'capslug')).rejects.toThrow()
  })
})
