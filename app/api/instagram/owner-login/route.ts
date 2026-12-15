import { timingSafeEqual } from "node:crypto"
import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { resolveOwnerAccount } from "@/lib/automation-service"
import { setInstagramSession } from "@/lib/instagram-session"

export async function GET() {
  return NextResponse.json({ enabled: Boolean(process.env.OWNER_ACCESS_PIN?.trim()) })
}

export async function POST(request: NextRequest) {
  try {
    const expectedPin = process.env.OWNER_ACCESS_PIN?.trim()
    if (!expectedPin) {
      return NextResponse.json({ error: "Owner login is not configured" }, { status: 404 })
    }

    const body = await request.json().catch(() => null)
    const pin = typeof body?.pin === "string" ? body.pin.trim() : ""

    const expectedBuf = Buffer.from(expectedPin, "utf8")
    const pinBuf = Buffer.from(pin, "utf8")
    if (!pin || expectedBuf.length !== pinBuf.length || !timingSafeEqual(pinBuf, expectedBuf)) {
      return NextResponse.json({ error: "Invalid owner PIN" }, { status: 401 })
    }

    const supabase = await getSupabaseServerClient()
    const owner = await resolveOwnerAccount(supabase)

    const response = NextResponse.json({
      success: true,
      userId: owner.id,
      username: owner.username,
      profilePic: null,
    })
    setInstagramSession(response, owner.id, 60 * 24 * 60 * 60)
    return response
  } catch (error) {
    console.error("[owner-login] Error:", error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to sign in" },
      { status: 500 },
    )
  }
}
