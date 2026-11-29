import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { APP_ORIGIN } from '../src/classify.js'
import { extractIdentity } from '../src/classify.js'
import { staffFromBridgeEvent, USERS_ME_MESSAGE_TYPE } from '../src/bridge.js'
import { mountSidecarPanel } from '../src/panel.js'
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
  it('keep allowlisted staff/practice fields and drops banned extras', () => {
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

  it('does not leak banned extras into the panel', () => {
    const identity = extractIdentity(mapUsersMeCache(dirtyUsersMe()))
    const host = mountSidecarPanel(document, {
      kind: 'ready',
      originOk: true,
      session: 'signed_in',
      route: '/patients',
      params: {},
      extras: {},
      identity,
    })
    const text = host.shadowRoot?.textContent ?? ''
    expect(text).toContain('observed')
    expect(text).toContain('staff-syn-1')
    expect(text).toContain('pat@example.test')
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
  it('accepts the locked origin and ignores others', () => {
    const ok = staffFromBridgeEvent(
      new MessageEvent('message', {
        origin: APP_ORIGIN,
        data: { type: USERS_ME_MESSAGE_TYPE, payload: dirtyUsersMe() },
      }),
    )
    expect(ok?.staffId).toBe('staff-syn-1')

    const rejected = staffFromBridgeEvent(
      new MessageEvent('message', {
        origin: 'https://example.com',
        data: { type: USERS_ME_MESSAGE_TYPE, payload: dirtyUsersMe() },
      }),
    )
    expect(rejected).toBeNull()
  })
})

describe('Ask B source bans', () => {
  it('does not mention the Partner API host, secret-vendor keys, or network constructors', () => {
    const dir = path.join(process.cwd(), 'src')
    const files = readdirSync(dir).filter((name) => name.endsWith('.ts'))
    const read = (name: string) => readFileSync(path.join(dir, name), 'utf8')
    const worker = read('worker.ts')
    const rest = files
      .filter((name) => name !== 'worker.ts')
      .map((name) => read(name))
      .join('\n')
    const joined = `${worker}\n${rest}`
    expect(joined).not.toContain(['prod', 'suno', 'tech'].join('.'))
    expect(joined.toLowerCase()).not.toContain(['docu', 'mo'].join(''))
    expect(rest).not.toContain('fet' + 'ch(')
    expect(worker).toContain('fet' + 'ch(')
    expect(worker).toContain('ARROW_API_ORIGIN')
    expect(read('arrowConfig.ts')).toContain('http://localhost:3000')
    expect(joined).not.toContain('XMLHttp' + 'Request')
    expect(joined).not.toContain('Web' + 'Socket')
    expect(joined).not.toContain('Event' + 'Source')
  })
})
