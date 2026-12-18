const assert = require('node:assert/strict')
const loadTypeScript = require('./load-typescript.cjs')

const OWNER_ID = '17841429175897823'
const STRANGER_ID = '999888777666'

function makeDb() {
  const users = [{
    id: OWNER_ID,
    username: 'studyy.wallah',
    access_token: 'EAAowner',
    business_account_id: OWNER_ID,
    page_id: OWNER_ID,
    groq_auto_reply_enabled: true,
    ai_context: '{}',
  }]
  const upserts = []

  const db = {
    users,
    upserts,
    from(table) {
      const filters = []
      let single = false
      return {
        select() { return this },
        eq(k, v) { filters.push((r) => String(r[k]) === String(v)); return this },
        or() { return this },
        order() { return this },
        limit() { return this },
        upsert(row) {
          upserts.push({ table, row })
          return Promise.resolve({ data: [row], error: null })
        },
        update() { return this },
        insert(row) { upserts.push({ table, row }); return Promise.resolve({ data: [row], error: null }) },
        delete() { return this },
        single() { single = true; return this },
        maybeSingle() { single = true; return this },
        then(resolve) {
          const rows = (table === 'users' ? users : []).filter((r) => filters.every((f) => f(r)))
          return resolve({ data: single ? rows[0] || null : rows, error: null })
        },
      }
    },
  }
  return db
}

function makeReq(method, url, token, body) {
  return {
    method,
    nextUrl: new URL(url),
    cookies: { get: (name) => name === 'insta_session' && token ? { value: token } : undefined },
    headers: {
      get: (name) => (name.toLowerCase() === 'content-type' && body !== undefined ? 'application/json' : null),
    },
    json: async () => body,
  }
}

async function run() {
  process.env.INSTAGRAM_APP_SECRET = 'sec_test_123'
  process.env.OWNER_INSTAGRAM_USER_ID = OWNER_ID
  process.env.NEXT_PUBLIC_INSTAGRAM_APP_ID = 'app123'
  process.env.NEXT_PUBLIC_META_CONFIG_ID = 'cfg123'
  process.env.NEXT_PUBLIC_INSTAGRAM_REDIRECT_URI = 'https://example.com/api/instagram/callback'

  const db = makeDb()
  const nextResponse = {
    json: (data, options) => {
      const cookiesSet = {}
      return {
        data,
        status: options?.status || 200,
        cookies: { set(name, val) { cookiesSet[name] = val } },
        cookiesSet,
      }
    },
  }

  const mocks = {
    'next/server': { NextResponse: nextResponse },
    '@/lib/supabase-server': { getSupabaseServerClient: async () => db },
    '@/lib/supabase-migrate': { ensureSchema: async () => {} },
  }
  mocks['./supabase-server'] = mocks['@/lib/supabase-server']
  const load = loadTypeScript(mocks)

  const { setInstagramSession } = load('lib/instagram-session.ts')
  let ownerCookie = ''
  let strangerCookie = ''
  setInstagramSession({ cookies: { set: (_, val) => { ownerCookie = val } } }, OWNER_ID, 3600)
  setInstagramSession({ cookies: { set: (_, val) => { strangerCookie = val } } }, STRANGER_ID, 3600)

  const protectedRoutes = [
    [load('app/api/dashboard/stats/route.ts').GET, `https://app.test/api/dashboard/stats?userId=${OWNER_ID}`],
    [load('app/api/groq/auto-reply/route.ts').GET, `https://app.test/api/groq/auto-reply?userId=${OWNER_ID}`],
    [load('app/api/ice-breakers/route.ts').GET, `https://app.test/api/ice-breakers?userId=${OWNER_ID}`],
    [load('app/api/inbox/conversations/route.ts').GET, `https://app.test/api/inbox/conversations?userId=${OWNER_ID}`],
    [load('app/api/inbox/messages/route.ts').GET, 'https://app.test/api/inbox/messages?conversationId=conv-1'],
    [load('app/api/instagram/media/route.ts').GET, `https://app.test/api/instagram/media?userId=${OWNER_ID}`],
    [load('app/api/instagram/health/route.ts').GET, 'https://app.test/api/instagram/health'],
    [load('app/api/instagram/session/route.ts').GET, 'https://app.test/api/instagram/session'],
    [load('app/api/automations/route.ts').GET, `https://app.test/api/automations?userId=${OWNER_ID}`],
  ]

  // 1. All protected endpoints reject unauthenticated callers with 401
  for (const [handler, url] of protectedRoutes) {
    const res = await handler(makeReq('GET', url, null))
    assert.equal(res.status, 401, `Expected 401 without cookie for ${url}`)
  }

  // 2. Write routes reject unauthenticated callers with 401 and reject non-owner cookie with 403
  const sendRoute = load('app/api/inbox/send/route.ts').POST
  const msgRoute = load('app/api/instagram/send-message/route.ts').POST
  const groqPut = load('app/api/groq/auto-reply/route.ts').PUT

  assert.equal((await sendRoute(makeReq('POST', 'https://app.test/api/inbox/send', null, { userId: OWNER_ID, recipientId: '1', message: 'hi' }))).status, 401)
  assert.equal((await sendRoute(makeReq('POST', 'https://app.test/api/inbox/send', strangerCookie, { userId: STRANGER_ID, recipientId: '1', message: 'hi' }))).status, 403)
  assert.equal((await msgRoute(makeReq('POST', 'https://app.test/api/instagram/send-message', strangerCookie, { user_id: STRANGER_ID, recipient_id: '1', message: 'hi' }))).status, 403)
  assert.equal((await groqPut(makeReq('PUT', 'https://app.test/api/groq/auto-reply', strangerCookie, { userId: STRANGER_ID, enabled: false }))).status, 403)
  assert.equal((await load('app/api/instagram/session/route.ts').GET(makeReq('GET', 'https://app.test/api/instagram/session', strangerCookie))).status, 403)

  // 3. Owner session succeeds cleanly on /api/instagram/session
  const sessionRes = await load('app/api/instagram/session/route.ts').GET(makeReq('GET', 'https://app.test/api/instagram/session', ownerCookie))
  assert.equal(sessionRes.status, 200)
  assert.equal(sessionRes.data.userId, OWNER_ID)

  // 4. Stranger OAuth callback is rejected with 403 before subscribed_apps or DB upsert
  const callback = load('app/api/instagram/callback/route.ts')
  let subscribeCalls = 0
  global.fetch = async (url) => {
    const u = String(url)
    if (u.includes('/oauth/access_token')) return Response.json({ access_token: 'EAAstranger', expires_in: 5000 })
    if (u.includes('/assigned_instagram_accounts')) {
      return Response.json({ data: [{ id: STRANGER_ID, username: 'random_freeloader' }] })
    }
    if (u.includes('/subscribed_apps')) {
      subscribeCalls++
      return Response.json({ success: true })
    }
    return Response.json({})
  }
  const strangerCbRes = await callback.POST(makeReq('POST', 'https://app.test/api/instagram/callback', null, { code: 'oauth_code' }))
  assert.equal(strangerCbRes.status, 403)
  assert.equal(db.upserts.length, 0, 'stranger must NEVER be inserted into users table')
  assert.equal(subscribeCalls, 0, 'stranger must NEVER be subscribed to webhooks')

  // 5. Owner OAuth callback is permitted to refresh token
  global.fetch = async (url) => {
    const u = String(url)
    if (u.includes('/oauth/access_token')) return Response.json({ access_token: 'EAAownerNew', expires_in: 5000 })
    if (u.includes('/assigned_instagram_accounts')) {
      return Response.json({ data: [{ id: OWNER_ID, username: 'studyy.wallah' }] })
    }
    if (u.includes('/subscribed_apps')) {
      subscribeCalls++
      return Response.json({ success: true })
    }
    return Response.json({})
  }
  const ownerCbRes = await callback.POST(makeReq('POST', 'https://app.test/api/instagram/callback', null, { code: 'owner_code' }))
  assert.equal(ownerCbRes.status, 200)
  assert.equal(db.upserts.length, 1)
  assert.equal(subscribeCalls, 1)

  console.log('PASS: owner session enforcement, 401/403 route protection, and OAuth stranger lockout')
}

run().catch((err) => { console.error(err); process.exitCode = 1 })
