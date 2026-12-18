const assert = require('node:assert/strict')
const loadTypeScript = require('./load-typescript.cjs')

function makeDb(owner) {
  const events = new Map()
  const db = {
    from(table) {
      const filters = []
      let operation = 'select'
      let record
      let single = false
      return {
        select() { return this },
        eq(k, v) { filters.push((r) => r[k] === v); return this },
        in(k, vs) { filters.push((r) => vs.includes(r[k])); return this },
        insert(row) { operation = 'insert'; record = row; return this },
        update(row) { operation = 'update'; record = row; return this },
        delete() { operation = 'delete'; return this },
        single() { single = true; return this },
        then(resolve) {
          const rows = (table === 'users' ? [owner] : [...events.values()]).filter((r) => filters.every((f) => f(r)))
          if (operation === 'insert') {
            if (events.has(record.id)) return resolve({ error: { code: '23505' } })
            events.set(record.id, record)
          }
          if (operation === 'update') for (const row of rows) Object.assign(row, record)
          if (operation === 'delete') for (const row of rows) events.delete(row.id)
          return resolve({ data: single ? rows[0] : rows, error: null })
        },
      }
    },
  }
  return { db, events }
}

async function run() {
  const owner = { id: '17841429175897823', business_account_id: '17841429175897823', page_id: '17841429175897823', username: 'studyy.wallah', access_token: 'EAAtest' }
  const load = loadTypeScript({})
  const { deliverCommentAutomation } = load('lib/comment-automation.ts')
  const { sendAutomationResponse, sendFollowGate } = load('lib/automation-response.ts')

  const calls = []
  let nextMock = () => ({ status: 200, ok: true, json: async () => ({ message_id: 'm1' }) })
  global.fetch = async (url, options = {}) => {
    const parsedUrl = new URL(url)
    if (options.method !== 'POST' && parsedUrl.searchParams.get('fields') === 'is_user_follow_business') {
      return nextMock('follow', parsedUrl, options)
    }
    const body = options.body ? JSON.parse(options.body) : null
    calls.push({ url: parsedUrl.pathname, method: options.method || 'GET', body })
    return nextMock('send', parsedUrl, body)
  }

  // 1. Cold comment with check_follow + gate_text sends interactive button template first (real Follow + I Followed buttons)
  {
    const { db, events } = makeDb(owner)
    calls.length = 0
    nextMock = (kind) => {
      if (kind === 'follow') return { ok: false, status: 403, json: async () => ({ error: { code: 230, message: 'User consent is required' } }) }
      return { ok: true, status: 200, json: async () => ({ message_id: 'dm_ok' }) }
    }
    const rule = {
      id: 'rule-gate',
      response_content: {
        check_follow: true,
        gate_text: 'Please follow @studyy.wallah first, then tap below!',
        reply_mode: 'both',
        public_replies: ['Sent!'],
      },
    }
    const res = await deliverCommentAutomation(db, owner, rule, { id: 'c1', text: 'notes', from: { id: '999', username: 'raghu' } })
    assert.equal(res.private, 'sent')
    assert.equal(res.public, 'sent')
    assert.equal(calls.length, 2)
    assert.equal(calls[0].body.recipient.comment_id, 'c1')
    assert.equal(calls[0].body.message.attachment.payload.template_type, 'button')
    assert.equal(calls[0].body.message.attachment.payload.buttons.length, 2)
    assert.equal(events.size, 2)
  }

  // 2. Consumed comment (subcode 2534025) must stop immediately and record code/subcode/detail
  {
    const { db, events } = makeDb(owner)
    calls.length = 0
    nextMock = (kind) => {
      if (kind === 'follow') return { ok: false, status: 403, json: async () => ({ error: { code: 230 } }) }
      return {
        ok: false,
        status: 400,
        json: async () => ({ error: { code: 100, error_subcode: 2534025, message: 'The comment is invalid for a private reply' } }),
      }
    }
    const rule = { id: 'rule-consumed', response_content: { check_follow: true, gate_text: 'Follow @studyy.wallah', reply_mode: 'both', fallback_public_reply: false } }
    const res = await deliverCommentAutomation(db, owner, rule, { id: 'c2', text: 'notes', from: { id: '999' } })
    assert.equal(res.private, 'rejected')
    assert.equal(res.public, undefined)
    assert.equal(calls.length, 1, 'must NOT retry when subcode is 2534025')
    const [stored] = [...events.values()]
    assert.equal(stored.data.code, 100)
    assert.equal(stored.data.subcode, 2534025)
    assert.ok(stored.data.detail.includes('2534025') === false && stored.data.detail.includes('private reply'))
  }

  // 3. Button/Card template failure (code 2 / 100 non-2534025) falls back seamlessly through generic card -> quick reply -> plain text
  {
    const { db } = makeDb(owner)
    calls.length = 0
    let attempt = 0
    nextMock = (kind) => {
      if (kind === 'follow') return { ok: false, status: 403, json: async () => ({ error: { code: 230 } }) }
      attempt++
      if (attempt <= 3) return { ok: false, status: 400, json: async () => ({ error: { code: 100, message: 'Template/QR rejected' } }) }
      return { ok: true, status: 200, json: async () => ({ message_id: 'dm_plain' }) }
    }
    const rule = { id: 'rule-qr', response_content: { check_follow: true, gate_text: 'Follow @studyy.wallah', reply_mode: 'dm_only' } }
    const res = await deliverCommentAutomation(db, owner, rule, { id: 'c3', text: 'notes', from: { id: '999' } })
    assert.equal(res.private, 'sent')
    assert.equal(calls.length, 4)
    assert.equal(calls[0].body.message.attachment.payload.template_type, 'button')
    assert.equal(calls[1].body.message.attachment.payload.template_type, 'generic')
    assert.equal(calls[2].body.message.quick_replies[0].payload, 'UNLOCK_CONTENT_rule-qr')
    assert.equal(calls[3].body.message.quick_replies, undefined)
  }

  // 4. Cold comment with check_follow: false and text_buttons sends button template first (real CTA button in bubble)
  {
    const { db } = makeDb(owner)
    calls.length = 0
    nextMock = () => ({ ok: true, status: 200, json: async () => ({ message_id: 'dm_text_btn' }) })
    const rule = {
      id: 'rule-cold-url',
      response_content: {
        check_follow: false,
        reply_mode: 'dm_only',
        text_buttons: {
          text: 'Here is your PDF 👇',
          buttons: [{ type: 'web_url', title: 'FREE PDF', url: 'https://example.com/pdf' }],
        },
      },
    }
    const res = await deliverCommentAutomation(db, owner, rule, { id: 'c4', text: 'pdf', from: { id: '888' } })
    assert.equal(res.private, 'sent')
    assert.equal(calls.length, 1)
    assert.equal(calls[0].body.message.attachment.payload.template_type, 'button')
    assert.equal(calls[0].body.message.attachment.payload.buttons[0].url, 'https://example.com/pdf')
  }

  // 5. Active 24h DM window (recipient.id) sends button template, falls back generic_template -> text on template errors
  {
    calls.length = 0
    let attempt = 0
    nextMock = () => {
      attempt++
      if (attempt <= 2) return { ok: false, status: 500, json: async () => ({ error: { code: 2, message: 'Unexpected error' } }) }
      return { ok: true, status: 200, json: async () => ({ message_id: 'dm_fallback' }) }
    }
    const res = await sendAutomationResponse(
      owner.access_token,
      { id: 'user-24h' },
      { text_buttons: { text: 'Short notes ready!', buttons: [{ type: 'web_url', title: 'Get Notes', url: 'https://studyy-wallah.vercel.app/' }] } },
      { skipDelay: true, accountId: owner.id },
    )
    assert.equal(res.ok, true)
    assert.equal(calls.length, 3)
    assert.equal(calls[0].body.message.attachment.payload.template_type, 'button')
    assert.equal(calls[1].body.message.attachment.payload.template_type, 'generic')
    assert.ok(calls[2].body.message.text.includes('https://studyy-wallah.vercel.app/'))
  }

  // 6. Active DM retry follow gate (recipient.id) preserves card/button UX and also falls back cleanly
  {
    calls.length = 0
    let attempt = 0
    nextMock = () => {
      attempt++
      if (attempt === 1) return { ok: false, status: 400, json: async () => ({ error: { code: 100, message: 'Button unsupported' } }) }
      return { ok: true, status: 200, json: async () => ({ message_id: 'dm_card' }) }
    }
    const res = await sendFollowGate(owner.access_token, { id: 'user-24h' }, { gate_text: 'Please follow @studyy.wallah' }, { username: owner.username, ruleId: 'r1' }, false, owner.id)
    assert.equal(res.ok, true)
    assert.equal(calls.length, 2)
    assert.equal(calls[0].body.message.attachment.payload.template_type, 'button')
    assert.equal(calls[1].body.message.attachment.payload.template_type, 'generic')
  }

  // 7. When private DM is blocked by recipient privacy (code 200, non-5258005), post public fallback warning reply with {username}
  {
    const { db, events } = makeDb(owner)
    calls.length = 0
    nextMock = (kind) => {
      if (kind === 'follow') return { ok: false, status: 403, json: async () => ({ error: { code: 230 } }) }
      if (calls[calls.length - 1].url.endsWith('/messages')) {
        return { ok: false, status: 400, json: async () => ({ error: { code: 200, message: 'User cannot receive message requests' } }) }
      }
      return { ok: true, status: 200, json: async () => ({ id: 'public_fallback_1' }) }
    }
    const rule = {
      id: 'rule-privacy-fallback',
      response_content: {
        check_follow: true,
        reply_mode: 'both',
        fallback_public_reply: true,
        dm_failed_reply: 'Private account hai bhai — @{username} ko follow karke message request allow karo 🔒',
        message: 'Here is your link',
      },
    }
    const res = await deliverCommentAutomation(db, owner, rule, { id: 'c_priv', text: 'notes', from: { id: '777', username: 'private_kid' } })
    assert.equal(res.private, 'rejected')
    assert.equal(res.public, 'sent')
    assert.equal(calls.length, 2)
    assert.ok(calls[1].url.endsWith('/c_priv/replies'))
    assert.equal(calls[1].body.message, 'Private account hai bhai — @studyy.wallah ko follow karke message request allow karo 🔒')
    const publicEv = [...events.values()].find((ev) => ev.data.action === 'public')
    assert.equal(publicEv.data.is_fallback, true)
    assert.equal(publicEv.data.reason_code, 200)
  }

  // 8. When Meta returns owner checkpoint / token outage (5258005 or 190), do NOT blame the commenter publicly
  {
    const { db } = makeDb(owner)
    calls.length = 0
    nextMock = () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: { code: 200, error_subcode: 5258005, message: 'API access blocked.' } }),
    })
    const rule = {
      id: 'rule-outage',
      response_content: {
        check_follow: false,
        reply_mode: 'both',
        fallback_public_reply: true,
        message: 'Link here',
      },
    }
    const res = await deliverCommentAutomation(db, owner, rule, { id: 'c_outage', text: 'notes', from: { id: '777' } })
    assert.equal(res.private, 'rejected')
    assert.equal(res.public, undefined)
    assert.equal(calls.length, 1, 'must NOT post a public comment blaming user during 5258005 API outage')
  }

  // 9. When fallback_public_reply is explicitly false, do NOT post public fallback on DM failure
  {
    const { db } = makeDb(owner)
    calls.length = 0
    nextMock = () => ({ ok: false, status: 400, json: async () => ({ error: { code: 10, message: 'Permission denied' } }) })
    const rule = {
      id: 'rule-no-fallback',
      response_content: {
        check_follow: false,
        reply_mode: 'dm_only',
        fallback_public_reply: false,
        message: 'DM only text',
      },
    }
    const res = await deliverCommentAutomation(db, owner, rule, { id: 'c_nofb', text: 'notes', from: { id: '777' } })
    assert.equal(res.private, 'rejected')
    assert.equal(res.public, undefined)
    assert.equal(calls.length, 1)
  }

  console.log('PASS: private reply quick-replies, non-retry on 2534025, error telemetry, template fallbacks, and DM-blocked public fallback')
}

run().catch((err) => { console.error(err); process.exitCode = 1 })
