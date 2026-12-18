import { type NextRequest, NextResponse } from "next/server"
import { requireOwnerSession } from "@/lib/owner-auth"

type Knowledge = Record<string, string>

export async function GET(request: NextRequest) {
    const auth = await requireOwnerSession(request, request.nextUrl.searchParams.get("userId"))
    if (!auth.ok) return auth.response
    const { userId: sessionUserId, supabase } = auth

    const { data, error } = await supabase.from("users").select("ai_context").eq("id", sessionUserId).single()
    if (error) return NextResponse.json({ error: "Failed to load business profile" }, { status: 500 })

    let knowledge: Knowledge = {}
    try {
        knowledge = data?.ai_context ? JSON.parse(data.ai_context) : {}
    } catch {
        knowledge = { business_description: data?.ai_context ?? "" }
    }
    return NextResponse.json({ knowledge })
}

export async function PUT(request: NextRequest) {
    const body = await request.json().catch(() => null)
    const { userId, knowledge } = (body || {}) as { userId?: string; knowledge?: Knowledge }
    const auth = await requireOwnerSession(request, userId)
    if (!auth.ok) return auth.response
    if (!knowledge || typeof knowledge !== "object" || Array.isArray(knowledge)) {
        return NextResponse.json({ error: "Invalid knowledge payload" }, { status: 400 })
    }

    const sanitizedKnowledge = Object.fromEntries(
        Object.entries(knowledge)
            .filter(([key, value]) => typeof key === "string" && typeof value === "string")
            .map(([key, value]) => [key, value.trim().slice(0, 5000)]),
    )
    const { error } = await auth.supabase.from("users").update({ ai_context: JSON.stringify(sanitizedKnowledge) }).eq("id", auth.userId)
    if (error) return NextResponse.json({ error: "Failed to save business profile" }, { status: 500 })
    return NextResponse.json({ ok: true })
}
