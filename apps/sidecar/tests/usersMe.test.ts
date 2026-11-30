import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { staffFromBridgeEvent, USERS_ME_MESSAGE_TYPE } from '../src/bridge.js'
import { APP_ORIGIN, extractIdentity } from '../src/classify.js'
import { clearSidecarPanel, mountSidecarPanel } from '../src/panel.js'
import { composeIdentitySignals, mapUsersMeCache } from '../src/usersMe.js'

const BANNED_ROLE = 'synthetic-role-dump'
const BANNED_GROUP = 'synthetic-group-dump'
const BANNED_JWT = 'header.payload.sig'
const BANNED_ACCOUNT = 'should-not-appear-account-key'

function dirtyUsersMe(): Record<string, unknown> {
  const secretKey = ['docu', 'mo_account_key'].join('')
  return {
    id: 'staff-syn-1',
    email: 'pat@example.test',
    first_name: 'Pat',
    last_name: 'Example',
    role: BANNED_ROLE,
    groups: [{ name: BANNED_GROUP }],
    practice: { id: 'prac-syn-2', name: 'Synthetic Staff Practice' },
    default_clinic: {
      id: 'clinic-hidden',
      [secretKey]: BANNED_ACCOUNT,
    },
    jwt: BANNED_JWT,
  }
}

describe('mapUsersMeCache', () => {
  it('keeps allowlisted staff/practice fields and drops banned extras', () => {
    const mapped = mapUsersMeCache(dirtyUsersMe())
    expect(mapped).toEqual({
      staffId: 'staff-syn-1',
      staffEmail: 'pat@example.test',
      staff: 'Pat Example',
      practiceId: 'prac-syn-2',
      practice: 'Synthetic Staff Practice',
    })
    const dumped = JSON.stringify(mapped)
    expect(dumped).not.toContain(BANNED_ROLE)
    expect(dumped).not.toContain(BANNED_GROUP)
    expect(dumped).not.toContain(BANNED_JWT)
    expect(dumped).not.toContain(BANNED_ACCOUNT)
    expect(dumped).not.toContain('clinic-hidden')
  })

  it('does not leak banned extras or raw Suno staff info into the panel', () => {
    clearSidecarPanel(document)
    const identity = extractIdentity(mapUsersMeCache(dirtyUsersMe()))
    const host = mountSidecarPanel(document, {
      kind: 'ready',
      originOk: true,
      session: 'signed_in',
      route: '/patients',
      params: {},
      identity,
    })
    const text = host.shadowRoot?.textContent ?? ''
    expect(text).not.toContain('staff-syn-1')
    expect(text).not.toContain('pat@example.test')
    expect(text).not.toContain(BANNED_ROLE)
    expect(text).not.toContain(BANNED_GROUP)
    expect(text).not.toContain(BANNED_JWT)
    expect(text).not.toContain(BANNED_ACCOUNT)
  })

  it('returns empty for a missing cache', () => {
    expect(mapUsersMeCache(null)).toEqual({})
    expect(mapUsersMeCache(undefined)).toEqual({})
  })
})

describe('composeIdentitySignals', () => {
  it('lets Ask A practice win and keeps Ask B staff', () => {
    expect(
      composeIdentitySignals(
        { practice: 'From Clinic', practiceId: 'a-1', clinicId: 'c-1' },
        {
          staff: 'Pat Example',
          staffId: 's-1',
          staffEmail: 'pat@example.test',
          practice: 'From Me',
        },
      ),
    ).toEqual({
      practice: 'From Clinic',
      practiceId: 'a-1',
      clinicId: 'c-1',
      staff: 'Pat Example',
      staffId: 's-1',
      staffEmail: 'pat@example.test',
    })
  })
})

describe('staffFromBridgeEvent', () => {
  it('accepts the channel origin from the same window and rejects other origins, sources, or malformed messages (BH243C-1)', () => {
    const ok = staffFromBridgeEvent(
      new MessageEvent('message', {
        origin: APP_ORIGIN,
        source: window,
        data: { type: USERS_ME_MESSAGE_TYPE, payload: dirtyUsersMe() },
      }),
    )
    expect(ok?.staffId).toBe('staff-syn-1')

    // Missing source (null) on same origin -> rejected
    expect(
      staffFromBridgeEvent(
        new MessageEvent('message', {
          origin: APP_ORIGIN,
          data: { type: USERS_ME_MESSAGE_TYPE, payload: dirtyUsersMe() },
        }),
      ),
    ).toBeNull()

    // Different window / iframe on the same origin -> rejected
    const otherFrame = document.createElement('iframe')
    document.body.append(otherFrame)
    expect(
      staffFromBridgeEvent(
        new MessageEvent('message', {
          origin: APP_ORIGIN,
          source: otherFrame.contentWindow,
          data: { type: USERS_ME_MESSAGE_TYPE, payload: dirtyUsersMe() },
        }),
      ),
    ).toBeNull()
    otherFrame.remove()

    expect(
      staffFromBridgeEvent(
        new MessageEvent('message', {
          origin: 'https://example.com',
          source: window,
          data: { type: USERS_ME_MESSAGE_TYPE, payload: dirtyUsersMe() },
        }),
      ),
    ).toBeNull()

    expect(
      staffFromBridgeEvent(
        new MessageEvent('message', {
          origin: APP_ORIGIN,
          source: window,
          data: { type: 'other-type', payload: dirtyUsersMe() },
        }),
      ),
    ).toBeNull()
  })
})

describe('Ask B source bans', () => {
  it('does not mention the Partner API host, secret-vendor keys, or network constructors outside workerHandler', () => {
    const dir = path.join(process.cwd(), 'src')
    const files = readdirSync(dir).filter((name) => name.endsWith('.ts'))
    const read = (name: string) => readFileSync(path.join(dir, name), 'utf8')
    const workerHandler = read('workerHandler.ts')
    const rest = files
      .filter((name) => name !== 'workerHandler.ts')
      .map((name) => read(name))
      .join('\n')
    const joined = `${workerHandler}\n${rest}`
    expect(joined).not.toContain(['prod', 'suno', 'tech'].join('.'))
    expect(joined.toLowerCase()).not.toContain(['docu', 'mo'].join(''))
    expect(rest).not.toContain('fet' + 'ch(')
    expect(workerHandler).toContain('ARROW_API_ORIGIN')
    expect(joined).not.toContain('XMLHttp' + 'Request')
    expect(joined).not.toContain('Web' + 'Socket')
    expect(joined).not.toContain('Event' + 'Source')
  })
})
