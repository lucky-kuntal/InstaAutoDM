import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { setInstagramSession } from "@/lib/instagram-session"
import { canRegisterOAuthAccount } from "@/lib/owner-auth"

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const code = searchParams.get("code")
  const error = searchParams.get("error")

  if (error) {
    const redirectUrl = new URL("/", request.url)
    redirectUrl.searchParams.set("error", error)
    return NextResponse.redirect(redirectUrl)
  }

  if (code) {
    const redirectUrl = new URL("/", request.url)
    redirectUrl.searchParams.set("code", code)
    return NextResponse.redirect(redirectUrl)
  }

  return NextResponse.json({ error: "Invalid callback" }, { status: 400 })
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { code } = body
    if (!code) return NextResponse.json({ error: "No code" }, { status: 400 })

    // 1. Env Vars
    const configId = process.env.NEXT_PUBLIC_META_CONFIG_ID
    const clientId = process.env.INSTAGRAM_APP_ID || process.env.META_APP_ID || process.env.NEXT_PUBLIC_INSTAGRAM_APP_ID
    const clientSecret = process.env.INSTAGRAM_APP_SECRET || process.env.META_APP_SECRET
    const redirectUri = process.env.NEXT_PUBLIC_INSTAGRAM_REDIRECT_URI

    if (!clientId || !clientSecret || !redirectUri) {
      throw new Error("Missing Env Vars: Check INSTAGRAM_APP_ID / INSTAGRAM_APP_SECRET")
    }

    let accessToken = ""
    let expiresIn = 5184000
    let loginUserId = ""
    let username = ""
    let businessAccountId = ""
    let profilePic: string | null = null

    if (configId) {
      // Unified Login (Meta Business Integration System User Access Token)
      const tokenUrl = new URL("https://graph.facebook.com/v24.0/oauth/access_token")
      tokenUrl.searchParams.set("client_id", clientId)
      tokenUrl.searchParams.set("client_secret", clientSecret)
      tokenUrl.searchParams.set("redirect_uri", redirectUri)
      tokenUrl.searchParams.set("code", code)

      const tokenRes = await fetch(tokenUrl.toString())
      const tokenData = await tokenRes.json()
      if (!tokenRes.ok || tokenData.error || !tokenData.access_token) {
        if (tokenData.error?.message?.includes("authorization code has been used")) {
          return NextResponse.json({ error: "Code already used" }, { status: 400 })
        }
        console.error("[v0] 🔴 Unified Token Error:", JSON.stringify(tokenData, null, 2))
        return NextResponse.json({ error: tokenData.error?.message || "Token failed" }, { status: 400 })
      }

      accessToken = tokenData.access_token
      expiresIn = Number(tokenData.expires_in) || 5184000

      // Resolve connected Instagram Professional account
      const accountsRes = await fetch(
        `https://graph.facebook.com/v24.0/me/assigned_instagram_accounts?fields=id,username,profile_picture_url&access_token=${encodeURIComponent(accessToken)}`,
      )
      const accountsData = await accountsRes.json()
      let igAccount = Array.isArray(accountsData?.data) ? accountsData.data[0] : null

      if (!igAccount?.id) {
        // Fallback: inspect granular_scopes target_ids via debug_token
        try {
          const debugRes = await fetch(
            `https://graph.facebook.com/v24.0/debug_token?input_token=${encodeURIComponent(accessToken)}&access_token=${encodeURIComponent(`${clientId}|${clientSecret}`)}`,
          )
          const debugData = await debugRes.json()
          const targetId = debugData?.data?.granular_scopes?.find((s: any) => Array.isArray(s.target_ids) && s.target_ids.length)?.target_ids?.[0]
          if (targetId) {
            const igRes = await fetch(
              `https://graph.facebook.com/v24.0/${encodeURIComponent(targetId)}?fields=id,username,profile_picture_url&access_token=${encodeURIComponent(accessToken)}`,
            )
            const igJson = await igRes.json()
            if (igJson?.id) igAccount = igJson
          }
        } catch (e) {
          console.error("[v0] Unified debug_token fallback failed:", e)
        }
      }

      if (!igAccount?.id) {
        return NextResponse.json(
          { error: "No Instagram Professional account was shared during login." },
          { status: 400 },
        )
      }

      loginUserId = igAccount.id.toString()
      businessAccountId = loginUserId
      username = igAccount.username || `user_${loginUserId}`
      profilePic = igAccount.profile_picture_url || null
    } else {
      // Legacy Instagram API with Instagram Login
      const tokenParams = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
        code,
      })

      const tokenRes = await fetch("https://api.instagram.com/oauth/access_token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: tokenParams.toString(),
      })

      const tokenData = await tokenRes.json()
      if (!tokenRes.ok) {
        if (tokenData.error_message?.includes("authorization code has been used")) {
          // Harmless double-fire from React StrictMode or double clicks
          return NextResponse.json({ error: "Code already used" }, { status: 400 })
        }
        console.error("[v0] 🔴 Token Error:", JSON.stringify(tokenData, null, 2))
        return NextResponse.json({ error: tokenData.error_description || "Token failed" }, { status: 400 })
      }

      const shortToken = tokenData.access_token
      loginUserId = tokenData.user_id.toString()

      // 3. Exchange for Long Token (60 Days)
      const longLivedUrl = `https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${clientSecret}&access_token=${shortToken}`
      const longRes = await fetch(longLivedUrl)
      const longData = await longRes.json()
      accessToken = longData.access_token || shortToken
      expiresIn = longData.expires_in || 5184000

      // 4. Get Username + IG Professional Account ID (webhook-matching ID)
      username = `user_${loginUserId}`
      businessAccountId = loginUserId // fallback

      try {
        const meRes = await fetch(
          `https://graph.instagram.com/v24.0/me?fields=user_id,username,profile_picture_url&access_token=${accessToken}`
        )
        const meData = await meRes.json()
        console.log("[v0] 📋 /me response:", JSON.stringify(meData))

        if (meData.username) username = meData.username
        if (meData.profile_picture_url) profilePic = meData.profile_picture_url
        if (meData.user_id) {
          businessAccountId = meData.user_id.toString()
          console.log(`[v0] 🎯 Got IG Professional Account ID (user_id): ${businessAccountId}`)
        } else {
          console.warn(`[v0] ⚠️ /me did not return user_id, using loginUserId: ${loginUserId}`)
        }
      } catch (e) {
        console.error("[v0] /me request failed:", e)
      }
    }

    // 6. Enforce personal-owner lockdown BEFORE persisting tokens or subscribing webhooks
    const supabase = await getSupabaseServerClient()
    if (!(await canRegisterOAuthAccount(supabase, loginUserId))) {
      console.warn(`[oauth] Blocked unauthorized login attempt from IG account ${loginUserId} (@${username})`)
      return NextResponse.json(
        { error: "Access denied: this workspace is locked to its personal owner account." },
        { status: 403 },
      )
    }

    if (configId && businessAccountId) {
      try {
        await fetch(
          `https://graph.facebook.com/v24.0/${encodeURIComponent(businessAccountId)}/subscribed_apps?subscribed_fields=comments,messages,messaging_postbacks,message_reactions&access_token=${encodeURIComponent(accessToken)}`,
          { method: "POST" },
        )
      } catch (e) {
        console.warn("[v0] subscribed_apps failed:", e)
      }
    }

    const updates: any = {
      username,
      access_token: accessToken,
      token_expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
      updated_at: new Date().toISOString(),
      business_account_id: businessAccountId,
      page_id: businessAccountId, // Always keep in sync
    }

    console.log(`[v0] 💾 Saving user: ${username} | id=${loginUserId} | biz_id=${businessAccountId}`)

    const { error: upsertError } = await supabase
      .from("users")
      .upsert({ id: loginUserId, ...updates }, { onConflict: "id" })

    if (upsertError) throw upsertError

    const response = NextResponse.json({ success: true, username, userId: loginUserId, profilePic })
    setInstagramSession(response, loginUserId, Number(expiresIn))
    return response

  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
