import { type NextRequest, NextResponse } from "next/server"
import { requireOwnerSession } from "@/lib/owner-auth"

export async function GET(request: NextRequest) {
    try {
        const auth = await requireOwnerSession(request)
        if (!auth.ok) return auth.response

        const conversationId = request.nextUrl.searchParams.get("conversationId")
        if (!conversationId) return NextResponse.json({ error: "Missing conversationId" }, { status: 400 })

        const { userId, supabase } = auth

        // Fetch messages scoped strictly to the authenticated owner
        const { data: messages, error } = await supabase
            .from("messages")
            .select("*")
            .eq("conversation_id", conversationId)
            .eq("user_id", userId)
            .order("created_at", { ascending: true })

        if (error) throw error

        return NextResponse.json(messages)
    } catch (error) {
        console.error("[Inbox] Messages GET error:", error)
        return NextResponse.json({ error: "Failed to fetch messages" }, { status: 500 })
    }
}
