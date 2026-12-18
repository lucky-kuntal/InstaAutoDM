import { type NextRequest, NextResponse } from "next/server"
import { requireOwnerSession } from "@/lib/owner-auth"

export async function GET(request: NextRequest) {
    try {
        const auth = await requireOwnerSession(request, request.nextUrl.searchParams.get("userId"))
        if (!auth.ok) return auth.response
        const { userId, supabase } = auth

        // Fetch conversations sorted by last message
        const { data: conversations, error } = await supabase
            .from("conversations")
            .select("*")
            .eq("user_id", userId)
            .order("last_message_at", { ascending: false })

        if (error) throw error

        return NextResponse.json(conversations)
    } catch (error) {
        console.error("[Inbox] Conversations GET error:", error)
        return NextResponse.json({ error: "Failed to fetch conversations" }, { status: 500 })
    }
}
