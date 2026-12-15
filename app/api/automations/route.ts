import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { getInstagramSession } from "@/lib/instagram-session"
import {
  createAutomationForUser,
  deleteAutomationForUser,
  duplicateAutomationForUser,
  listAutomationsForUser,
  setAutomationActiveState,
  updateAutomationForUser,
} from "@/lib/automation-service"

function unauthorized() {
  return NextResponse.json({ error: "Sign in to Instagram again to manage automations." }, { status: 401 })
}

function readJson(request: NextRequest) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return null
  return request.json().catch(() => null)
}

export async function GET(request: NextRequest) {
  try {
    const userId = getInstagramSession(request)
    if (!userId || request.nextUrl.searchParams.get("userId") !== userId) return unauthorized()

    const supabase = await getSupabaseServerClient()
    const data = await listAutomationsForUser(supabase, userId)
    return NextResponse.json(data)
  } catch (error) {
    console.error("[v0] Automations GET error:", error)
    return NextResponse.json({ error: "Failed to fetch" }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const owner = getInstagramSession(request)
  if (!owner) return unauthorized()
  try {
    const body = await readJson(request)
    if (!body) return NextResponse.json({ error: "Expected a JSON request." }, { status: 400 })
    const { userId, name, trigger_source, trigger_type, trigger_value, content, specific_media_id } = body
    if (userId !== owner) return unauthorized()

    if (!userId || !name || !trigger_value || !content || !trigger_source) {
      return NextResponse.json({ error: "Missing fields" }, { status: 400 })
    }

    const supabase = await getSupabaseServerClient()
    const data = await createAutomationForUser(supabase, {
      userId,
      name,
      trigger_source,
      trigger_type,
      trigger_value,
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
  const owner = getInstagramSession(request)
  if (!owner) return unauthorized()
  try {
    const id = request.nextUrl.searchParams.get("id")
    if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 })

    const supabase = await getSupabaseServerClient()
    await deleteAutomationForUser(supabase, owner, id)
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("[v0] Automations DELETE error:", error)
    return NextResponse.json({ error: "Failed to delete" }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  const owner = getInstagramSession(request)
  if (!owner) return unauthorized()
  try {
    const body = await readJson(request)
    if (!body) return NextResponse.json({ error: "Expected a JSON request." }, { status: 400 })
    const { id, name, trigger_source, trigger_type, trigger_value, content, specific_media_id } = body

    if (!id || !name || !trigger_value || !content) {
      return NextResponse.json({ error: "Missing fields" }, { status: 400 })
    }

    const supabase = await getSupabaseServerClient()
    const data = await updateAutomationForUser(supabase, owner, id, {
      name,
      trigger_source,
      trigger_type: trigger_type || "keyword",
      trigger_value,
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
  const owner = getInstagramSession(request)
  if (!owner) return unauthorized()
  try {
    const body = await readJson(request)
    if (!body) return NextResponse.json({ error: "Expected a JSON request." }, { status: 400 })
    const { id, is_active, action } = body
    if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 })

    const supabase = await getSupabaseServerClient()

    if (action === "duplicate") {
      const data = await duplicateAutomationForUser(supabase, owner, id)
      if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 })
      return NextResponse.json(data)
    }

    if (typeof is_active !== "boolean") {
      return NextResponse.json({ error: "Missing is_active" }, { status: 400 })
    }

    const data = await setAutomationActiveState(supabase, owner, id, is_active)
    return NextResponse.json(data)
  } catch (error) {
    console.error("[v0] Automations PATCH error:", error)
    return NextResponse.json({ error: "Failed to update" }, { status: 500 })
  }
}
