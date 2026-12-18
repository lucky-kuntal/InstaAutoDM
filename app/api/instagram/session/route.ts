import { type NextRequest, NextResponse } from "next/server"
import { requireOwnerSession } from "@/lib/owner-auth"

export async function GET(request: NextRequest) {
  const auth = await requireOwnerSession(request)
  if (!auth.ok) return auth.response

  try {
    const { data: owner } = await auth.supabase
      .from("users")
      .select("id:id::text, username, business_account_id:business_account_id::text, page_id")
      .eq("id", auth.userId)
      .single()

    if (!owner) {
      return NextResponse.json({ error: "Owner account missing" }, { status: 401 })
    }

    return NextResponse.json({
      authenticated: true,
      userId: owner.id,
      username: owner.username,
      businessAccountId: owner.business_account_id || owner.page_id || owner.id,
    })
  } catch (error) {
    console.error("[session] Error:", error)
    return NextResponse.json({ error: "Session verification failed" }, { status: 500 })
  }
}
