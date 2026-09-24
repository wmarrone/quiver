import { describe, expect, it } from 'vitest'
import { hydrateTemplate, UnknownTemplateTokenError } from '../columnValues.js'
import {
  assertHeaderName,
  assertPublicHttpsUrl,
  pinnedLookup,
  sendPartnerRequest,
  WebhookDestinationError,
  type PartnerRequest,
} from '../webhookDestination.js'
import type { CandidateGraph } from '../candidateGraph.js'

const graph: CandidateGraph = {
  patient: {
    id: 1,
    slug: 'patientslugaaaaaaaaaaaa',
    givenName: 'Ada',
    familyName: 'Lovelace',
    preferredName: null,
    displayFullName: 'Ada Lovelace',
    dateOfBirth: '1980-01-15',
    email: null,
    phone: null,
    city: null,
    state: null,
    postalCode: null,
    doNotEmail: false,
    doNotMessage: false,
    deactivatedAt: null,
  },
  visits: [],
  devices: [],
  liveMembershipOnThisList: false,
}

describe('webhook destination', () => {
  it('rejects userinfo, query strings, and private hosts', async () => {
    await expect(assertPublicHttpsUrl('http://partner.example/hook')).rejects.toMatchObject({
      code: 'https_required',
    })
    await expect(
      assertPublicHttpsUrl('https://user:secret@partner.example/hook'),
    ).rejects.toBeInstanceOf(WebhookDestinationError)
    await expect(
      assertPublicHttpsUrl('https://partner.example/hook?token=1'),
    ).rejects.toMatchObject({ code: 'query_forbidden' })
    await expect(
      assertPublicHttpsUrl('https://10.1.2.3/hook', async () => ['10.1.2.3']),
    ).rejects.toMatchObject({ code: 'private_host' })
    await expect(
      assertPublicHttpsUrl('https://partner.example/hook', async () => ['169.254.169.254']),
    ).rejects.toMatchObject({ code: 'private_host' })
  })

  it('accepts a public https host and pins that address', async () => {
    const url = await assertPublicHttpsUrl('https://partner.example/hook', async () => ['8.8.8.8'])
    expect(url.hostname).toBe('partner.example')
    expect(url.pinnedAddress).toBe('8.8.8.8')
  })

  it('rejects link-local, uncompressed loopback, and a mixed private answer', async () => {
    await expect(
      assertPublicHttpsUrl('https://partner.example/hook', async () => ['fe90::1']),
    ).rejects.toMatchObject({ code: 'private_host' })
    await expect(
      assertPublicHttpsUrl('https://partner.example/hook', async () => ['0:0:0:0:0:0:0:1']),
    ).rejects.toMatchObject({ code: 'private_host' })
    await expect(
      assertPublicHttpsUrl('https://partner.example/hook', async () => ['8.8.8.8', '10.1.2.3']),
    ).rejects.toMatchObject({ code: 'private_host' })
  })

  it('rejects hop-by-hop and non-token header names', () => {
    expect(() => assertHeaderName('Host')).toThrow(WebhookDestinationError)
    expect(() => assertHeaderName('Bad Name')).toThrow(WebhookDestinationError)
    expect(() => assertHeaderName('X-Token:evil')).toThrow(WebhookDestinationError)
    expect(() => assertHeaderName('Authorization')).not.toThrow()
  })

  it('connects with the pinned address and does not look the name up again', async () => {
    let seen: string | null = null
    const request = ((
      options: {
        lookup?: (
          host: string,
          opts: object,
          cb: (err: null, address: string, family: number) => void,
        ) => void
      },
      cb: (res: { statusCode: number; resume: () => void }) => void,
    ) => {
      options.lookup?.('partner.example', {}, (_err, address) => {
        seen = address
      })
      const res = { statusCode: 204, resume: () => undefined }
      cb(res)
      const req = {
        on() {
          return req
        },
        write() {
          return true
        },
        end() {
          return undefined
        },
        destroy() {
          return req
        },
      }
      return req
    }) as unknown as PartnerRequest
    // The lookup helper itself returns only the pinned address.
    pinnedLookup('8.8.8.8')('partner.example', {}, (_err, address) => {
      expect(address).toBe('8.8.8.8')
    })
    const result = await sendPartnerRequest(
      'https://partner.example/hook',
      { method: 'POST', headers: {}, body: '{}' },
      { pinnedAddress: '8.8.8.8', request },
    )
    expect(result.status).toBe(204)
    expect(seen).toBe('8.8.8.8')
  })
})

describe('hydrateTemplate', () => {
  it('does not send a partial body when a token is unknown', () => {
    expect(() =>
      hydrateTemplate('hi {{patient.given_name}} {{nope.field}}', ['patient.given_name'], graph),
    ).toThrow(UnknownTemplateTokenError)
  })

  it('fills allowlisted tokens', () => {
    expect(hydrateTemplate('{{patient.given_name}}', ['patient.given_name'], graph)).toBe('Ada')
  })
})
