import type { SupabaseClient } from "@supabase/supabase-js"
import { getAccountNode, getGraphBaseUrl } from "./instagram-api"

export type MetaHealthState =
  | "ok"
  | "meta_checkpoint_blocked"
  | "token_expired"
  | "webhook_unsubscribed"
  | "error"

export interface MetaHealthReport {
  status: MetaHealthState
  headline: string
  detail: string
  code?: number
  subcode?: number
  account: {
    id: string
    username: string
    followers_count?: number
    media_count?: number
  }
  webhooks: {
    subscribed: boolean
    fields: string[]
  }
  recentDeliveries: {
    privateSent: number
    privateRejected: number
    publicSent: number
    fallbackSent: number
    lastEventAt: string | null
    recentErrors: Array<{ commentId: string; code?: number; subcode?: number; detail?: string; at?: string }>
  }
}

export async function getMetaHealthStatus(
  supabase: SupabaseClient,
  owner: { id: string; username: string; access_token: string; business_account_id?: string | null; page_id?: string | null },
): Promise<MetaHealthReport> {
  const accountNode = getAccountNode(owner.access_token, owner.page_id || owner.business_account_id || owner.id)
  const baseUrl = getGraphBaseUrl(owner.access_token)

  // Fetch recent delivery metrics from webhook_events regardless of Meta status
  const { data: recentEvents } = await supabase
    .from("webhook_events")
    .select("data, processed_at")
    .eq("user_id", owner.id)
    .eq("event_type", "instagram_comment_delivery")
    .order("processed_at", { ascending: false })
    .limit(50)

  let privateSent = 0
  let privateRejected = 0
  let publicSent = 0
  let fallbackSent = 0
  const recentErrors: Array<{ commentId: string; code?: number; subcode?: number; detail?: string; at?: string }> = []

  for (const row of recentEvents || []) {
    const d = (row.data || {}) as Record<string, any>
    if (d.action === "private" && d.state === "sent") privateSent++
    if (d.action === "private" && (d.state === "rejected" || d.state === "uncertain")) {
      privateRejected++
      if (recentErrors.length < 5) {
        recentErrors.push({
          commentId: String(d.comment_id || ""),
          code: d.code,
          subcode: d.subcode,
          detail: d.detail,
          at: row.processed_at,
        })
      }
    }
    if (d.action === "public" && d.state === "sent") {
      publicSent++
      if (d.is_fallback) fallbackSent++
    }
  }

  const recentDeliveries = {
    privateSent,
    privateRejected,
    publicSent,
    fallbackSent,
    lastEventAt: recentEvents?.[0]?.processed_at || null,
    recentErrors,
  }

  try {
    const meRes = await fetch(
      `${baseUrl}/${encodeURIComponent(accountNode)}?fields=id,username,followers_count,media_count`,
      {
        headers: { Authorization: `Bearer ${owner.access_token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      },
    )
    const meJson = await meRes.json().catch(() => null)

    if (!meRes.ok || meJson?.error) {
      const code = meJson?.error?.code as number | undefined
      const subcode = meJson?.error?.error_subcode as number | undefined
      const message = meJson?.error?.message || `HTTP ${meRes.status}`

      if (code === 200 && subcode === 5258005) {
        return {
          status: "meta_checkpoint_blocked",
          headline: "Meta API Access Blocked (Checkpoint 5258005)",
          detail:
            "Meta has placed a security verification checkpoint on the Facebook developer profile/app. Clear it in Facebook / Business Support Home, then reconnect.",
          code,
          subcode,
          account: { id: owner.id, username: owner.username },
          webhooks: { subscribed: false, fields: [] },
          recentDeliveries,
        }
      }

      if (meRes.status === 401 || code === 190 || code === 102) {
        return {
          status: "token_expired",
          headline: "Instagram Token Expired",
          detail: message,
          code,
          subcode,
          account: { id: owner.id, username: owner.username },
          webhooks: { subscribed: false, fields: [] },
          recentDeliveries,
        }
      }

      return {
        status: "error",
        headline: "Meta API Error",
        detail: message,
        code,
        subcode,
        account: { id: owner.id, username: owner.username },
        webhooks: { subscribed: false, fields: [] },
        recentDeliveries,
      }
    }

    const subRes = await fetch(`${baseUrl}/${encodeURIComponent(accountNode)}/subscribed_apps`, {
      headers: { Authorization: `Bearer ${owner.access_token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    })
    const subJson = await subRes.json().catch(() => null)
    const fields: string[] = Array.isArray(subJson?.data?.[0]?.subscribed_fields)
      ? subJson.data[0].subscribed_fields
      : []
    const subscribed = fields.includes("comments") && fields.includes("messages")

    if (!subscribed) {
      return {
        status: "webhook_unsubscribed",
        headline: "Webhook Subscription Missing",
        detail: "Meta token works, but comments/messages webhook events are not active. Click Re-subscribe Webhooks.",
        account: {
          id: String(meJson.id || owner.id),
          username: meJson.username || owner.username,
          followers_count: meJson.followers_count,
          media_count: meJson.media_count,
        },
        webhooks: { subscribed: false, fields },
        recentDeliveries,
      }
    }

    return {
      status: "ok",
      headline: "Meta API & Webhooks Live",
      detail: `Connected to @${meJson.username || owner.username} with live comments, messages & postback webhooks.`,
      account: {
        id: String(meJson.id || owner.id),
        username: meJson.username || owner.username,
        followers_count: meJson.followers_count,
        media_count: meJson.media_count,
      },
      webhooks: { subscribed: true, fields },
      recentDeliveries,
    }
  } catch (error) {
    return {
      status: "error",
      headline: "Could not reach Meta Graph API",
      detail: error instanceof Error ? error.message : "Network error",
      account: { id: owner.id, username: owner.username },
      webhooks: { subscribed: false, fields: [] },
      recentDeliveries,
    }
  }
}

export async function resubscribeOwnerWebhooks(
  owner: { id: string; access_token: string; business_account_id?: string | null; page_id?: string | null },
) {
  const accountNode = getAccountNode(owner.access_token, owner.page_id || owner.business_account_id || owner.id)
  const baseUrl = getGraphBaseUrl(owner.access_token)
  const res = await fetch(
    `${baseUrl}/${encodeURIComponent(accountNode)}/subscribed_apps?subscribed_fields=comments,messages,messaging_postbacks,message_reactions`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${owner.access_token}` },
      signal: AbortSignal.timeout(8000),
    },
  )
  const json = await res.json().catch(() => null)
  if (!res.ok || json?.error) {
    throw new Error(json?.error?.message || `Failed to subscribe webhooks (${res.status})`)
  }
  return json
}
