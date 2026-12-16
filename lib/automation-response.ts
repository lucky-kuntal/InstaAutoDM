import {
  buildFollowGateCard,
  getGraphBaseUrl,
  type IGButton,
  type QuickReply,
  sendButtonDM,
  sendCardDM,
  sendMediaDM,
  sendSenderAction,
  sendTextDM,
  type SendResult,
  sleep,
} from "./instagram-api"
import type { ResponseContent } from "./types"

function isUnrecoverablePrivateReplyError(result: SendResult): boolean {
  const code = result.error?.code
  const subcode = result.error?.error_subcode
  return [10, 190, 200].includes(code) || [2534025, 2534022, 10900].includes(subcode)
}

function splitCardText(text: string): { title: string; subtitle?: string } {
  const trimmed = text.trim()
  if (trimmed.length <= 80) return { title: trimmed }
  const breakAt = trimmed.lastIndexOf(" ", 80)
  const split = breakAt > 40 ? breakAt : 80
  return {
    title: trimmed.slice(0, split).trim(),
    subtitle: trimmed.slice(split).trim().slice(0, 80) || undefined,
  }
}

function formatInteractiveAsText(
  baseText: string,
  buttons: IGButton[] = [],
  existingQuickReplies: QuickReply[] = [],
): { text: string; quickReplies?: QuickReply[] } {
  const links: string[] = []
  const postbacks: QuickReply[] = [...existingQuickReplies]

  for (const button of buttons) {
    const title = typeof button?.title === "string" ? button.title.trim() : ""
    if (!title) continue
    if (button.type === "web_url" && typeof button.url === "string" && button.url.startsWith("http")) {
      if (!baseText.includes(button.url)) {
        links.push(`${title}: ${button.url}`)
      }
    } else if (button.type === "postback" && typeof button.payload === "string" && button.payload.trim()) {
      postbacks.push({ title: title.slice(0, 20), payload: button.payload.trim().slice(0, 1000) })
    }
  }

  const combined = links.length ? `${baseText.trim()}\n\n${links.join("\n")}`.trim() : baseText.trim()
  return {
    text: combined.slice(0, 1000),
    quickReplies: postbacks.length ? postbacks.slice(0, 13) : undefined,
  }
}

async function sendTextWithQuickReplyFallback(
  token: string,
  recipient: { id?: string; comment_id?: string },
  text: string,
  quickReplies?: QuickReply[],
  accountId?: string | number | null,
): Promise<SendResult> {
  const res = await sendTextDM(token, recipient, text, quickReplies, accountId)
  if (!res.ok && quickReplies?.length && res.error?.code === 100 && !isUnrecoverablePrivateReplyError(res)) {
    return sendTextDM(token, recipient, text, undefined, accountId)
  }
  return res
}

export async function sendFollowGate(
  token: string,
  recipient: { id?: string; comment_id?: string },
  content: ResponseContent,
  params: Parameters<typeof buildFollowGateCard>[0],
  isRetry = false,
  accountId?: string | number | null,
) {
  const customText = isRetry ? content.not_follow_text : content.gate_text
  const text = typeof customText === "string"
    ? customText.trim().replaceAll("{username}", () => params.username)
    : ""
  const card = buildFollowGateCard({
    ...params,
    buttonLabel: typeof content.gate_button_label === "string" ? content.gate_button_label : undefined,
    linkLabel: typeof content.gate_link_label === "string" ? content.gate_link_label : undefined,
    showLink: content.gate_show_follow_link,
  })

  // Initial comment private replies (recipient.comment_id) allow only one attempt: rich templates with
  // web_url buttons to cold/non-follower accounts frequently fail with Graph code 2 / subcode 1545133
  // and consume the comment's single reply allowance. Quick replies are natively supported on Private Replies.
  if (recipient.comment_id && !recipient.id) {
    const basePrompt = text || card.subtitle || `Follow @${params.username} to unlock this content!`
    const needsHandle = content.gate_show_follow_link !== false
      && !basePrompt.toLowerCase().includes(`@${params.username.toLowerCase()}`)
    const prompt = needsHandle ? `${basePrompt}\n\n👉 @${params.username}` : basePrompt
    const unlockBtn = card.buttons.find((b) => b.type === "postback" && b.payload)
    const quickReplies = unlockBtn?.payload ? [{ title: unlockBtn.title, payload: unlockBtn.payload }] : undefined
    return sendTextWithQuickReplyFallback(token, recipient, prompt.slice(0, 1000), quickReplies, accountId)
  }

  if (text) {
    const result = await sendButtonDM(token, recipient, text, card.buttons, accountId)
    if (result.ok || isUnrecoverablePrivateReplyError(result)) return result
    card.subtitle = text.slice(0, 80)
  }

  const cardResult = await sendCardDM(token, recipient, card, accountId)
  if (cardResult.ok || isUnrecoverablePrivateReplyError(cardResult)) return cardResult

  const fallbackPrompt = text || card.subtitle || `Follow @${params.username} to unlock this content!`
  const formatted = formatInteractiveAsText(fallbackPrompt, card.buttons)
  return sendTextWithQuickReplyFallback(token, recipient, formatted.text, formatted.quickReplies, accountId)
}

// ============================================================
// Unified response sender — handles text, card, media, quick
// replies, typing indicators, and human-like delays.
// ============================================================
export async function sendAutomationResponse(
  token: string,
  recipient: { id?: string; comment_id?: string },
  content: any,
  opts: { skipTyping?: boolean; skipDelay?: boolean; accountId?: string | number | null; verifiedFollower?: boolean } = {},
) {
  const delaySeconds = Number(content.delay_seconds) || 0
  const useTyping = content.typing_indicator === true && recipient.id && !opts.skipTyping

  if (useTyping) await sendSenderAction(token, recipient.id!, "typing_on", opts.accountId)
  if (delaySeconds > 0 && !opts.skipDelay) await sleep(delaySeconds * 1000)

  const quickReplies = Array.isArray(content.quick_replies)
    ? content.quick_replies
        .filter((q: any) => q?.title)
        .map((q: any) => ({ title: q.title, payload: q.payload || `QR_${q.title.toUpperCase().replace(/\s+/g, "_")}` }))
    : undefined

  // Cold comment private replies (unverified follower or check_follow disabled) avoid rich templates
  // so Graph API error code 2 / 1545133 never burns the single-use comment reply slot.
  const isColdCommentReply = Boolean(recipient.comment_id && !recipient.id && !opts.verifiedFollower)

  let result: SendResult
  if (content.media?.url) {
    result = await sendMediaDM(token, recipient, content.media.type || "image", content.media.url, opts.accountId)
    if (result.ok && content.message && recipient.id) {
      result = await sendTextDM(token, recipient, content.message, quickReplies, opts.accountId)
    } else if (!result.ok && content.message && !isUnrecoverablePrivateReplyError(result)) {
      result = await sendTextWithQuickReplyFallback(token, recipient, content.message, quickReplies, opts.accountId)
    }
  } else if (typeof content.text_buttons?.text === "string") {
    const { text, buttons } = content.text_buttons
    const validButtons: IGButton[] = Array.isArray(buttons) ? buttons : []
    if (validButtons.length && !isColdCommentReply) {
      result = await sendButtonDM(token, recipient, text, validButtons, opts.accountId)
      if (!result.ok && !isUnrecoverablePrivateReplyError(result)) {
        if (text.trim().length <= 160) {
          result = await sendCardDM(token, recipient, { ...splitCardText(text), buttons: validButtons }, opts.accountId)
        }
        if (!result.ok && !isUnrecoverablePrivateReplyError(result)) {
          const formatted = formatInteractiveAsText(text, validButtons, quickReplies)
          result = await sendTextWithQuickReplyFallback(token, recipient, formatted.text, formatted.quickReplies, opts.accountId)
        }
      }
    } else {
      const formatted = formatInteractiveAsText(text, validButtons, quickReplies)
      result = await sendTextWithQuickReplyFallback(token, recipient, formatted.text, formatted.quickReplies, opts.accountId)
    }
  } else if (content.card) {
    const cardText = [content.card.title, content.card.subtitle].filter(Boolean).join("\n")
    if (isColdCommentReply) {
      const formatted = formatInteractiveAsText(cardText, content.card.buttons, quickReplies)
      result = await sendTextWithQuickReplyFallback(token, recipient, formatted.text, formatted.quickReplies, opts.accountId)
    } else {
      result = await sendCardDM(token, recipient, content.card, opts.accountId)
      if (!result.ok && !isUnrecoverablePrivateReplyError(result)) {
        const formatted = formatInteractiveAsText(cardText, content.card.buttons, quickReplies)
        result = await sendTextWithQuickReplyFallback(token, recipient, formatted.text, formatted.quickReplies, opts.accountId)
      }
    }
  } else if (content.message) {
    result = await sendTextWithQuickReplyFallback(token, recipient, content.message, quickReplies, opts.accountId)
  } else {
    result = { ok: false, error: "empty content" }
  }

  if (useTyping) await sendSenderAction(token, recipient.id!, "typing_off", opts.accountId)
  return result
}

// ============================================================
// Instagram API Helper: Verifies actual follow status
// API: GET https://graph.instagram.com/v21.0/{recipientId}?fields=is_user_follow_business
// Returns:
//   { follows: true, error: undefined }  → confirmed following
//   { follows: false, error: undefined } → confirmed NOT following
//   { follows: null, error: 'auth' } → auth/permission failure (401, 403) — fail CLOSED
//   { follows: null, error: 'transient' } → transient failure (5xx, timeout) — fail OPEN
// ============================================================
export async function verifyFollowStatus(igScopedId: string, pageAccessToken: string): Promise<{ follows: boolean | null; error?: 'auth' | 'transient' }> {
  try {
    const url = new URL(`${getGraphBaseUrl(pageAccessToken)}/${encodeURIComponent(igScopedId)}`)
    url.searchParams.set("fields", "is_user_follow_business")
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${pageAccessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    })
    const data = await response.json().catch(() => null)
    if (!response.ok || data?.error) {
      const code = data?.error?.code
      console.warn("[webhook] Follow status check failed", { status: response.status, code })
      const isAuthError = response.status === 401 || response.status === 403 || [10, 190, 200].includes(code)
      return { follows: null, error: isAuthError ? 'auth' : 'transient' }
    }
    if (typeof data?.is_user_follow_business !== "boolean") {
      return { follows: null, error: 'auth' }
    }
    return { follows: data.is_user_follow_business }
  } catch (error) {
    console.warn("[webhook] Follow status request failed", error)
    return { follows: null, error: 'transient' }
  }
}
