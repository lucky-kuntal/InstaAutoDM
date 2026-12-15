import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { fetchUserMediaList } from "@/lib/automation-service"

export async function GET(request: NextRequest) {
  try {
    const userId = request.nextUrl.searchParams.get("userId")

    if (!userId) return NextResponse.json({ error: "Missing userId" }, { status: 400 })

    const supabase = await getSupabaseServerClient()

    const { data: user, error: userError } = await supabase
      .from("users")
      .select("id:id::text, access_token, business_account_id:business_account_id::text, page_id")
      .eq("id", userId)
      .single()

    if (userError || !user?.access_token) {
      return NextResponse.json({ error: "Instagram not connected" }, { status: 401 })
    }

    const normalized = await fetchUserMediaList(user as any, 24)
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
