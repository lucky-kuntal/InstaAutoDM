import { type NextRequest, NextResponse } from "next/server"
import { COMMENT_OWNER_FIELDS } from "@/lib/comment-automation"
import { getMetaHealthStatus, resubscribeOwnerWebhooks } from "@/lib/meta-health"
import { requireOwnerSession } from "@/lib/owner-auth"

function buildOwnerReconnectUrl(request: NextRequest): string | null {
  const clientId = process.env.NEXT_PUBLIC_INSTAGRAM_APP_ID
  if (!clientId) return null
  const redirectUri = process.env.NEXT_PUBLIC_INSTAGRAM_REDIRECT_URI || `${request.nextUrl.origin}/api/instagram/callback`
  const configId = process.env.NEXT_PUBLIC_META_CONFIG_ID
  if (configId) {
    return `https://www.facebook.com/dialog/oauth?client_id=${encodeURIComponent(clientId)}&config_id=${encodeURIComponent(configId)}&override_default_response_type=true&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code`
  }
  return `https://www.instagram.com/oauth/authorize?enable_fb_login=0&force_authentication=1&client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=instagram_business_basic%2Cinstagram_business_manage_messages%2Cinstagram_business_manage_comments`
}

export async function GET(request: NextRequest) {
  const auth = await requireOwnerSession(request)
  if (!auth.ok) return auth.response

  try {
    const { data: owner, error } = await auth.supabase
      .from("users")
      .select(COMMENT_OWNER_FIELDS)
      .eq("id", auth.userId)
      .single()

    if (error || !owner?.access_token) {
      return NextResponse.json({ error: "Connected Instagram account not found." }, { status: 404 })
    }

    const report = await getMetaHealthStatus(auth.supabase, owner as any)
    return NextResponse.json({
      ...report,
      reconnectUrl: buildOwnerReconnectUrl(request),
    })
  } catch (error) {
    console.error("[health] Failed to check Meta health:", error)
    return NextResponse.json({ error: "Failed to verify Meta API status" }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireOwnerSession(request)
  if (!auth.ok) return auth.response

  try {
    const body = await request.json().catch(() => null)
    if (body?.action !== "resubscribe") {
      return NextResponse.json({ error: "Unsupported action" }, { status: 400 })
    }

    const { data: owner, error } = await auth.supabase
      .from("users")
      .select(COMMENT_OWNER_FIELDS)
      .eq("id", auth.userId)
      .single()

    if (error || !owner?.access_token) {
      return NextResponse.json({ error: "Connected Instagram account not found." }, { status: 404 })
    }

    await resubscribeOwnerWebhooks(owner as any)
    const report = await getMetaHealthStatus(auth.supabase, owner as any)
    return NextResponse.json({
      ...report,
      reconnectUrl: buildOwnerReconnectUrl(request),
    })
  } catch (error) {
    console.error("[health] Failed to resubscribe webhooks:", error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not re-subscribe webhooks" },
      { status: 502 },
    )
  }
}
