import { createHash } from "node:crypto"
import type { SupabaseClient } from "@supabase/supabase-js"
import { parseContent, resolveFailedDmReply } from "./automation-matching"
import { sendAutomationResponse, sendFollowGate, verifyFollowStatus } from "./automation-response"
import { replyToComment, type SendResult } from "./instagram-api"
import type { Automation } from "./types"

export type CommentOwner = { id: string; business_account_id?: string; page_id?: string; username: string; access_token: string }
export type InstagramComment = { id: string; text: string; timestamp?: string; username?: string; from?: { id?: string; username?: string }; hidden?: boolean }
export const COMMENT_OWNER_FIELDS = "id:id::text,business_account_id:business_account_id::text,page_id,username,access_token"
type ReplyAction = "private" | "public"
export type DeliveryState = "sending" | "sent" | "rejected" | "uncertain" | "rate_limited"
export type DeliveryRecord = {
  private?: DeliveryState
  privateCode?: number
  privateSubcode?: number
  privateDetail?: string
  public?: DeliveryState
}

export function isOwnerApiOutage(code?: number, subcode?: number): boolean {
  return code === 190 || (code === 200 && subcode === 5258005)
}

export function isOwnComment(owner: CommentOwner, comment: InstagramComment) {
  const authorId = comment.from?.id
  return (!!authorId && [owner.id, owner.business_account_id, owner.page_id].includes(authorId)) ||
    (comment.from?.username || comment.username)?.toLowerCase() === owner.username.toLowerCase()
}

function deliveryId(ownerId: string, commentId: string, action: ReplyAction) {
  // webhook_events already has a unique UUID key and service-only access.
  const hash = createHash("sha256").update(`instagram-comment:${ownerId}:${commentId}:${action}`).digest("hex")
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`
}

export async function getCommentDeliveries(db: SupabaseClient, ownerId: string, commentIds: string[]) {
  const deliveries = new Map<string, DeliveryRecord>()
  for (let start = 0; start < commentIds.length; start += 40) {
    const ids = commentIds.slice(start, start + 40).flatMap((id) => [deliveryId(ownerId, id, "private"), deliveryId(ownerId, id, "public")])
    const { data, error } = await db.from("webhook_events").select("data").eq("user_id", ownerId).in("id", ids)
    if (error) throw error
    for (const { data: event } of data || []) {
      const record = deliveries.get(event.comment_id) || {}
      if (event.action === "private") {
        record.private = event.state
        if (typeof event.code === "number") record.privateCode = event.code
        if (typeof event.subcode === "number") record.privateSubcode = event.subcode
        if (typeof event.detail === "string") record.privateDetail = event.detail
      } else if (event.action === "public") {
        record.public = event.state
      }
      deliveries.set(event.comment_id, record)
    }
  }
  return deliveries
}

async function deliverOnce(
  db: SupabaseClient,
  ownerId: string,
  ruleId: string,
  commentId: string,
  action: ReplyAction,
  send: () => Promise<SendResult>,
  extraData?: Record<string, unknown>,
): Promise<{ state: DeliveryState; code?: number; subcode?: number }> {
  const id = deliveryId(ownerId, commentId, action)
  const event = { comment_id: commentId, rule_id: ruleId, action }
  const { error: claimError } = await db.from("webhook_events").insert({
    id, event_type: "instagram_comment_delivery", user_id: ownerId, data: { ...event, ...extraData, state: "sending" },
  })
  if (claimError?.code === "23505") {
    const { data, error } = await db.from("webhook_events").select("data").eq("id", id).eq("user_id", ownerId).single()
    if (error) throw error
    return {
      state: data?.data?.state || "sending",
      code: typeof data?.data?.code === "number" ? data.data.code : undefined,
      subcode: typeof data?.data?.subcode === "number" ? data.data.subcode : undefined,
    }
  }
  if (claimError) throw claimError

  const result = await send()
  const code = result.error?.code
  const subcode = result.error?.error_subcode
  const detail = typeof result.error?.message === "string" ? result.error.message.slice(0, 180) : undefined
  if (!result.ok && (result.status === 429 || [4, 17, 32, 613].includes(code))) {
    const { error } = await db.from("webhook_events").delete().eq("id", id)
    if (error) throw error
    return { state: "rate_limited", code, subcode }
  }

  // Ambiguous delivery is left claimed so a retry cannot post a second reply.
  const state: DeliveryState = result.ok ? "sent" : result.status && result.status < 500 ? "rejected" : "uncertain"
  const { error } = await db.from("webhook_events").update({
    data: {
      ...event,
      ...extraData,
      state,
      ...(code !== undefined ? { code } : {}),
      ...(subcode !== undefined ? { subcode } : {}),
      ...(detail ? { detail } : {}),
    },
  }).eq("id", id)
  if (error) throw error
  return { state, code, subcode }
}

const DEFAULT_PUBLIC_REPLIES = ["Check your DMs! 📥", "Sent! 🔥", "Check inbox! ✨"]

export async function deliverCommentAutomation(
  db: SupabaseClient,
  owner: CommentOwner,
  rule: Automation,
  comment: InstagramComment,
  options: { privateOnly?: boolean; alreadyPublic?: () => Promise<boolean>; recovering?: boolean } = {},
) {
  const content = parseContent(rule.response_content)
  const replyMode = content.reply_mode || "both"
  const result: { private?: DeliveryState; public?: DeliveryState } = {}
  const accountId = owner.business_account_id || owner.page_id || owner.id
  let privateOutcome: { state: DeliveryState; code?: number; subcode?: number } | undefined

  if (replyMode !== "public_only") {
    privateOutcome = await deliverOnce(db, owner.id, rule.id, comment.id, "private", async () => {
      const recipient = { comment_id: comment.id }
      let verifiedFollower = false
      if (content.check_follow === true) {
        const follow = comment.from?.id && await verifyFollowStatus(comment.from.id, owner.access_token)
        if (!follow || follow.follows === false || follow.error === "auth") {
          return sendFollowGate(owner.access_token, recipient, content, { username: owner.username, ruleId: rule.id }, false, accountId)
        }
        verifiedFollower = follow.follows === true
      }
      return sendAutomationResponse(owner.access_token, recipient, content, {
        skipTyping: true,
        skipDelay: options.recovering,
        accountId,
        verifiedFollower,
      })
    })
    result.private = privateOutcome.state
  }

  const privateSucceeded = result.private === "sent"
  const privateFailedByRecipient = (result.private === "rejected" || result.private === "uncertain")
    && !isOwnerApiOutage(privateOutcome?.code, privateOutcome?.subcode)
  const shouldSendNormalPublic = replyMode === "public_only" || (replyMode === "both" && privateSucceeded)
  const shouldSendFallbackPublic = privateFailedByRecipient
    && replyMode !== "public_only"
    && content.fallback_public_reply !== false

  if (!options.privateOnly && (shouldSendNormalPublic || shouldSendFallbackPublic)) {
    const alreadyPublic = await options.alreadyPublic?.()
    const extraData = shouldSendFallbackPublic ? { is_fallback: true, reason_code: privateOutcome?.code } : undefined
    const publicOutcome = await deliverOnce(db, owner.id, rule.id, comment.id, "public", async () => {
      if (alreadyPublic) return { ok: true }
      if (shouldSendFallbackPublic) {
        return replyToComment(
          owner.access_token,
          comment.id,
          resolveFailedDmReply(content.dm_failed_reply, owner.username),
        )
      }
      const customReplies = Array.isArray(content.public_replies)
        ? content.public_replies.filter((reply) => typeof reply === "string" && reply.trim()) : []
      const replies = customReplies.length ? customReplies : DEFAULT_PUBLIC_REPLIES
      const defaultReply = replyMode === "public_only" && !customReplies.length ? "Thanks for commenting!" : null
      return replyToComment(owner.access_token, comment.id, defaultReply || replies[Math.floor(Math.random() * replies.length)])
    }, extraData)
    result.public = publicOutcome.state
  }
  return result
}
