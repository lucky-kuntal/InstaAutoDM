import { type NextRequest, NextResponse } from "next/server"
import { requireOwnerSession } from "@/lib/owner-auth"
import {
  createAutomationForUser,
  deleteAutomationForUser,
  duplicateAutomationForUser,
  listAutomationsForUser,
  setAutomationActiveState,
  updateAutomationForUser,
} from "@/lib/automation-service"

function readJson(request: NextRequest) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return null
  return request.json().catch(() => null)
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireOwnerSession(request, request.nextUrl.searchParams.get("userId"))
    if (!auth.ok) return auth.response

    const data = await listAutomationsForUser(auth.supabase, auth.userId)
    return NextResponse.json(data)
  } catch (error) {
    console.error("[v0] Automations GET error:", error)
    return NextResponse.json({ error: "Failed to fetch" }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await readJson(request)
    if (!body) return NextResponse.json({ error: "Expected a JSON request." }, { status: 400 })
    const { userId: rawUserId, name, trigger_source, trigger_type, trigger_value, content, specific_media_id } = body
    const auth = await requireOwnerSession(request, typeof rawUserId === "string" ? rawUserId : undefined)
    if (!auth.ok) return auth.response

    const resolvedTriggerValue = trigger_type === "reply_all" ? trigger_value || "ALL_COMMENTS" : trigger_value
    if (!name || !resolvedTriggerValue || !content || !trigger_source) {
      return NextResponse.json({ error: "Missing fields" }, { status: 400 })
    }

    const data = await createAutomationForUser(auth.supabase, {
      userId: auth.userId,
      name,
      trigger_source,
      trigger_type,
      trigger_value: resolvedTriggerValue,
      content,
      specific_media_id,
    })
    return NextResponse.json(data)
  } catch (error) {
    if (error instanceof Error && /Invalid|Choose up to|required/.test(error.message)) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    console.error("[v0] Automations POST error:", error)
    return NextResponse.json({ error: "Failed to create" }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireOwnerSession(request)
  if (!auth.ok) return auth.response
  try {
    const id = request.nextUrl.searchParams.get("id")
    if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 })

    await deleteAutomationForUser(auth.supabase, auth.userId, id)
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("[v0] Automations DELETE error:", error)
    return NextResponse.json({ error: "Failed to delete" }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  const auth = await requireOwnerSession(request)
  if (!auth.ok) return auth.response
  try {
    const body = await readJson(request)
    if (!body) return NextResponse.json({ error: "Expected a JSON request." }, { status: 400 })
    const { id, name, trigger_source, trigger_type, trigger_value, content, specific_media_id } = body

    const resolvedTriggerValue = trigger_type === "reply_all" ? trigger_value || "ALL_COMMENTS" : trigger_value
    if (!id || !name || !resolvedTriggerValue || !content) {
      return NextResponse.json({ error: "Missing fields" }, { status: 400 })
    }

    const data = await updateAutomationForUser(auth.supabase, auth.userId, id, {
      name,
      trigger_source,
      trigger_type: trigger_type || "keyword",
      trigger_value: resolvedTriggerValue,
      content,
      specific_media_id: specific_media_id ?? null,
    })
    return NextResponse.json(data)
  } catch (error) {
    if (error instanceof Error && /Invalid|Choose up to|required/.test(error.message)) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    console.error("[v0] Automations PUT error:", error)
    return NextResponse.json({ error: "Failed to update" }, { status: 500 })
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireOwnerSession(request)
  if (!auth.ok) return auth.response
  try {
    const body = await readJson(request)
    if (!body) return NextResponse.json({ error: "Expected a JSON request." }, { status: 400 })
    const { id, is_active, action } = body
    if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 })

    if (action === "duplicate") {
      const data = await duplicateAutomationForUser(auth.supabase, auth.userId, id)
      if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 })
      return NextResponse.json(data)
    }

    if (typeof is_active !== "boolean") {
      return NextResponse.json({ error: "Missing is_active" }, { status: 400 })
    }

    const data = await setAutomationActiveState(auth.supabase, auth.userId, id, is_active)
    return NextResponse.json(data)
  } catch (error) {
    console.error("[v0] Automations PATCH error:", error)
    return NextResponse.json({ error: "Failed to update" }, { status: 500 })
  }
}
