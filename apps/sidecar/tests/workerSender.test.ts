import { describe, expect, it, vi } from 'vitest'
import {
  ARROW_REFRESH_TYPE,
  isArrowRefreshResponse,
  parseArrowMatches,
  parseArrowViewer,
  parseExactEhrPatients,
  parseLaunchLookup,
} from '../src/arrowContract.js'
import { PROD_SUNO_ORIGIN, TEST_FIXTURE_PATH_PREFIX, TEST_WEB_ORIGIN } from '../src/targets.js'
import {
  handleArrowRefresh,
  isRefreshRequest,
  isTrustedRefreshSender,
} from '../src/workerHandler.js'

const OWN_ID = 'abcdefghijklmnopabcdefghijklmnop'
const BASE_REQ = {
  type: ARROW_REFRESH_TYPE,
  requestId: 1,
  clinicId: 'clinic-1',
  patientId: '9000001',
  appointmentId: null as string | null,
  sunoStaffEmail: null,
}

function jsonRes(status: number, body: unknown): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  } as unknown as Response
}

describe('worker sender validation & BH243P2-1 fixture path-prefix denial (QVR-243-AC5b)', () => {
  it('rejects untrusted extension id, subframes, missing tab, wrong origin, scheme downgrade, and non-fixture paths', async () => {
    const fetchMock = vi.fn()
    const badSenders = [
      // Wrong extension id
      {
        id: 'other-extension-id',
        frameId: 0,
        url: `${PROD_SUNO_ORIGIN}/patients/1`,
        tab: { id: 1 },
      },
      // Subframe (frameId !== 0)
      { id: OWN_ID, frameId: 1, url: `${PROD_SUNO_ORIGIN}/patients/1`, tab: { id: 1 } },
      // Missing frameId
      { id: OWN_ID, url: `${PROD_SUNO_ORIGIN}/patients/1`, tab: { id: 1 } },
      // Missing tab
      { id: OWN_ID, frameId: 0, url: `${PROD_SUNO_ORIGIN}/patients/1` },
      // Wrong origin
      { id: OWN_ID, frameId: 0, url: 'https://evil.example/patients/1', tab: { id: 1 } },
      // HTTP downgrade
      { id: OWN_ID, frameId: 0, url: 'http://app.suno.tech/patients/1', tab: { id: 1 } },
      // about:blank / chrome-extension
      { id: OWN_ID, frameId: 0, url: 'about:blank', tab: { id: 1 } },
      { id: OWN_ID, frameId: 0, url: `chrome-extension://${OWN_ID}/page.html`, tab: { id: 1 } },
      // Mismatched tab.url
      {
        id: OWN_ID,
        frameId: 0,
        url: `${PROD_SUNO_ORIGIN}/patients/1`,
        tab: { id: 1, url: 'https://evil.example/' },
      },
    ]

    for (const sender of badSenders) {
      expect(isTrustedRefreshSender(sender, OWN_ID, PROD_SUNO_ORIGIN, '')).toBe(false)
      const res = await handleArrowRefresh(BASE_REQ, sender, {
        ownExtensionId: OWN_ID,
        sunoOrigin: PROD_SUNO_ORIGIN,
        sunoPathPrefix: '',
        fetchImpl: fetchMock as unknown as typeof fetch,
      })
      expect(res).toBeNull()
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects live Suno and non-fixture test-web paths on a test-channel worker (BH243P-5, BH243P2-1)', async () => {
    const fetchMock = vi.fn()

    // Live Suno sent to test-channel worker -> rejected
    expect(
      isTrustedRefreshSender(
        { id: OWN_ID, frameId: 0, url: `${PROD_SUNO_ORIGIN}/patients/9000001`, tab: { id: 2 } },
        OWN_ID,
        TEST_WEB_ORIGIN,
        TEST_FIXTURE_PATH_PREFIX,
      ),
    ).toBe(false)

    // Non-fixture paths on the test web host -> rejected!
    for (const badPath of ['/patients/9000001', '/admin', '/bolt/updates.xml', '/']) {
      const sender = {
        id: OWN_ID,
        frameId: 0,
        url: `${TEST_WEB_ORIGIN}${badPath}`,
        tab: { id: 2, url: `${TEST_WEB_ORIGIN}${badPath}` },
      }
      expect(
        isTrustedRefreshSender(sender, OWN_ID, TEST_WEB_ORIGIN, TEST_FIXTURE_PATH_PREFIX),
      ).toBe(false)
      const res = await handleArrowRefresh(BASE_REQ, sender, {
        ownExtensionId: OWN_ID,
        sunoOrigin: TEST_WEB_ORIGIN,
        sunoPathPrefix: TEST_FIXTURE_PATH_PREFIX,
        fetchImpl: fetchMock as unknown as typeof fetch,
      })
      expect(res).toBeNull()
    }
    expect(fetchMock).not.toHaveBeenCalled()

    // Fixture path on test web host -> accepted!
    const validFixtureSender = {
      id: OWN_ID,
      frameId: 0,
      url: `${TEST_WEB_ORIGIN}/bolt/fixture/patients/9000001`,
      tab: { id: 2, url: `${TEST_WEB_ORIGIN}/bolt/fixture/patients/9000001` },
    }
    expect(
      isTrustedRefreshSender(validFixtureSender, OWN_ID, TEST_WEB_ORIGIN, TEST_FIXTURE_PATH_PREFIX),
    ).toBe(true)
  })

  it('issues strictly GET calls with credentials: include, ?client=sidecar, and 4th GET launch-lookup on single-patient match (BH243R-7, QVR-245 AC 2)', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input)
      calls.push({ url, init })
      if (url.endsWith('/auth/session')) {
        return jsonRes(200, {
          principal: {
            slug: 'usr1',
            firstName: 'Jane',
            lastName: 'Doe',
            email: 'jane@clinic.test',
          },
          impersonation: null,
        })
      }
      if (url.includes('/api/suno/sidecar/clinic')) {
        return jsonRes(200, {
          kind: 'linked',
          matches: [
            {
              orgSlug: 'org1',
              orgName: 'Arrow',
              locationSlug: 'loc1',
              locationName: 'Main',
              lastSyncAt: '2026-12-09T18:00:00.000Z',
              lastSyncStatus: 'succeeded',
            },
          ],
        })
      }
      if (url.includes('/launch-lookup')) {
        return jsonRes(200, {
          workspaceAvailable: true,
          visit: {
            slug: 'vis1',
            scheduledAt: '2026-12-09T15:00:00.000Z',
            timeZone: 'America/Chicago',
            appointmentTypeName: 'Hearing Eval',
          },
          todaysVisits: [
            {
              slug: 'vis1',
              scheduledAt: '2026-12-09T15:00:00.000Z',
              timeZone: 'America/Chicago',
              appointmentTypeName: 'Hearing Eval',
            },
          ],
        })
      }
      return jsonRes(200, {
        items: [
          {
            slug: 'pat1',
            ehrId: '9000001',
            displayFullName: 'Ada Testpatient',
            dateOfBirth: '1952-03-04',
          },
          {
            slug: 'patother',
            ehrId: '9000001999',
            displayFullName: 'Non-Exact Match',
            dateOfBirth: '1960-01-01',
          },
        ],
      })
    })

    const sender = {
      id: OWN_ID,
      frameId: 0,
      url: `${PROD_SUNO_ORIGIN}/patients/9000001/appointments/777002`,
      tab: { id: 3, url: `${PROD_SUNO_ORIGIN}/patients/9000001/appointments/777002` },
    }
    const res = await handleArrowRefresh({ ...BASE_REQ, appointmentId: '777002' }, sender, {
      ownExtensionId: OWN_ID,
      sunoOrigin: PROD_SUNO_ORIGIN,
      sunoPathPrefix: '',
      apiOrigin: 'https://api.arrowaud.io',
      fetchImpl: fetchMock as unknown as typeof fetch,
    })

    expect(isArrowRefreshResponse(res)).toBe(true)
    expect(calls).toHaveLength(4)
    for (const call of calls) {
      expect(call.init?.method).toBe('GET')
      expect(call.init?.credentials).toBe('include')
    }
    expect(calls[0]?.url).toBe('https://api.arrowaud.io/auth/session')
    expect(calls[1]?.url).toBe(
      'https://api.arrowaud.io/api/suno/sidecar/clinic?ehrClinicId=clinic-1',
    )
    expect(calls[2]?.url).toBe(
      'https://api.arrowaud.io/api/cdr/patients?ehrId=9000001&client=sidecar',
    )
    expect((calls[2]?.init?.headers as Record<string, string>)['X-Org-Context']).toBe('org1')
    expect(calls[3]?.url).toBe(
      'https://api.arrowaud.io/api/cdr/patients/pat1/launch-lookup?client=sidecar&appointmentId=777002',
    )
    expect((calls[3]?.init?.headers as Record<string, string>)['X-Org-Context']).toBe('org1')

    expect(res?.view).toMatchObject({
      kind: 'linked',
      patient: {
        kind: 'found',
        patients: [
          {
            slug: 'pat1',
            displayName: 'Ada Testpatient',
            dateOfBirth: '1952-03-04',
            orgSlug: 'org1',
            orgName: 'Arrow',
            locationName: 'Main',
          },
        ],
        launch: {
          workspaceAvailable: true,
          visit: {
            slug: 'vis1',
            timeZone: 'America/Chicago',
            appointmentTypeName: 'Hearing Eval',
          },
        },
      },
    })
  })

  it('handles missing clinic, not_linked, patient absent, patient 403, patient not_found, and malformed payloads', async () => {
    const sender = {
      id: OWN_ID,
      frameId: 0,
      url: `${PROD_SUNO_ORIGIN}/patients/9000001`,
      tab: { id: 3 },
    }
    const okSession = jsonRes(200, {
      principal: { slug: 'u1', firstName: 'Jane', lastName: 'Doe', email: 'jane@clinic.test' },
      impersonation: null,
    })

    // Missing clinic
    const missing = await handleArrowRefresh({ ...BASE_REQ, clinicId: '' }, sender, {
      ownExtensionId: OWN_ID,
      sunoOrigin: PROD_SUNO_ORIGIN,
      sunoPathPrefix: '',
      fetchImpl: (async () => okSession) as unknown as typeof fetch,
    })
    expect(missing?.view).toMatchObject({ kind: 'missing_clinic' })

    // Not linked
    const notLinked = await handleArrowRefresh(BASE_REQ, sender, {
      ownExtensionId: OWN_ID,
      sunoOrigin: PROD_SUNO_ORIGIN,
      sunoPathPrefix: '',
      fetchImpl: (async (u: string | URL) =>
        String(u).endsWith('/auth/session')
          ? okSession
          : jsonRes(200, { kind: 'not_linked' })) as unknown as typeof fetch,
    })
    expect(notLinked?.view).toMatchObject({ kind: 'not_linked' })

    // Linked + patient absent
    const linkedMatchRes = jsonRes(200, {
      kind: 'linked',
      matches: [{ orgSlug: 'o1', orgName: 'Org', locationSlug: 'l1', locationName: 'Loc' }],
    })
    const absent = await handleArrowRefresh({ ...BASE_REQ, patientId: '' }, sender, {
      ownExtensionId: OWN_ID,
      sunoOrigin: PROD_SUNO_ORIGIN,
      sunoPathPrefix: '',
      fetchImpl: (async (u: string | URL) =>
        String(u).endsWith('/auth/session')
          ? okSession
          : linkedMatchRes) as unknown as typeof fetch,
    })
    expect(absent?.view).toMatchObject({ kind: 'linked', patient: { kind: 'absent' } })

    // Linked + patient 403 -> forbidden
    const forbidden = await handleArrowRefresh(BASE_REQ, sender, {
      ownExtensionId: OWN_ID,
      sunoOrigin: PROD_SUNO_ORIGIN,
      sunoPathPrefix: '',
      fetchImpl: (async (u: string | URL) => {
        const s = String(u)
        if (s.endsWith('/auth/session')) return okSession
        if (s.includes('/clinic')) return linkedMatchRes
        return jsonRes(403, {})
      }) as unknown as typeof fetch,
    })
    expect(forbidden?.view).toMatchObject({ kind: 'linked', patient: { kind: 'forbidden' } })

    // Linked + patient not_found
    const notFound = await handleArrowRefresh(BASE_REQ, sender, {
      ownExtensionId: OWN_ID,
      sunoOrigin: PROD_SUNO_ORIGIN,
      sunoPathPrefix: '',
      fetchImpl: (async (u: string | URL) => {
        const s = String(u)
        if (s.endsWith('/auth/session')) return okSession
        if (s.includes('/clinic')) return linkedMatchRes
        return jsonRes(200, { items: [] })
      }) as unknown as typeof fetch,
    })
    expect(notFound?.view).toMatchObject({ kind: 'linked', patient: { kind: 'not_found' } })

    // Network error -> error view
    const netErr = await handleArrowRefresh(BASE_REQ, sender, {
      ownExtensionId: OWN_ID,
      sunoOrigin: PROD_SUNO_ORIGIN,
      sunoPathPrefix: '',
      fetchImpl: (async () => {
        throw new Error('offline')
      }) as unknown as typeof fetch,
    })
    expect(netErr?.view).toEqual({ kind: 'error' })

    // Malformed contract parses fail closed
    expect(parseArrowViewer(null)).toBeNull()
    expect(parseArrowViewer({})).toBeNull()
    expect(parseArrowViewer({ principal: { slug: '' } })).toBeNull()
    expect(parseArrowViewer({ principal: { slug: 'uslugonly' } })).toEqual({
      slug: 'uslugonly',
      displayName: 'uslugonly',
      email: null,
      isImpersonating: false,
    })
    expect(parseArrowMatches(null)).toBeNull()
    expect(parseArrowMatches({ kind: 'unknown' })).toBeNull()
    expect(parseArrowMatches({ kind: 'linked', matches: 'not-array' })).toBeNull()
    expect(parseArrowMatches({ kind: 'linked', matches: [null] })).toBeNull()
    expect(parseArrowMatches({ kind: 'linked', matches: [{ orgSlug: 123 }] })).toBeNull()
    // Older API omitting lastSyncAt/lastSyncStatus defaults cleanly to null
    expect(
      parseArrowMatches({
        kind: 'linked',
        matches: [{ orgSlug: 'o1', orgName: 'Org', locationSlug: 'l1', locationName: 'Loc' }],
      }),
    ).toEqual([
      {
        orgSlug: 'o1',
        orgName: 'Org',
        locationSlug: 'l1',
        locationName: 'Loc',
        lastSyncAt: null,
        lastSyncStatus: null,
      },
    ])
    // Unexpected non-null status string maps defensively to failed + null timestamp
    expect(
      parseArrowMatches({
        kind: 'linked',
        matches: [
          {
            orgSlug: 'o1',
            orgName: 'Org',
            locationSlug: 'l1',
            locationName: 'Loc',
            lastSyncAt: '2026-12-09T18:00:00.000Z',
            lastSyncStatus: 'weird_status',
          },
        ],
      }),
    ).toEqual([
      {
        orgSlug: 'o1',
        orgName: 'Org',
        locationSlug: 'l1',
        locationName: 'Loc',
        lastSyncAt: null,
        lastSyncStatus: 'failed',
      },
    ])
    expect(parseExactEhrPatients(null, '1')).toBeNull()
    expect(parseExactEhrPatients({ items: 'bad' }, '1')).toBeNull()
    expect(parseExactEhrPatients({ items: [null] }, '1')).toBeNull()
    expect(parseExactEhrPatients({ items: [{ slug: '', ehrId: '1' }] }, '1')).toBeNull()
    expect(parseExactEhrPatients({ items: [{ slug: 'pfallback', ehrId: '1' }] }, '1')).toEqual([
      {
        slug: 'pfallback',
        displayName: 'pfallback',
        dateOfBirth: null,
        orgSlug: '',
        orgName: '',
        locationName: '',
      },
    ])
    expect(
      parseExactEhrPatients(
        { items: [{ slug: 'p1', ehrId: '1', givenName: 'Ada', familyName: 'Lovelace' }] },
        '1',
      ),
    ).toEqual([
      {
        slug: 'p1',
        displayName: 'Ada Lovelace',
        dateOfBirth: null,
        orgSlug: '',
        orgName: '',
        locationName: '',
      },
    ])
    expect(isArrowRefreshResponse(null)).toBe(false)
    expect(isArrowRefreshResponse({ requestId: 0, view: { kind: 'loading' } })).toBe(false)
    expect(isArrowRefreshResponse({ requestId: 1, view: null })).toBe(false)
    expect(isArrowRefreshResponse({ requestId: 1, view: { kind: 'bogus' } })).toBe(false)
  })

  it('enforces 4th GET guards: BH245P-3 slug check, BH245P-4 org pinning, multi-match skip, error/status mappings, timeZone validation, and appointmentId validation', async () => {
    const sender = {
      id: OWN_ID,
      frameId: 0,
      url: `${PROD_SUNO_ORIGIN}/patients/9000001`,
      tab: { id: 5 },
    }
    const okSession = jsonRes(200, {
      principal: { slug: 'u1', firstName: 'Jane', lastName: 'Doe', email: 'jane@clinic.test' },
      impersonation: null,
    })

    // isRefreshRequest validates appointmentId (null or 1..20 ASCII digits)
    expect(isRefreshRequest({ ...BASE_REQ, appointmentId: null })).toBe(true)
    expect(isRefreshRequest({ ...BASE_REQ, appointmentId: '777002' })).toBe(true)
    expect(isRefreshRequest({ ...BASE_REQ, appointmentId: '1'.repeat(20) })).toBe(true)
    expect(isRefreshRequest({ ...BASE_REQ, appointmentId: '' })).toBe(false)
    expect(isRefreshRequest({ ...BASE_REQ, appointmentId: 'abc' })).toBe(false)
    expect(isRefreshRequest({ ...BASE_REQ, appointmentId: '777-002' })).toBe(false)
    expect(isRefreshRequest({ ...BASE_REQ, appointmentId: '1'.repeat(21) })).toBe(false)
    expect(isRefreshRequest({ ...BASE_REQ, appointmentId: 777002 })).toBe(false)

    // parseLaunchLookup rejects unformattable timeZone without throwing (Bob 5cf64440 #15)
    expect(
      parseLaunchLookup({
        workspaceAvailable: true,
        visit: {
          slug: 'vis1',
          scheduledAt: '2026-12-09T15:00:00.000Z',
          timeZone: 'Mars/Olympus_Mons',
          appointmentTypeName: null,
        },
        todaysVisits: [],
      }),
    ).toBeNull()
    expect(
      parseLaunchLookup({
        workspaceAvailable: true,
        visit: null,
        todaysVisits: [
          {
            slug: 'vis1',
            scheduledAt: '2026-12-09T15:00:00.000Z',
            timeZone: 'Invalid/Zone',
            appointmentTypeName: null,
          },
        ],
      }),
    ).toBeNull()

    // BH245P-3: hostile patient slug (`..` or hyphenated) skips 4th GET with zero request issued
    for (const badSlug of ['..', '../admin', 'pat-1']) {
      const called: string[] = []
      const res = await handleArrowRefresh(BASE_REQ, sender, {
        ownExtensionId: OWN_ID,
        sunoOrigin: PROD_SUNO_ORIGIN,
        sunoPathPrefix: '',
        fetchImpl: (async (u: string | URL) => {
          const s = String(u)
          called.push(s)
          if (s.endsWith('/auth/session')) return okSession
          if (s.includes('/clinic')) {
            return jsonRes(200, {
              kind: 'linked',
              matches: [
                { orgSlug: 'org1', orgName: 'Org', locationSlug: 'loc1', locationName: 'Loc' },
              ],
            })
          }
          return jsonRes(200, {
            items: [{ slug: badSlug, ehrId: '9000001', displayFullName: 'Ada', dateOfBirth: null }],
          })
        }) as unknown as typeof fetch,
      })
      expect(res?.view).toEqual({ kind: 'error' })
      expect(called.some((u) => u.includes('/launch-lookup'))).toBe(false)
    }

    // BH245P-4 / Bob #12: two org matches, patient exists only in org2 -> 4th GET pins X-Org-Context: org2
    const pinCalls: Array<{ url: string; orgHeader: string | null }> = []
    const pinnedRes = await handleArrowRefresh(BASE_REQ, sender, {
      ownExtensionId: OWN_ID,
      sunoOrigin: PROD_SUNO_ORIGIN,
      sunoPathPrefix: '',
      fetchImpl: (async (u: string | URL, init?: RequestInit) => {
        const s = String(u)
        const orgHeader =
          (init?.headers as Record<string, string> | undefined)?.['X-Org-Context'] ?? null
        pinCalls.push({ url: s, orgHeader })
        if (s.endsWith('/auth/session')) return okSession
        if (s.includes('/clinic')) {
          return jsonRes(200, {
            kind: 'linked',
            matches: [
              { orgSlug: 'org1', orgName: 'Org 1', locationSlug: 'loc1', locationName: 'Loc 1' },
              { orgSlug: 'org2', orgName: 'Org 2', locationSlug: 'loc2', locationName: 'Loc 2' },
            ],
          })
        }
        if (s.includes('/launch-lookup')) {
          return jsonRes(200, { workspaceAvailable: true, visit: null, todaysVisits: [] })
        }
        if (orgHeader === 'org1') return jsonRes(200, { items: [] })
        return jsonRes(200, {
          items: [{ slug: 'pat2', ehrId: '9000001', displayFullName: 'Ada', dateOfBirth: null }],
        })
      }) as unknown as typeof fetch,
    })
    const lookupCall = pinCalls.find((c) => c.url.includes('/launch-lookup'))
    expect(lookupCall?.orgHeader).toBe('org2')
    expect(pinnedRes?.view).toMatchObject({
      kind: 'linked',
      patient: { kind: 'found', patients: [{ slug: 'pat2', orgSlug: 'org2' }] },
    })

    // Multi-patient match skips 4th GET completely
    const multiUrls: string[] = []
    const multiRes = await handleArrowRefresh(BASE_REQ, sender, {
      ownExtensionId: OWN_ID,
      sunoOrigin: PROD_SUNO_ORIGIN,
      sunoPathPrefix: '',
      fetchImpl: (async (u: string | URL) => {
        const s = String(u)
        multiUrls.push(s)
        if (s.endsWith('/auth/session')) return okSession
        if (s.includes('/clinic')) {
          return jsonRes(200, {
            kind: 'linked',
            matches: [
              { orgSlug: 'org1', orgName: 'Org', locationSlug: 'loc1', locationName: 'Loc' },
            ],
          })
        }
        return jsonRes(200, {
          items: [
            { slug: 'pat1', ehrId: '9000001', displayFullName: 'Ada 1', dateOfBirth: null },
            { slug: 'pat2', ehrId: '9000001', displayFullName: 'Ada 2', dateOfBirth: null },
          ],
        })
      }) as unknown as typeof fetch,
    })
    expect(multiUrls.some((u) => u.includes('/launch-lookup'))).toBe(false)
    expect(multiRes?.view).toMatchObject({
      kind: 'linked',
      patient: { kind: 'found', patients: [{ slug: 'pat1' }, { slug: 'pat2' }] },
    })

    // 4th GET status mappings: 401 -> signed_out, 403 -> no_access, 404/500/bad-timeZone/abort -> error (zero retained patient data)
    for (const [lookupRes, expected] of [
      [jsonRes(401, {}), { kind: 'signed_out' }],
      [jsonRes(403, {}), { kind: 'no_access' }],
      [jsonRes(404, {}), { kind: 'error' }],
      [jsonRes(500, {}), { kind: 'error' }],
      [
        jsonRes(200, {
          workspaceAvailable: true,
          visit: {
            slug: 'vis1',
            scheduledAt: null,
            timeZone: 'Bad/Zone',
            appointmentTypeName: null,
          },
          todaysVisits: [],
        }),
        { kind: 'error' },
      ],
    ] as const) {
      const res = await handleArrowRefresh(BASE_REQ, sender, {
        ownExtensionId: OWN_ID,
        sunoOrigin: PROD_SUNO_ORIGIN,
        sunoPathPrefix: '',
        fetchImpl: (async (u: string | URL) => {
          const s = String(u)
          if (s.endsWith('/auth/session')) return okSession
          if (s.includes('/clinic')) {
            return jsonRes(200, {
              kind: 'linked',
              matches: [
                { orgSlug: 'org1', orgName: 'Org', locationSlug: 'loc1', locationName: 'Loc' },
              ],
            })
          }
          if (s.includes('/launch-lookup')) return lookupRes
          return jsonRes(200, {
            items: [{ slug: 'pat1', ehrId: '9000001', displayFullName: 'Ada', dateOfBirth: null }],
          })
        }) as unknown as typeof fetch,
      })
      expect(res?.view).toMatchObject(expected)
      expect(JSON.stringify(res?.view)).not.toContain('Ada')
    }

    // Shared timeout aborts in-flight 4th GET cleanly -> error
    const aborted = await handleArrowRefresh(BASE_REQ, sender, {
      ownExtensionId: OWN_ID,
      sunoOrigin: PROD_SUNO_ORIGIN,
      sunoPathPrefix: '',
      timeoutMs: 25,
      fetchImpl: (async (u: string | URL, init?: RequestInit) => {
        const s = String(u)
        if (s.endsWith('/auth/session')) return okSession
        if (s.includes('/clinic')) {
          return jsonRes(200, {
            kind: 'linked',
            matches: [
              { orgSlug: 'org1', orgName: 'Org', locationSlug: 'loc1', locationName: 'Loc' },
            ],
          })
        }
        if (s.includes('/launch-lookup')) {
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
          })
        }
        return jsonRes(200, {
          items: [{ slug: 'pat1', ehrId: '9000001', displayFullName: 'Ada', dateOfBirth: null }],
        })
      }) as unknown as typeof fetch,
    })
    expect(aborted?.view).toEqual({ kind: 'error' })
  })

  it('handles HTTP 401/403/500/bad-JSON/network errors across session, clinic, and patient fetches plus bad messages', async () => {
    const { formatLinkedClinicLabel, isArrowView } = await import('../src/arrowContract.js')
    const { isRefreshRequest } = await import('../src/workerHandler.js')

    expect(formatLinkedClinicLabel([])).toBe('Clinic not connected')
    expect(
      formatLinkedClinicLabel([
        { orgSlug: 'o1', orgName: 'Org1', locationSlug: 'l1', locationName: 'Loc1' },
        { orgSlug: 'o2', orgName: 'Org2', locationSlug: 'l2', locationName: 'Loc2' },
      ]),
    ).toBe('2 linked clinics')
    expect(isArrowView({ kind: 'linked' })).toBe(true)

    // Invalid sender / request shapes
    expect(isTrustedRefreshSender(null, OWN_ID, PROD_SUNO_ORIGIN, '')).toBe(false)
    expect(isTrustedRefreshSender({ id: OWN_ID }, '', PROD_SUNO_ORIGIN, '')).toBe(false)
    expect(
      isTrustedRefreshSender(
        { id: OWN_ID, frameId: 0, url: 123, tab: { id: 1 } },
        OWN_ID,
        PROD_SUNO_ORIGIN,
        '',
      ),
    ).toBe(false)
    expect(
      isTrustedRefreshSender(
        { id: OWN_ID, frameId: 0, url: `${PROD_SUNO_ORIGIN}/p`, tab: { id: 1, url: 42 } },
        OWN_ID,
        PROD_SUNO_ORIGIN,
        '',
      ),
    ).toBe(false)

    expect(isRefreshRequest(null)).toBe(false)
    expect(isRefreshRequest({ type: 'other' })).toBe(false)
    expect(isRefreshRequest({ type: ARROW_REFRESH_TYPE, requestId: 0 })).toBe(false)
    expect(
      isRefreshRequest({ type: ARROW_REFRESH_TYPE, requestId: 1, clinicId: 1, patientId: '' }),
    ).toBe(false)
    expect(
      isRefreshRequest({
        type: ARROW_REFRESH_TYPE,
        requestId: 1,
        clinicId: '',
        patientId: '',
        sunoStaffEmail: 123,
      }),
    ).toBe(false)

    const sender = {
      id: OWN_ID,
      frameId: 0,
      url: `${PROD_SUNO_ORIGIN}/patients/9000001`,
      tab: { id: 4 },
    }
    expect(
      await handleArrowRefresh({ type: 'bad' }, sender, {
        ownExtensionId: OWN_ID,
        sunoOrigin: PROD_SUNO_ORIGIN,
        sunoPathPrefix: '',
      }),
    ).toBeNull()

    const okSession = jsonRes(200, {
      principal: { slug: 'u1', firstName: 'Jane', lastName: 'Doe', email: 'jane@clinic.test' },
      impersonation: null,
    })
    const linkedTwoLocationsSameOrg = jsonRes(200, {
      kind: 'linked',
      matches: [
        { orgSlug: 'o1', orgName: 'Org', locationSlug: 'l1', locationName: 'Loc 1' },
        { orgSlug: 'o1', orgName: 'Org', locationSlug: 'l2', locationName: 'Loc 2' },
      ],
    })
    const badJsonRes = {
      status: 200,
      ok: true,
      json: async () => {
        throw new Error('bad json')
      },
    } as unknown as Response

    // Session 401, 403, 500, bad JSON
    const s401 = await handleArrowRefresh(BASE_REQ, sender, {
      ownExtensionId: OWN_ID,
      sunoOrigin: PROD_SUNO_ORIGIN,
      sunoPathPrefix: '',
      fetchImpl: (async () => jsonRes(401, {})) as unknown as typeof fetch,
    })
    expect(s401?.view).toEqual({ kind: 'signed_out' })

    const s403 = await handleArrowRefresh(BASE_REQ, sender, {
      ownExtensionId: OWN_ID,
      sunoOrigin: PROD_SUNO_ORIGIN,
      sunoPathPrefix: '',
      fetchImpl: (async () => jsonRes(403, {})) as unknown as typeof fetch,
    })
    expect(s403?.view).toEqual({ kind: 'error' })

    const s500 = await handleArrowRefresh(BASE_REQ, sender, {
      ownExtensionId: OWN_ID,
      sunoOrigin: PROD_SUNO_ORIGIN,
      sunoPathPrefix: '',
      fetchImpl: (async () => jsonRes(500, {})) as unknown as typeof fetch,
    })
    expect(s500?.view).toEqual({ kind: 'error' })

    const sBadJson = await handleArrowRefresh(BASE_REQ, sender, {
      ownExtensionId: OWN_ID,
      sunoOrigin: PROD_SUNO_ORIGIN,
      sunoPathPrefix: '',
      fetchImpl: (async () => badJsonRes) as unknown as typeof fetch,
    })
    expect(sBadJson?.view).toEqual({ kind: 'error' })

    // Clinic 401, 403, 500, throw, bad JSON
    for (const [resp, expected] of [
      [jsonRes(401, {}), { kind: 'signed_out' }],
      [jsonRes(403, {}), { kind: 'no_access' }],
      [jsonRes(500, {}), { kind: 'error' }],
      [badJsonRes, { kind: 'error' }],
    ] as const) {
      const res = await handleArrowRefresh(BASE_REQ, sender, {
        ownExtensionId: OWN_ID,
        sunoOrigin: PROD_SUNO_ORIGIN,
        sunoPathPrefix: '',
        fetchImpl: (async (u: string | URL) =>
          String(u).endsWith('/auth/session') ? okSession : resp) as unknown as typeof fetch,
      })
      expect(res?.view).toMatchObject(expected)
    }

    const clinicThrow = await handleArrowRefresh(BASE_REQ, sender, {
      ownExtensionId: OWN_ID,
      sunoOrigin: PROD_SUNO_ORIGIN,
      sunoPathPrefix: '',
      fetchImpl: (async (u: string | URL) => {
        if (String(u).endsWith('/auth/session')) return okSession
        throw new Error('clinic net err')
      }) as unknown as typeof fetch,
    })
    expect(clinicThrow?.view).toEqual({ kind: 'error' })

    // Patient 401, 500, bad JSON, network error, and dedup same-org locations
    for (const [resp, expected] of [
      [jsonRes(401, {}), { kind: 'signed_out' }],
      [jsonRes(500, {}), { kind: 'error' }],
      [badJsonRes, { kind: 'error' }],
    ] as const) {
      const res = await handleArrowRefresh(BASE_REQ, sender, {
        ownExtensionId: OWN_ID,
        sunoOrigin: PROD_SUNO_ORIGIN,
        sunoPathPrefix: '',
        fetchImpl: (async (u: string | URL) => {
          const s = String(u)
          if (s.endsWith('/auth/session')) return okSession
          if (s.includes('/clinic')) return linkedTwoLocationsSameOrg
          return resp
        }) as unknown as typeof fetch,
      })
      expect(res?.view).toMatchObject(expected)
    }

    const patientThrow = await handleArrowRefresh(BASE_REQ, sender, {
      ownExtensionId: OWN_ID,
      sunoOrigin: PROD_SUNO_ORIGIN,
      sunoPathPrefix: '',
      fetchImpl: (async (u: string | URL) => {
        const s = String(u)
        if (s.endsWith('/auth/session')) return okSession
        if (s.includes('/clinic')) return linkedTwoLocationsSameOrg
        throw new Error('patient net err')
      }) as unknown as typeof fetch,
    })
    expect(patientThrow?.view).toEqual({ kind: 'error' })
  })
})
