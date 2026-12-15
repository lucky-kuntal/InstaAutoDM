const IG_GRAPH = "https://graph.instagram.com/v24.0"
const FB_GRAPH = "https://graph.facebook.com/v24.0"

export function isGraphFacebookToken(token?: string | null): boolean {
  if (token) {
    if (token.startsWith("IG")) return false
    if (token.startsWith("EAA")) return true
  }
  return Boolean(process.env.NEXT_PUBLIC_META_CONFIG_ID)
}

export function getGraphBaseUrl(token?: string | null): string {
  return isGraphFacebookToken(token) ? FB_GRAPH : IG_GRAPH
}

export function getAccountNode(token?: string | null, accountId?: string | number | null): string {
  return isGraphFacebookToken(token) && accountId ? String(accountId) : "me"
}

export interface IGButton {
  type: "web_url" | "postback"
  title: string
  url?: string
  payload?: string
}

export interface IGCard {
  title: string
  subtitle?: string
  image_url?: string
  buttons: IGButton[]
}

export interface QuickReply {
  title: string
  payload: string
}

export interface SendResult {
  ok: boolean
  id?: string
  status?: number
  error?: any
}

async function post(path: string, token: string, body: any): Promise<SendResult> {
  try {
    const res = await fetch(`${getGraphBaseUrl(token)}/${path}?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    const json = await res.json()
    if (!res.ok || json.error) {
      console.error(`[ig-api] ${path} failed:`, JSON.stringify(json.error))
      return { ok: false, status: res.status, error: json.error || `HTTP ${res.status}` }
    }
    return { ok: true, id: json.id || json.message_id }
  } catch (e) {
    console.error(`[ig-api] ${path} network error:`, e)
    return { ok: false, error: e }
  }
}

export function buildCardAttachment(card: IGCard) {
  const buttons = (card.buttons || [])
    .filter((b) => b.title)
    .map((b) => ({
      type: b.type,
      title: b.title,
      url: b.type === "web_url" ? b.url : undefined,
      payload: b.type === "postback" ? b.payload : undefined,
    }))
  const element: any = { title: card.title, buttons }
  if (card.subtitle) element.subtitle = card.subtitle
  if (card.image_url?.startsWith("http")) element.image_url = card.image_url
  return {
    attachment: {
      type: "template",
      payload: { template_type: "generic", elements: [element] },
    },
  }
}

/** Build the follower gate shared by comment, story, and DM automations. */
export function buildFollowGateCard(params: {
  username: string
  ruleId: string
  title?: string
  subtitle?: string
  buttonLabel?: string
  linkLabel?: string
  showLink?: boolean
}): IGCard {
  const buttons: IGButton[] = []
  if (params.showLink !== false) {
    buttons.push({
      type: "web_url",
      url: `https://instagram.com/${params.username}`,
      title: params.linkLabel?.trim().slice(0, 20) || "Follow",
    })
  }
  buttons.push({
    type: "postback",
    title: params.buttonLabel?.trim().slice(0, 20) || "I Followed! ✅",
    payload: `UNLOCK_CONTENT_${params.ruleId}`,
  })
  return {
    title: params.title ?? "Before you lose me",
    subtitle: params.subtitle ?? `Follow @${params.username} to unlock this content!`,
    buttons,
  }
}

export async function sendTextDM(
  token: string,
  recipient: { id?: string; comment_id?: string },
  text: string,
  quickReplies?: QuickReply[],
  accountId?: string | number | null,
): Promise<SendResult> {
  const message: any = { text }
  if (quickReplies?.length) {
    message.quick_replies = quickReplies.slice(0, 13).map((q) => ({
      content_type: "text",
      title: q.title.slice(0, 20),
      payload: q.payload,
    }))
  }
  return post(`${getAccountNode(token, accountId)}/messages`, token, { recipient, message })
}

export async function sendCardDM(
  token: string,
  recipient: { id?: string; comment_id?: string },
  card: IGCard,
  accountId?: string | number | null,
): Promise<SendResult> {
  return post(`${getAccountNode(token, accountId)}/messages`, token, { recipient, message: buildCardAttachment(card) })
}

export async function sendButtonDM(
  token: string,
  recipient: { id?: string; comment_id?: string },
  text: string,
  buttons: IGButton[],
  accountId?: string | number | null,
): Promise<SendResult> {
  const templateButtons = buttons.flatMap<IGButton>((button) => {
    const title = typeof button?.title === "string" ? button.title.trim().slice(0, 20) : ""
    if (!title) return []
    if (button.type === "web_url" && typeof button.url === "string" && URL.canParse(button.url)) {
      const url = new URL(button.url)
      if (url.protocol === "https:" || url.protocol === "http:") {
        return [{ type: button.type, title, url: url.href }]
      }
    }
    if (button.type === "postback" && typeof button.payload === "string" && button.payload.trim()) {
      return [{ type: button.type, title, payload: button.payload.trim().slice(0, 1000) }]
    }
    return []
  }).slice(0, 3)

  if (!text.trim() || !templateButtons.length || (!recipient.id && !recipient.comment_id)) {
    return { ok: false, error: "A button message requires a recipient, text, and at least one valid button" }
  }

  return post(`${getAccountNode(token, accountId)}/messages`, token, {
    recipient,
    message: {
      attachment: {
        type: "template",
        payload: { template_type: "button", text: text.slice(0, 640), buttons: templateButtons },
      },
    },
  })
}

export async function sendMediaDM(
  token: string,
  recipient: { id?: string; comment_id?: string },
  mediaType: "image" | "video" | "audio",
  url: string,
  accountId?: string | number | null,
): Promise<SendResult> {
  return post(`${getAccountNode(token, accountId)}/messages`, token, {
    recipient,
    message: { attachment: { type: mediaType, payload: { url } } },
  })
}

export async function sendSenderAction(
  token: string,
  recipientId: string,
  action: "typing_on" | "typing_off" | "mark_seen",
  accountId?: string | number | null,
): Promise<SendResult> {
  return post(`${getAccountNode(token, accountId)}/messages`, token, { recipient: { id: recipientId }, sender_action: action })
}

export async function sendMessageReaction(
  token: string,
  recipientId: string,
  messageId: string,
  reaction = "love",
  accountId?: string | number | null,
): Promise<SendResult> {
  return post(`${getAccountNode(token, accountId)}/messages`, token, {
    recipient: { id: recipientId },
    sender_action: "react",
    payload: { message_id: messageId, reaction },
  })
}

export async function replyToComment(token: string, commentId: string, message: string): Promise<SendResult> {
  return post(`${commentId}/replies`, token, { message })
}

export async function fetchProfile(token: string, igUserId: string): Promise<{ username?: string; name?: string } | null> {
  try {
    const res = await fetch(`${getGraphBaseUrl(token)}/${igUserId}?fields=username,name&access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(5000) })
    const json = await res.json()
    if (!res.ok || json.error) return null
    return json
  } catch {
    return null
  }
}

export async function verifyIdOwnership(token: string, id: string): Promise<boolean> {
  try {
    const res = await fetch(`${getGraphBaseUrl(token)}/${id}?fields=id&access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(5000) })
    return res.ok
  } catch {
    return false
  }
}

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, Math.min(ms, 8000)))
}
