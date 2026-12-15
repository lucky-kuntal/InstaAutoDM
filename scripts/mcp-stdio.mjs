#!/usr/bin/env node
/**
 * Optional local stdio bridge for MCP clients that only support command-based servers.
 * Forwards newline-delimited JSON-RPC messages over stdin/stdout to /api/mcp.
 *
 * Env:
 *   INSTA_MCP_URL   (default: https://insta-autodm-lime.vercel.app/api/mcp)
 *   INSTA_MCP_TOKEN (or MCP_API_KEY)
 */
import readline from "node:readline"

const endpoint = process.env.INSTA_MCP_URL || "https://insta-autodm-lime.vercel.app/api/mcp"
const token = process.env.INSTA_MCP_TOKEN || process.env.MCP_API_KEY || ""

if (!token) {
  console.error("[insta-autodm-mcp] Missing INSTA_MCP_TOKEN (or MCP_API_KEY) environment variable.")
  process.exit(1)
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity })

rl.on("line", async (line) => {
  const trimmed = line.trim()
  if (!trimmed) return

  let parsed
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return
  }

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${token}`,
      },
      body: trimmed,
    })

    if (res.status === 202 || res.status === 204) return
    const text = await res.text()
    if (!text) return

    const contentType = res.headers.get("content-type") || ""
    if (contentType.includes("text/event-stream")) {
      for (const chunk of text.split("\n")) {
        if (chunk.startsWith("data:")) {
          const data = chunk.slice(5).trim()
          if (data) process.stdout.write(data + "\n")
        }
      }
      return
    }

    process.stdout.write(text + "\n")
  } catch (error) {
    if (parsed && parsed.id !== undefined) {
      process.stdout.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: parsed.id,
          error: { code: -32603, message: error instanceof Error ? error.message : String(error) },
        }) + "\n",
      )
    }
  }
})
