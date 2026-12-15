import { timingSafeEqual } from "node:crypto"
import { type NextRequest } from "next/server"
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import { createInstaAutoMcpServer } from "@/lib/mcp/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-api-key, mcp-session-id, mcp-protocol-version",
}

function withCors(response: Response): Response {
  const headers = new Headers(response.headers)
  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    headers.set(key, value)
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

function isAuthorized(request: NextRequest): { ok: true } | { ok: false; status: number; message: string } {
  const expected = process.env.MCP_API_KEY?.trim()
  if (!expected) {
    return { ok: false, status: 503, message: "MCP_API_KEY is not configured on the server" }
  }

  const authHeader = request.headers.get("authorization") || ""
  const bearer = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : ""
  const candidate = bearer || request.headers.get("x-api-key")?.trim() || ""

  const expectedBuf = Buffer.from(expected, "utf8")
  const candidateBuf = Buffer.from(candidate, "utf8")
  if (!candidate || expectedBuf.length !== candidateBuf.length || !timingSafeEqual(candidateBuf, expectedBuf)) {
    return { ok: false, status: 401, message: "Unauthorized: valid Bearer MCP_API_KEY required" }
  }
  return { ok: true }
}

function jsonRpcError(status: number, code: number, message: string): Response {
  return withCors(
    new Response(
      JSON.stringify({ jsonrpc: "2.0", error: { code, message }, id: null }),
      { status, headers: { "Content-Type": "application/json" } },
    ),
  )
}

function buildNormalizedRequest(request: NextRequest): Request {
  const headers = new Headers(request.headers)
  const accept = headers.get("accept") || ""
  if (!accept.includes("application/json") || !accept.includes("text/event-stream")) {
    headers.set("accept", "application/json, text/event-stream")
  }
  return new Request(request.url, { method: request.method, headers })
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS })
}

export async function GET(request: NextRequest) {
  const auth = isAuthorized(request)
  if (!auth.ok) return jsonRpcError(auth.status, -32001, auth.message)

  // Stateless serverless MCP server does not hold persistent GET SSE streams.
  return withCors(
    new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        error: { code: -32000, message: "Method Not Allowed: use POST /api/mcp for stateless Streamable HTTP" },
        id: null,
      }),
      { status: 405, headers: { "Content-Type": "application/json", Allow: "POST, OPTIONS" } },
    ),
  )
}

export async function DELETE(request: NextRequest) {
  const auth = isAuthorized(request)
  if (!auth.ok) return jsonRpcError(auth.status, -32001, auth.message)
  return withCors(new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } }))
}

export async function POST(request: NextRequest) {
  const auth = isAuthorized(request)
  if (!auth.ok) return jsonRpcError(auth.status, -32001, auth.message)

  let parsedBody: unknown
  try {
    parsedBody = await request.json()
  } catch {
    return jsonRpcError(400, -32700, "Parse error: Invalid JSON")
  }

  const server = createInstaAutoMcpServer()
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })

  try {
    await server.connect(transport)
    const response = await transport.handleRequest(buildNormalizedRequest(request), { parsedBody })
    return withCors(response)
  } catch (error) {
    console.error("[mcp] Request failed:", error)
    return jsonRpcError(500, -32603, error instanceof Error ? error.message : "Internal MCP server error")
  } finally {
    await transport.close().catch(() => {})
    await server.close().catch(() => {})
  }
}
