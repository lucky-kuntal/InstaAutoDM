const assert = require("node:assert/strict")
const loadTypeScript = require("./load-typescript.cjs")

function createMockDb() {
  const rows = []
  const userRow = {
    id: "17841429175897823",
    business_account_id: "17841429175897823",
    page_id: "17841429175897823",
    username: "studyy.wallah",
    access_token: "EAA_FAKE_TEST_TOKEN",
    groq_auto_reply_enabled: false,
    ai_context: "",
    ai_model: null,
  }

  return {
    rows,
    from(table) {
      let op = "select"
      let payload = null
      const filters = []
      const query = {
        select() { return this },
        eq(col, val) { filters.push({ col, val }); return this },
        neq() { return this },
        or() { return this },
        ilike() { return this },
        order() { return this },
        limit() { return this },
        insert(row) { op = "insert"; payload = row; return this },
        update(row) { op = "update"; payload = row; return this },
        delete() { op = "delete"; return this },
        single() { return this.maybeSingle() },
        maybeSingle() {
          if (table === "users") return Promise.resolve({ data: userRow, error: null })
          if (table === "automations") {
            if (op === "insert") {
              const created = { id: "11111111-1111-4111-8111-111111111111", created_at: new Date().toISOString(), ...payload }
              rows.push(created)
              return Promise.resolve({ data: created, error: null })
            }
            const idFilter = filters.find((f) => f.col === "id")?.val
            const match = rows.find((r) => r.id === idFilter) || null
            if (op === "update" && match) {
              Object.assign(match, payload)
              return Promise.resolve({ data: match, error: null })
            }
            return Promise.resolve({ data: match, error: null })
          }
          return Promise.resolve({ data: null, error: null })
        },
        then(resolve, reject) {
          if (table === "automations") {
            if (op === "delete") {
              const idFilter = filters.find((f) => f.col === "id")?.val
              const idx = rows.findIndex((r) => r.id === idFilter)
              if (idx >= 0) rows.splice(idx, 1)
              return Promise.resolve({ error: null }).then(resolve, reject)
            }
            return Promise.resolve({ data: rows, count: rows.length, error: null }).then(resolve, reject)
          }
          if (table === "users") return Promise.resolve({ data: [userRow], error: null }).then(resolve, reject)
          return Promise.resolve({ data: [], count: 0, error: null }).then(resolve, reject)
        },
      }
      return query
    },
  }
}

async function rpc(handler, body, headers = {}) {
  const req = new Request("https://insta-autodm-lime.vercel.app/api/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify(body),
  })
  const res = await handler.POST(req)
  const json = await res.json().catch(() => null)
  return { status: res.status, json, headers: res.headers }
}

async function main() {
  process.env.MCP_API_KEY = "test_mcp_secret_123"
  process.env.OWNER_ACCESS_PIN = "998877"
  process.env.OWNER_INSTAGRAM_USER_ID = "17841429175897823"
  process.env.INSTAGRAM_APP_SECRET = "test_app_secret"

  const db = createMockDb()
  const loader = loadTypeScript({
    "next/server": {
      NextResponse: {
        json: (data, init = {}) => {
          const cookiesStore = []
          return {
            status: init.status || 200,
            body: data,
            cookies: { set: (name, val, opts) => cookiesStore.push({ name, val, opts }), list: cookiesStore },
          }
        },
      },
    },
    "@/lib/supabase-server": { getSupabaseServerClient: async () => db },
  })

  // Point @/lib/mcp/server imports cleanly through our loader
  const service = loader("lib/automation-service.ts")
  const mcpServerMod = loadTypeScript({
    "@/lib/supabase-server": { getSupabaseServerClient: async () => db },
    "@/lib/automation-service": service,
  })("lib/mcp/server.ts")

  const route = loadTypeScript({
    "next/server": { NextResponse: {} },
    "@/lib/mcp/server": mcpServerMod,
  })("app/api/mcp/route.ts")

  // 1. Auth checks
  const unauth = await rpc(route, { jsonrpc: "2.0", id: 1, method: "initialize" })
  assert.equal(unauth.status, 401, "Missing auth must return 401")

  const badAuth = await rpc(route, { jsonrpc: "2.0", id: 2, method: "initialize" }, { Authorization: "Bearer wrong" })
  assert.equal(badAuth.status, 401, "Wrong auth must return 401")

  const authHeaders = { Authorization: "Bearer test_mcp_secret_123", "mcp-protocol-version": "2025-03-26" }

  // 2. Initialize
  const initRes = await rpc(
    route,
    {
      jsonrpc: "2.0",
      id: 3,
      method: "initialize",
      params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1.0" } },
    },
    authHeaders,
  )
  assert.equal(initRes.status, 200)
  assert.equal(initRes.json.result.serverInfo.name, "insta-autodm")

  // 3. List tools, resources, prompts
  const toolsRes = await rpc(route, { jsonrpc: "2.0", id: 4, method: "tools/list" }, authHeaders)
  assert.equal(toolsRes.status, 200)
  const toolNames = toolsRes.json.result.tools.map((t) => t.name)
  assert.equal(toolNames.length, 14)
  for (const required of [
    "get_account_status",
    "list_instagram_media",
    "create_comment_to_dm_automation",
    "create_dm_or_story_automation",
    "update_automation",
    "toggle_automation",
    "delete_automation",
  ]) {
    assert.ok(toolNames.includes(required), `Missing tool ${required}`)
  }

  const resList = await rpc(route, { jsonrpc: "2.0", id: 5, method: "resources/list" }, authHeaders)
  assert.equal(resList.json.result.resources.length, 2)

  const promptList = await rpc(route, { jsonrpc: "2.0", id: 6, method: "prompts/list" }, authHeaders)
  assert.equal(promptList.json.result.prompts[0].name, "setup-material-funnel")

  // 4. Create -> Update -> Toggle -> Delete automation via MCP tools/call
  const createCall = await rpc(
    route,
    {
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: {
        name: "create_comment_to_dm_automation",
        arguments: {
          name: "Class 12 Maths Notes",
          keywords: ["NOTES", "MATHS"],
          post_ids: ["18404300473202912"],
          dm_message: "Here are your Class 12 Maths Notes!",
          material_url: "https://studyy-wallah.vercel.app/notes",
          button_label: "Download Notes Now!! (TooLongTest)",
          public_replies: ["Check your DM! 📩", "Sent! 📚"],
        },
      },
    },
    authHeaders,
  )
  assert.equal(createCall.status, 200)
  assert.notEqual(createCall.json.result.isError, true)
  const created = JSON.parse(createCall.json.result.content[0].text)
  assert.equal(created.automation.trigger_value, "notes, maths")
  assert.equal(created.automation.specific_media_id, "18404300473202912")
  assert.equal(created.automation.response_content.text_buttons.buttons[0].url, "https://studyy-wallah.vercel.app/notes")

  // Invalid URL should return isError: true cleanly
  const badUrlCall = await rpc(
    route,
    {
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: {
        name: "create_comment_to_dm_automation",
        arguments: {
          name: "Bad URL Test",
          keywords: ["BAD"],
          dm_message: "Test",
          material_url: "ftp://invalid.example.com",
        },
      },
    },
    authHeaders,
  )
  assert.equal(badUrlCall.json.result.isError, true)

  // Toggle + Delete
  const toggleCall = await rpc(
    route,
    {
      jsonrpc: "2.0",
      id: 9,
      method: "tools/call",
      params: { name: "toggle_automation", arguments: { id: created.automation.id, is_active: false } },
    },
    authHeaders,
  )
  assert.equal(JSON.parse(toggleCall.json.result.content[0].text).automation.is_active, false)

  const deleteCall = await rpc(
    route,
    {
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: { name: "delete_automation", arguments: { id: created.automation.id } },
    },
    authHeaders,
  )
  assert.equal(JSON.parse(deleteCall.json.result.content[0].text).deleted, true)

  // 5. GET /api/mcp returns 405
  const getRes = await route.GET(new Request("https://insta-autodm-lime.vercel.app/api/mcp", { headers: authHeaders }))
  assert.equal(getRes.status, 405)

  // 6. Owner Login verification
  const ownerRoute = loadTypeScript({
    "next/server": {
      NextResponse: {
        json: (data, init = {}) => ({
          status: init.status || 200,
          body: data,
          cookies: { set: (name, val, opts) => ({ name, val, opts }) },
        }),
      },
    },
    "@/lib/supabase-server": { getSupabaseServerClient: async () => db },
    "@/lib/automation-service": service,
  })("app/api/instagram/owner-login/route.ts")

  const badPin = await ownerRoute.POST(new Request("https://insta-autodm-lime.vercel.app/api/instagram/owner-login", {
    method: "POST",
    body: JSON.stringify({ pin: "000000" }),
  }))
  assert.equal(badPin.status, 401)

  const goodPin = await ownerRoute.POST(new Request("https://insta-autodm-lime.vercel.app/api/instagram/owner-login", {
    method: "POST",
    body: JSON.stringify({ pin: "998877" }),
  }))
  assert.equal(goodPin.status, 200)
  assert.equal(goodPin.body.username, "studyy.wallah")

  console.log("PASS: MCP auth, initialize, 14 tools, resources, prompts, automation CRUD, 405 GET, and owner-login")
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
