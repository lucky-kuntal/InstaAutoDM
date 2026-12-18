import { type NextRequest, NextResponse } from "next/server"
import { fetchUserMediaList } from "@/lib/automation-service"
import { requireOwnerSession } from "@/lib/owner-auth"

export async function GET(request: NextRequest) {
  try {
    const auth = await requireOwnerSession(request, request.nextUrl.searchParams.get("userId"))
    if (!auth.ok) return auth.response
    const { userId, supabase } = auth

    const limitParam = Number(request.nextUrl.searchParams.get("limit"))
    const limit = Number.isFinite(limitParam) && limitParam >= 1 ? Math.min(limitParam, 50) : 50

    const { data: user, error: userError } = await supabase
      .from("users")
      .select("id:id::text, access_token, business_account_id:business_account_id::text, page_id")
      .eq("id", userId)
      .single()

    if (userError || !user?.access_token) {
      return NextResponse.json({ error: "Instagram not connected" }, { status: 401 })
    }

    const normalized = await fetchUserMediaList(user as any, limit)
    return NextResponse.json({ data: normalized })
  } catch (error: any) {
    if (error?.name === "TimeoutError") {
      return NextResponse.json({ error: "Instagram media request timed out" }, { status: 504 })
    }
    if (error?.code === 190) {
      return NextResponse.json({ error: "Session expired. Please reconnect Instagram." }, { status: 401 })
    }
    if (error?.status) {
      console.error("[Instagram media] Graph API error", { status: error.status, code: error.code })
      return NextResponse.json({ error: error.message || "Unable to fetch Instagram media" }, { status: 502 })
    }
    console.error("[v0] Server Error:", error)
    return NextResponse.json({ error: "Server Error" }, { status: 500 })
  }
}
