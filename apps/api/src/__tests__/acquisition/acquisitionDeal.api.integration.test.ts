import express from 'express'
import session from 'express-session'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import {
  generateSlug,
  ORG_TYPE_BY_KEY,
  roleKeysForUser,
  sellerContainsForbiddenTerm,
} from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createAcquisitionDealsRouter } from '../../routes/acquisitionDeals'
import { createAcquisitionSellerRouter } from '../../routes/acquisitionSeller'
import { sessionCookieConfig } from '../../app'
import type { Principal } from '../../types/principal'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { enableFeatureForOrg } from '../helpers/seedFeatureGrant'
import { testPrincipal } from '../testPrincipal'

const run = process.env['QUIVER_INTEGRATION_DB'] === '1'
const describeOrSkip = run ? describe : describe.skip

const networkType = ORG_TYPE_BY_KEY.get('network')!.code
const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const investorType = ORG_TYPE_BY_KEY.get('investor')!.code

function makeStaffApp(getPrincipal: () => Principal | undefined) {
  const app = express()
  app.use(express.json())
  app.use(createAuditContextMiddleware(AppDataSource))
  app.use((req, _res, next) => {
    const p = getPrincipal()
    if (p != null) {
      ;(req as express.Request & { principal?: Principal }).principal = p
    }
    next()
  })
  app.use('/api/acquisition-deals', createAcquisitionDealsRouter(AppDataSource))
  return app
}

function makeSellerApp() {
  const app = express()
  app.use(express.json())
  app.use(
    session({
      name: 'quiver.acq.sid',
      secret: 'test-session-secret-at-least-32-chars!!',
      resave: false,
      saveUninitialized: false,
      cookie: { ...sessionCookieConfig, maxAge: 60_000, secure: false },
    }),
  )
  app.use('/acq', createAcquisitionSellerRouter(AppDataSource))
  return app
}

function staffPrincipal(userId: number, org: Org): Principal {
  return testPrincipal({
    userId,
    orgId: org.id,
    orgSlug: org.slug,
    isAdmin: true,
    roleKeys: roleKeysForUser(org.type, true, false),
    orgType: org.type,
    effectiveOrgId: org.id,
    effectiveOrgSlug: org.slug,
    effectiveOrgType: org.type,
  })
}

async function makeBookOrg(
  name: string,
  grant: boolean,
  opts?: { type?: number; isPracticeGroup?: boolean },
): Promise<Org> {
  const o = new Org()
  o.name = name
  o.type = opts?.type ?? networkType
  o.isHipaaCe = false
  o.isPracticeGroup = opts?.isPracticeGroup === true
  o.deactivatedAt = null
  const saved = await AppDataSource.getRepository(Org).save(o)
  if (grant) {
    await enableFeatureForOrg(AppDataSource, saved.id, 'acquisition.crm')
  }
  return saved
}

async function makeUser(org: Org): Promise<User> {
  const u = new User()
  u.slug = generateSlug()
  u.email = `acq-${generateSlug()}@example.com`
  u.firstName = 'Arrow'
  u.lastName = 'Staff'
  u.orgId = org.id
  u.isAdmin = true
  u.isProvider = false
  u.cognitoSub = null
  u.deactivatedAt = null
  u.lastLoginAt = null
  return AppDataSource.getRepository(User).save(u)
}

async function createDeal(
  app: express.Express,
  suffix: string,
): Promise<{ slug: string; body: Record<string, unknown> }> {
  const res = await request(app)
    .post('/api/acquisition-deals')
    .send({
      codename: `Codename ${suffix}`,
      legalName: `Legal ${suffix}`,
      initiationTag: 'they_initiated',
      ownerName: 'Pat Owner',
      locationCount: 2,
      states: ['OH'],
    })
    .expect(201)
  return { slug: res.body.slug as string, body: res.body as Record<string, unknown> }
}

async function advanceTo(
  app: express.Express,
  slug: string,
  target: string,
  prep?: (stage: string) => Promise<void>,
): Promise<request.Response> {
  let last = await request(app).get(`/api/acquisition-deals/${slug}`).expect(200)
  while (last.body.stage !== target) {
    if (prep != null) await prep(last.body.stage as string)
    last = await request(app).post(`/api/acquisition-deals/${slug}/advance`).expect(200)
  }
  return last
}

async function setFeatureEnabled(orgId: number, enabled: boolean): Promise<void> {
  await AppDataSource.getRepository(OrgFeatureGrant).update(
    { orgId, featureKey: 'acquisition.crm' },
    { enabled },
  )
}

describeOrSkip('acquisition deal spine (set QUIVER_INTEGRATION_DB=1)', () => {
  let principal: Principal | undefined
  let bookOrg: Org
  let staffApp: express.Express
  let sellerApp: express.Express
  let openedDataSource = false

  beforeAll(async () => {
    openedDataSource = !AppDataSource.isInitialized
    if (openedDataSource) {
      await AppDataSource.initialize()
      await AppDataSource.runMigrations()
    }
    bookOrg = await makeBookOrg(`Acq CRM ${generateSlug()}`, true)
    const user = await makeUser(bookOrg)
    principal = staffPrincipal(user.id, bookOrg)
    staffApp = makeStaffApp(() => principal)
    sellerApp = makeSellerApp()
  })

  afterAll(async () => {
    if (openedDataSource && AppDataSource.isInitialized) {
      await AppDataSource.destroy()
    }
  })

  it('creates two deals on Market Participant / Active and seeds two DD steps', async () => {
    const a = await createDeal(staffApp, 'A')
    const b = await createDeal(staffApp, 'B')
    expect(a.body.stage).toBe('market_participant')
    expect(a.body.status).toBe('active')
    expect(a.body.rofrDisposition).toBe('unknown')
    expect(a.body.apexInvited).toBe(false)
    expect(Array.isArray(a.body.ddSteps)).toBe(true)
    expect((a.body.ddSteps as { title: string; posture: string }[]).map((s) => s.title)).toEqual([
      'Confirm identity / contacts',
      'Engage legal / accounting',
    ])
    expect((a.body.ddSteps as { posture: string }[])[0]?.posture).toBe('run_now')
    expect((a.body.ddSteps as { posture: string }[])[1]?.posture).toBe('queue')
    expect(a.body).not.toHaveProperty('ownerPracticeSlug')
    expect(a.body).not.toHaveProperty('orgId')

    const board = await request(staffApp).get('/api/acquisition-deals/board').expect(200)
    const mp = board.body.columns.find((c: { stage: string }) => c.stage === 'market_participant')
    const slugs = (mp.cards as { slug: string }[]).map((c) => c.slug)
    expect(slugs).toEqual(expect.arrayContaining([a.slug, b.slug]))
    expect(board.body.columns.map((c: { stage: string }) => c.stage)).toEqual([
      'market_participant',
      'screened',
      'lead_target',
      'qualified_pre_loi',
      'rofr_wait',
      'due_diligence',
      'close',
    ])
    expect(JSON.stringify(board.body).toLowerCase()).not.toContain('purgatory')
  })

  it('None path skips ROFR wait; Unknown with zero children cannot skip to DD', async () => {
    const { slug } = await createDeal(staffApp, 'None')
    await advanceTo(staffApp, slug, 'qualified_pre_loi')

    await request(staffApp).post(`/api/acquisition-deals/${slug}/advance`).expect(422)

    await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}`)
      .send({ loiSigned: 'yes', loiSignedOn: '2026-09-01' })
      .expect(200)

    const unknownAdvance = await request(staffApp)
      .post(`/api/acquisition-deals/${slug}/advance`)
      .expect(200)
    expect(unknownAdvance.body.stage).toBe('rofr_wait')

    await request(staffApp).post(`/api/acquisition-deals/${slug}/move-back`).expect(200)
    await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}`)
      .send({ rofrDisposition: 'none' })
      .expect(200)
    const noneAdvance = await request(staffApp)
      .post(`/api/acquisition-deals/${slug}/advance`)
      .expect(200)
    expect(noneAdvance.body.stage).toBe('due_diligence')
    expect(noneAdvance.body.slug).toBe(slug)

    const closed = await request(staffApp)
      .post(`/api/acquisition-deals/${slug}/advance`)
      .expect(200)
    expect(closed.body.stage).toBe('close')
    expect(closed.body.slug).toBe(slug)
  })

  it('Present path stays in ROFR wait until both children are Waived, then DD → Close', async () => {
    const { slug } = await createDeal(staffApp, 'Present')
    await advanceTo(staffApp, slug, 'qualified_pre_loi')
    await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}`)
      .send({ loiSigned: 'yes', loiSignedOn: '2026-09-01' })
      .expect(200)
    const first = await request(staffApp)
      .post(`/api/acquisition-deals/${slug}/rofrs`)
      .send({ holder: 'Bank One', trigger: 'loan' })
      .expect(201)
    expect(first.body.rofrDisposition).toBe('present')
    const second = await request(staffApp)
      .post(`/api/acquisition-deals/${slug}/rofrs`)
      .send({ holder: 'Supplier Co', trigger: 'supply' })
      .expect(201)
    const rofrs = second.body.rofrs as { slug: string; status: string }[]
    expect(rofrs).toHaveLength(2)

    const toWait = await request(staffApp)
      .post(`/api/acquisition-deals/${slug}/advance`)
      .expect(200)
    expect(toWait.body.stage).toBe('rofr_wait')
    await request(staffApp).post(`/api/acquisition-deals/${slug}/advance`).expect(422)

    await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}/rofrs/${rofrs[0]!.slug}`)
      .send({ status: 'waived' })
      .expect(200)
    await request(staffApp).post(`/api/acquisition-deals/${slug}/advance`).expect(422)
    await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}/rofrs/${rofrs[1]!.slug}`)
      .send({ status: 'waived' })
      .expect(200)
    const toDd = await request(staffApp).post(`/api/acquisition-deals/${slug}/advance`).expect(200)
    expect(toDd.body.stage).toBe('due_diligence')
    const toClose = await request(staffApp)
      .post(`/api/acquisition-deals/${slug}/advance`)
      .expect(200)
    expect(toClose.body.stage).toBe('close')
    expect(toClose.body.slug).toBe(slug)
  })

  it('On Hold does not change the column; Passed-Dead + revisit stays on the same stage', async () => {
    const { slug } = await createDeal(staffApp, 'Hold')
    await request(staffApp).post(`/api/acquisition-deals/${slug}/advance`).expect(200)
    const held = await request(staffApp)
      .post(`/api/acquisition-deals/${slug}/status`)
      .send({ status: 'on_hold' })
      .expect(200)
    expect(held.body.status).toBe('on_hold')
    expect(held.body.stage).toBe('screened')

    const dead = await request(staffApp)
      .post(`/api/acquisition-deals/${slug}/status`)
      .send({ status: 'passed_dead', reason: 'Not a fit', revisit: true })
      .expect(200)
    expect(dead.body.status).toBe('passed_dead')
    expect(dead.body.passedDeadReason).toBe('Not a fit')
    expect(dead.body.revisit).toBe(true)
    expect(dead.body.stage).toBe('screened')
  })

  it('exercising a ROFR sets Passed-Dead and refuses Active in DD or Close', async () => {
    const { slug } = await createDeal(staffApp, 'Ex')
    const added = await request(staffApp)
      .post(`/api/acquisition-deals/${slug}/rofrs`)
      .send({ holder: 'Lender', trigger: 'loan' })
      .expect(201)
    const rofrSlug = added.body.rofrs[0].slug as string
    const exercised = await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}/rofrs/${rofrSlug}`)
      .send({ status: 'exercised' })
      .expect(200)
    expect(exercised.body.status).toBe('passed_dead')
    expect(exercised.body.passedDeadReason).toBe('ROFR exercised')

    await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}`)
      .send({ loiSigned: 'yes', loiSignedOn: '2026-09-01', rofrDisposition: 'present' })
    await advanceTo(staffApp, slug, 'rofr_wait')
    await request(staffApp)
      .post(`/api/acquisition-deals/${slug}/status`)
      .send({ status: 'active' })
      .expect(200)
    await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}/rofrs/${rofrSlug}`)
      .send({ status: 'waived' })
      .expect(200)
    // re-exercise then try to force DD
    await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}/rofrs/${rofrSlug}`)
      .send({ status: 'exercised' })
      .expect(200)
    await request(staffApp).post(`/api/acquisition-deals/${slug}/advance`).expect(422)

    const { slug: ddSlug } = await createDeal(staffApp, 'ExDd')
    const addedDd = await request(staffApp)
      .post(`/api/acquisition-deals/${ddSlug}/rofrs`)
      .send({ holder: 'Lender 2', trigger: 'loan' })
      .expect(201)
    const ddRofr = addedDd.body.rofrs[0].slug as string
    await request(staffApp)
      .patch(`/api/acquisition-deals/${ddSlug}`)
      .send({ loiSigned: 'yes', loiSignedOn: '2026-09-01' })
      .expect(200)
    await advanceTo(staffApp, ddSlug, 'rofr_wait')
    await request(staffApp)
      .patch(`/api/acquisition-deals/${ddSlug}/rofrs/${ddRofr}`)
      .send({ status: 'waived' })
      .expect(200)
    const inDd = await request(staffApp)
      .post(`/api/acquisition-deals/${ddSlug}/advance`)
      .expect(200)
    expect(inDd.body.stage).toBe('due_diligence')
    await request(staffApp)
      .patch(`/api/acquisition-deals/${ddSlug}/rofrs/${ddRofr}`)
      .send({ status: 'exercised' })
      .expect(200)
    await request(staffApp)
      .post(`/api/acquisition-deals/${ddSlug}/status`)
      .send({ status: 'active' })
      .expect(422)
  })

  it('cannot set disposition None while a ROFR child exists', async () => {
    const { slug } = await createDeal(staffApp, 'NoneKids')
    await request(staffApp)
      .post(`/api/acquisition-deals/${slug}/rofrs`)
      .send({ holder: 'Bank', trigger: 'loan' })
      .expect(201)
    await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}`)
      .send({ rofrDisposition: 'none' })
      .expect(422)
  })

  it('Relapsed stays blocking until staff sets Notice due again', async () => {
    const { slug } = await createDeal(staffApp, 'Rel')
    const added = await request(staffApp)
      .post(`/api/acquisition-deals/${slug}/rofrs`)
      .send({ holder: 'Holder', trigger: 'other' })
      .expect(201)
    const rofrSlug = added.body.rofrs[0].slug as string
    await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}/rofrs/${rofrSlug}`)
      .send({ status: 'relapsed' })
      .expect(200)
    await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}/rofrs/${rofrSlug}`)
      .send({ status: 'waived' })
      .expect(422)
    const reset = await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}/rofrs/${rofrSlug}`)
      .send({ status: 'notice_due', noticeOn: '2026-10-01' })
      .expect(200)
    expect(reset.body.rofrs[0].status).toBe('notice_due')
    expect(reset.body.rofrs[0].blocking).toBe(true)
  })

  it('run-now DD can go done before the DD column; queued cannot', async () => {
    const { slug } = await createDeal(staffApp, 'DD')
    await advanceTo(staffApp, slug, 'qualified_pre_loi')
    await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}`)
      .send({ loiSigned: 'yes', loiSignedOn: '2026-09-01' })
      .expect(200)
    const wait = await request(staffApp).post(`/api/acquisition-deals/${slug}/advance`).expect(200)
    expect(wait.body.stage).toBe('rofr_wait')
    const runNow = wait.body.ddSteps.find((s: { posture: string }) => s.posture === 'run_now')
    const queued = wait.body.ddSteps.find((s: { posture: string }) => s.posture === 'queue')
    await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}/dd-steps/${runNow.slug}`)
      .send({ status: 'in_progress' })
      .expect(200)
    await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}/dd-steps/${runNow.slug}`)
      .send({ status: 'done' })
      .expect(200)
    await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}/dd-steps/${queued.slug}`)
      .send({ status: 'in_progress' })
      .expect(422)
    await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}/dd-steps/${queued.slug}`)
      .send({ status: 'done' })
      .expect(422)
    await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}`)
      .send({ rofrDisposition: 'none' })
      .expect(200)
    const dd = await request(staffApp).post(`/api/acquisition-deals/${slug}/advance`).expect(200)
    expect(dd.body.stage).toBe('due_diligence')
    await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}/dd-steps/${queued.slug}`)
      .send({ status: 'in_progress' })
      .expect(200)
  })

  it('never-invited deal still reaches Close without setting Closed; invite from Lead/Target', async () => {
    const { slug } = await createDeal(staffApp, 'ZeroApex')
    await advanceTo(staffApp, slug, 'qualified_pre_loi')
    await request(staffApp)
      .patch(`/api/acquisition-deals/${slug}`)
      .send({ loiSigned: 'yes', loiSignedOn: '2026-09-01', rofrDisposition: 'none' })
      .expect(200)
    const close = await advanceTo(staffApp, slug, 'close')
    expect(close.body.apexInvited).toBe(false)
    expect(close.body.stage).toBe('close')
    expect(close.body.status).toBe('active')
    expect(close.body.status).not.toBe('closed')
    const marked = await request(staffApp)
      .post(`/api/acquisition-deals/${slug}/status`)
      .send({ status: 'closed' })
      .expect(200)
    expect(marked.body.stage).toBe('close')
    expect(marked.body.status).toBe('closed')

    const early = await createDeal(staffApp, 'CloseEarly')
    expect(early.body.stage).toBe('market_participant')
    const closedEarly = await request(staffApp)
      .post(`/api/acquisition-deals/${early.slug}/status`)
      .send({ status: 'closed' })
      .expect(200)
    expect(closedEarly.body.stage).toBe('market_participant')
    expect(closedEarly.body.status).toBe('closed')

    const invited = await createDeal(staffApp, 'Seller')
    const tooEarlyMp = await request(staffApp)
      .post(`/api/acquisition-deals/${invited.slug}/apex-invite`)
      .expect(422)
    expect(tooEarlyMp.body.code).toBe('invite_too_early')
    await request(staffApp).post(`/api/acquisition-deals/${invited.slug}/advance`).expect(200)
    const tooEarlyScreened = await request(staffApp)
      .post(`/api/acquisition-deals/${invited.slug}/apex-invite`)
      .expect(422)
    expect(tooEarlyScreened.body.code).toBe('invite_too_early')
    await request(staffApp).post(`/api/acquisition-deals/${invited.slug}/advance`).expect(200)
    const invite = await request(staffApp)
      .post(`/api/acquisition-deals/${invited.slug}/apex-invite`)
      .expect(201)
    expect(invite.body.inviteUrl).toContain('/s/')
    expect(invite.body.inviteUrl).not.toMatch(/rofr|purgatory|qualified|market-participant/i)
    const token = new URL(invite.body.inviteUrl as string).searchParams.get('t')
    expect(token).toBeTruthy()

    const agent = request.agent(sellerApp)
    const claimed = await agent.post('/acq/claim').send({ token }).expect(200)
    expect(claimed.body.chrome).toBeDefined()
    expect(claimed.body.chrome.title).toBe('Getting acquainted')
    const leaked = sellerContainsForbiddenTerm(JSON.stringify(claimed.body))
    expect(leaked).toBeNull()
    expect(claimed.body).not.toHaveProperty('stage')
    expect(claimed.body).not.toHaveProperty('notes')

    const idle = await agent.get('/acq/deal').expect(200)
    expect(idle.body.chrome.title).toBe('Getting acquainted')
    const markedNda = await request(staffApp)
      .patch(`/api/acquisition-deals/${invited.slug}`)
      .send({ ndaRequesting: true })
      .expect(200)
    expect(markedNda.body.ndaRequesting).toBe(true)
    const asking = await agent.get('/acq/deal').expect(200)
    expect(asking.body.chrome.title).toBe('Confidentiality')
    await request(staffApp)
      .patch(`/api/acquisition-deals/${invited.slug}`)
      .send({ ndaRequesting: false })
      .expect(200)
    const back = await agent.get('/acq/deal').expect(200)
    expect(back.body.chrome.title).toBe('Getting acquainted')

    await agent.patch('/acq/deal').send({ stage: 'close' }).expect(403)
    await agent.patch('/acq/deal').send({ status: 'closed' }).expect(403)
    await agent.patch('/acq/deal').send({ rofrDisposition: 'none' }).expect(403)
    await agent.patch('/acq/deal').send({ notes: 'secret' }).expect(403)
    await agent.patch('/acq/deal').send({ loiSigned: 'yes' }).expect(403)
    await agent.patch('/acq/deal').send({ ndaRequesting: true }).expect(403)
    const patched = await agent
      .patch('/acq/deal')
      .send({ legalName: 'Confirmed Practice', primarySellerContactName: 'Sam Seller' })
      .expect(200)
    expect(patched.body.legalName).toBe('Confirmed Practice')
    expect(patched.body.nextSentence).toContain('Arrow will review')
    const after = await request(staffApp).get(`/api/acquisition-deals/${invited.slug}`).expect(200)
    expect(after.body.stage).toBe('lead_target')
    expect(after.body.legalName).toBe('Confirmed Practice')

    await request(staffApp)
      .post(`/api/acquisition-deals/${invited.slug}/apex-invite/revoke`)
      .expect(200)
    await agent.get('/acq/deal').expect(404)
    await agent.post('/acq/claim').send({ token }).expect(404)
  })

  it('staff router: unauth 401, bad create 400, missing slug 404', async () => {
    const unauth = makeStaffApp(() => undefined)
    const noPrincipal = await request(unauth).get('/api/acquisition-deals/board')
    expect(noPrincipal.status).toBe(401)
    expect(noPrincipal.body.type).toBe('/problems/auth-required')

    const bad = await request(staffApp).post('/api/acquisition-deals').send({})
    expect(bad.status).toBe(400)
    expect(bad.body.type).toBe('/problems/bad-request')

    const missing = await request(staffApp).get('/api/acquisition-deals/zzzznotadeal0000000001')
    expect(missing.status).toBe(404)
    expect(missing.body.type).toBe('/problems/not-found')
  })

  it('flag off makes staff deal routes 404, not 403', async () => {
    const org = await makeBookOrg(`Acq Off ${generateSlug()}`, false)
    const user = await makeUser(org)
    const denied = makeStaffApp(() => staffPrincipal(user.id, org))
    const board = await request(denied).get('/api/acquisition-deals/board')
    expect(board.status).toBe(404)
    expect(board.status).not.toBe(403)
    expect(board.body.type).toBe('/problems/not-found')
    const created = await request(denied).post('/api/acquisition-deals').send({
      codename: 'Nope',
      legalName: 'Nope LLC',
      initiationTag: 'we_initiated',
    })
    expect(created.status).toBe(404)
    expect(created.status).not.toBe(403)
    expect(created.body.slug).toBeUndefined()
  })

  it('claimed Apex session survives staff flag-off until revoke', async () => {
    const invited = await createDeal(staffApp, 'FlagOffSeller')
    await request(staffApp).post(`/api/acquisition-deals/${invited.slug}/advance`).expect(200)
    await request(staffApp).post(`/api/acquisition-deals/${invited.slug}/advance`).expect(200)
    const invite = await request(staffApp)
      .post(`/api/acquisition-deals/${invited.slug}/apex-invite`)
      .expect(201)
    const token = new URL(invite.body.inviteUrl as string).searchParams.get('t')
    const agent = request.agent(sellerApp)
    await agent.post('/acq/claim').send({ token }).expect(200)

    await setFeatureEnabled(bookOrg.id, false)
    const staffOff = await request(staffApp).get('/api/acquisition-deals/board')
    expect(staffOff.status).toBe(404)
    expect(staffOff.status).not.toBe(403)
    const sellerLive = await agent.get('/acq/deal')
    expect(sellerLive.status).toBe(200)
    expect(sellerLive.body.chrome.title).toBe('Getting acquainted')

    await setFeatureEnabled(bookOrg.id, true)
    await request(staffApp)
      .post(`/api/acquisition-deals/${invited.slug}/apex-invite/revoke`)
      .expect(200)
    await agent.get('/acq/deal').expect(404)
  })

  it('scopes the book to the effective Network org; other orgs 404', async () => {
    const other = await makeBookOrg(`Acq Other ${generateSlug()}`, true)
    const otherUser = await makeUser(other)
    const otherApp = makeStaffApp(() => staffPrincipal(otherUser.id, other))
    const created = await createDeal(staffApp, 'Scoped')
    await request(otherApp).get(`/api/acquisition-deals/${created.slug}`).expect(404)
    const otherBoard = await request(otherApp).get('/api/acquisition-deals/board').expect(200)
    const slugs = (otherBoard.body.columns as { cards: { slug: string }[] }[]).flatMap((c) =>
      c.cards.map((card) => card.slug),
    )
    expect(slugs).not.toContain(created.slug)
    expect(created.body).not.toHaveProperty('orgId')
    expect(created.body).not.toHaveProperty('ownerPracticeSlug')

    const practice = await makeBookOrg(`Acq Practice ${generateSlug()}`, true, {
      type: practiceType,
    })
    const practiceUser = await makeUser(practice)
    const practiceApp = makeStaffApp(() => staffPrincipal(practiceUser.id, practice))
    await request(practiceApp).get('/api/acquisition-deals/board').expect(404)
    await request(practiceApp)
      .post('/api/acquisition-deals')
      .send({
        codename: 'Practice book',
        legalName: 'No',
        initiationTag: 'we_initiated',
      })
      .expect(404)

    const group = await makeBookOrg(`Acq Group ${generateSlug()}`, true, {
      type: networkType,
      isPracticeGroup: true,
    })
    const groupUser = await makeUser(group)
    const groupApp = makeStaffApp(() => staffPrincipal(groupUser.id, group))
    await request(groupApp).get('/api/acquisition-deals/board').expect(404)
    await request(groupApp)
      .post('/api/acquisition-deals')
      .send({
        codename: 'Group book',
        legalName: 'No',
        initiationTag: 'we_initiated',
      })
      .expect(404)

    const investor = await makeBookOrg(`Acq Investor ${generateSlug()}`, true, {
      type: investorType,
    })
    const investorUser = await makeUser(investor)
    const investorApp = makeStaffApp(() => staffPrincipal(investorUser.id, investor))
    const investorDeal = await request(investorApp)
      .post('/api/acquisition-deals')
      .send({
        codename: 'Investor book',
        legalName: 'Inv LLC',
        initiationTag: 'we_initiated',
      })
      .expect(201)
    expect(investorDeal.body).not.toHaveProperty('orgId')
    const investorBoard = await request(investorApp).get('/api/acquisition-deals/board').expect(200)
    const investorSlugs = (investorBoard.body.columns as { cards: { slug: string }[] }[]).flatMap(
      (c) => c.cards.map((card) => card.slug),
    )
    expect(investorSlugs).toContain(investorDeal.body.slug)
    expect(investorSlugs).not.toContain(created.slug)
    await request(staffApp).get(`/api/acquisition-deals/${investorDeal.body.slug}`).expect(404)
  })
})
