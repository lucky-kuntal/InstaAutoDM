import type { SupabaseClient } from "@supabase/supabase-js"
import { parseAutomationPosts } from "./automation-posts"
import { COMMENT_OWNER_FIELDS } from "./comment-automation"
import { getAccountNode, getGraphBaseUrl, sendTextDM } from "./instagram-api"
import type { Automation, MediaResponse, ProButton, ResponseContent } from "./types"

export interface OwnerAccount {
  id: string
  business_account_id: string | null
  page_id: string | null
  username: string
  access_token: string
  groq_auto_reply_enabled?: boolean | null
  ai_context?: string | null
  ai_base_url?: string | null
  ai_model?: string | null
}

const OWNER_ACCOUNT_FIELDS = `${COMMENT_OWNER_FIELDS},groq_auto_reply_enabled,ai_context,ai_base_url,ai_model`
const TEST_USER_ID = "9999999999"

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim().replace(/^https:\/\/https:\/\//i, "https://")
  if (!URL.canParse(trimmed)) {
    throw new Error(`Invalid URL: "${raw}"`)
  }
  const parsed = new URL(trimmed)
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported URL protocol "${parsed.protocol}"; expected http or https`)
  }
  return parsed.href
}

function normalizeButtons(buttons: Array<{ type: "web_url" | "postback"; title: string; url?: string; payload?: string }>): Omit<ProButton, "id">[] {
  return buttons
    .slice(0, 3)
    .map((button) => {
      const title = button.title.trim().slice(0, 20)
      if (!title) throw new Error("Each button must have a non-empty title")
      if (button.type === "web_url") {
        if (!button.url?.trim()) throw new Error(`Button "${title}" is missing a url`)
        return { type: "web_url" as const, title, url: normalizeUrl(button.url) }
      }
      const payload = button.payload?.trim()
      if (!payload) throw new Error(`Button "${title}" is missing a postback payload`)
      return { type: "postback" as const, title, payload: payload.slice(0, 1000) }
    })
}

export interface BuildContentInput {
  trigger_source: "comment" | "dm" | "story"
  dm_message?: string
  material_url?: string
  button_label?: string
  buttons?: Array<{ type: "web_url" | "postback"; title: string; url?: string; payload?: string }>
  card?: {
    title: string
    subtitle?: string
    image_url?: string
    buttons: Array<{ type: "web_url" | "postback"; title: string; url?: string; payload?: string }>
  }
  media?: MediaResponse
  quick_replies?: Array<{ title: string; payload?: string }>
  reply_mode?: "both" | "dm_only" | "public_only"
  public_replies?: string[]
  include_replies?: boolean
  fallback_public_reply?: boolean
  dm_failed_reply?: string
  check_follow?: boolean
  gate_text?: string
  not_follow_text?: string
  gate_button_label?: string
  gate_link_label?: string
  gate_show_follow_link?: boolean
  delay_seconds?: number
  typing_indicator?: boolean
  mark_seen?: boolean
}

/**
 * Construct a validated ResponseContent JSON payload matching the dashboard UI and webhook engine.
 */
export function buildResponseContent(input: BuildContentInput): ResponseContent {
  const content: ResponseContent = { check_follow: Boolean(input.check_follow) }

  if (input.check_follow) {
    if (input.gate_text?.trim()) content.gate_text = input.gate_text.trim()
    if (input.not_follow_text?.trim()) content.not_follow_text = input.not_follow_text.trim()
    if (input.gate_button_label?.trim()) content.gate_button_label = input.gate_button_label.trim().slice(0, 20)
    if (input.gate_link_label?.trim()) content.gate_link_label = input.gate_link_label.trim().slice(0, 20)
    if (input.gate_show_follow_link === false) content.gate_show_follow_link = false
  }

  if (typeof input.delay_seconds === "number" && input.delay_seconds > 0) {
    content.delay_seconds = Math.min(Math.floor(input.delay_seconds), 8)
  }
  if (input.typing_indicator === true) content.typing_indicator = true
  if (input.mark_seen === false) content.mark_seen = false

  if (input.trigger_source === "comment") {
    content.reply_mode = input.reply_mode || "both"
    const cleanPublicReplies = (input.public_replies || []).map((r) => r.trim()).filter(Boolean)
    if (cleanPublicReplies.length > 0) content.public_replies = cleanPublicReplies
    if (input.include_replies === true) content.include_replies = true
    if (content.reply_mode !== "public_only") {
      content.fallback_public_reply = input.fallback_public_reply !== false
      if (content.fallback_public_reply && input.dm_failed_reply?.trim()) {
        content.dm_failed_reply = input.dm_failed_reply.trim().slice(0, 640)
      }
    }
  }

  if (content.reply_mode === "public_only") {
    return content
  }

  if (input.media?.url) {
    content.media = { type: input.media.type || "image", url: normalizeUrl(input.media.url) }
    if (input.dm_message?.trim()) content.message = input.dm_message.trim()
  } else if (input.card?.title?.trim()) {
    content.card = {
      title: input.card.title.trim(),
      subtitle: input.card.subtitle?.trim() || undefined,
      image_url: input.card.image_url?.trim() ? normalizeUrl(input.card.image_url) : undefined,
      buttons: normalizeButtons(input.card.buttons || []),
    }
  } else if (input.material_url?.trim()) {
    const text = input.dm_message?.trim()
    if (!text) throw new Error("dm_message is required when material_url is provided")
    content.text_buttons = {
      text: text.slice(0, 640),
      buttons: [
        {
          type: "web_url",
          title: (input.button_label?.trim() || "Get Access").slice(0, 20),
          url: normalizeUrl(input.material_url),
        },
      ],
    }
  } else if (input.buttons?.length) {
    const text = input.dm_message?.trim()
    if (!text) throw new Error("dm_message is required when buttons are provided")
    content.text_buttons = {
      text: text.slice(0, 640),
      buttons: normalizeButtons(input.buttons),
    }
  } else if (input.dm_message?.trim()) {
    content.message = input.dm_message.trim()
  } else {
    throw new Error("Provide dm_message (or card/media) unless reply_mode is public_only")
  }

  if (!content.text_buttons && input.quick_replies?.length) {
    const cleanQr = input.quick_replies
      .filter((q) => q.title?.trim())
      .slice(0, 4)
      .map((q) => ({ title: q.title.trim().slice(0, 20), payload: q.payload?.trim() }))
    if (cleanQr.length > 0) content.quick_replies = cleanQr
  }

  return content
}

/**
 * Resolve the target Instagram owner account (explicit ID/username, env default, or primary account).
 */
export async function resolveOwnerAccount(supabase: SupabaseClient, identifier?: string | null): Promise<OwnerAccount> {
  const raw = identifier?.trim() || process.env.OWNER_INSTAGRAM_USER_ID?.trim()

  if (raw) {
    const clean = raw.replace(/^@/, "")
    const query = supabase.from("users").select(OWNER_ACCOUNT_FIELDS)
    const { data, error } = /^\d{1,32}$/.test(clean)
      ? await query.or(`id.eq.${clean},business_account_id.eq.${clean},page_id.eq.${clean}`).limit(1).maybeSingle()
      : await query.ilike("username", clean).limit(1).maybeSingle()

    if (error) throw error
    if (!data) throw new Error(`Instagram account "${raw}" not found in database`)
    return data as unknown as OwnerAccount
  }

  const { data: rows, error } = await supabase
    .from("users")
    .select(OWNER_ACCOUNT_FIELDS)
    .neq("id", TEST_USER_ID)
    .order("updated_at", { ascending: false })
    .limit(1)

  if (error) throw error
  if (!rows?.length) throw new Error("No connected Instagram account found. Connect Instagram first.")
  return rows[0] as unknown as OwnerAccount
}

export async function listAutomationsForUser(
  supabase: SupabaseClient,
  userId: string,
  filters?: { trigger_source?: "comment" | "dm" | "story"; is_active?: boolean },
): Promise<Automation[]> {
  let query = supabase
    .from("automations")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })

  if (filters?.trigger_source) query = query.eq("trigger_source", filters.trigger_source)
  if (typeof filters?.is_active === "boolean") query = query.eq("is_active", filters.is_active)

  const { data, error } = await query
  if (error) throw error
  return (data || []) as Automation[]
}

export interface CreateAutomationInput {
  userId: string
  name: string
  trigger_source: "comment" | "dm" | "story"
  trigger_type?: string
  trigger_value: string
  content: ResponseContent
  specific_media_id?: string | null
  is_active?: boolean
}

export async function createAutomationForUser(supabase: SupabaseClient, input: CreateAutomationInput): Promise<Automation> {
  if (!["comment", "dm", "story"].includes(input.trigger_source)) {
    throw new Error("Invalid trigger_source; expected comment, dm, or story")
  }
  const name = input.name?.trim()
  if (!name) throw new Error("Automation name is required")
  const triggerType = input.trigger_type || "keyword"
  const rawTrigger = triggerType === "reply_all" ? (input.trigger_value?.trim() || "ALL_COMMENTS") : input.trigger_value?.trim()
  if (!rawTrigger) throw new Error("Trigger value or keyword is required")

  const postIds = parseAutomationPosts(input.specific_media_id ?? null)
  const finalTriggerValue =
    triggerType === "postback"
      ? `PAYLOAD_${Date.now()}_${Math.random().toString(36).substring(7)}`
      : triggerType === "reply_all"
        ? "ALL_COMMENTS"
        : rawTrigger.toLowerCase()

  const { data, error } = await supabase
    .from("automations")
    .insert({
      user_id: input.userId,
      name,
      trigger_source: input.trigger_source,
      trigger_type: triggerType,
      trigger_value: finalTriggerValue,
      response_type: "pro",
      response_content: input.content,
      is_active: input.is_active ?? true,
      specific_media_id: postIds,
    })
    .select()
    .single()

  if (error) throw error
  return data as Automation
}

export interface UpdateAutomationPatch {
  name?: string
  trigger_source?: "comment" | "dm" | "story"
  trigger_type?: string
  trigger_value?: string
  content?: ResponseContent
  specific_media_id?: string | null
  is_active?: boolean
}

export async function updateAutomationForUser(
  supabase: SupabaseClient,
  userId: string,
  id: string,
  patch: UpdateAutomationPatch,
): Promise<Automation> {
  if (patch.trigger_source && !["comment", "dm", "story"].includes(patch.trigger_source)) {
    throw new Error("Invalid trigger_source; expected comment, dm, or story")
  }

  const updateData: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (patch.name !== undefined) updateData.name = patch.name.trim()
  if (patch.trigger_source !== undefined) updateData.trigger_source = patch.trigger_source
  if (patch.trigger_type !== undefined) updateData.trigger_type = patch.trigger_type
  if (patch.trigger_value !== undefined) {
    updateData.trigger_value = patch.trigger_type === "reply_all" ? "ALL_COMMENTS" : patch.trigger_value.trim().toLowerCase()
  }
  if (patch.content !== undefined) updateData.response_content = patch.content
  if (patch.specific_media_id !== undefined) updateData.specific_media_id = parseAutomationPosts(patch.specific_media_id)
  if (typeof patch.is_active === "boolean") updateData.is_active = patch.is_active

  const { data, error } = await supabase
    .from("automations")
    .update(updateData)
    .eq("id", id)
    .eq("user_id", userId)
    .select()
    .single()

  if (error) throw error
  if (!data) throw new Error(`Automation ${id} not found`)
  return data as Automation
}

export async function setAutomationActiveState(
  supabase: SupabaseClient,
  userId: string,
  id: string,
  isActive: boolean,
): Promise<Automation> {
  return updateAutomationForUser(supabase, userId, id, { is_active: isActive })
}

export async function duplicateAutomationForUser(supabase: SupabaseClient, userId: string, id: string): Promise<Automation | null> {
  const { data: original, error: fetchError } = await supabase
    .from("automations")
    .select("*")
    .eq("id", id)
    .eq("user_id", userId)
    .single()

  if (fetchError || !original) return null
  const { id: _id, created_at: _c, updated_at: _u, ...rest } = original
  const { data, error } = await supabase
    .from("automations")
    .insert({ ...rest, name: `${original.name} (copy)`, is_active: false })
    .select()
    .single()

  if (error) throw error
  return data as Automation
}

export async function deleteAutomationForUser(supabase: SupabaseClient, userId: string, id: string): Promise<void> {
  const { error } = await supabase.from("automations").delete().eq("id", id).eq("user_id", userId)
  if (error) throw error
}

export async function fetchUserMediaList(
  owner: Pick<OwnerAccount, "id" | "access_token" | "business_account_id" | "page_id">,
  limit = 24,
) {
  const accountNode = getAccountNode(owner.access_token, owner.page_id || owner.business_account_id || owner.id)
  const url = new URL(`${getGraphBaseUrl(owner.access_token)}/${accountNode}/media`)
  url.searchParams.set("fields", "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp")
  url.searchParams.set("limit", String(Math.min(Math.max(limit, 1), 50)))

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${owner.access_token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok || data?.error || !Array.isArray(data?.data)) {
    const err = new Error(data?.error?.message || "Unable to fetch Instagram media") as Error & { code?: number; status?: number }
    err.code = data?.error?.code
    err.status = res.status
    throw err
  }

  return data.data.map((media: any) => ({
    ...media,
    image_url: media.thumbnail_url || media.media_url || null,
  }))
}

export async function sendAndLogDM(
  supabase: SupabaseClient,
  owner: Pick<OwnerAccount, "id" | "access_token" | "business_account_id" | "page_id" | "username">,
  recipientId: string,
  message: string,
) {
  const accountNode = owner.page_id || owner.business_account_id || owner.id
  const result = await sendTextDM(owner.access_token, { id: recipientId }, message, undefined, accountNode)
  if (!result.ok) {
    throw new Error(result.error?.message || "Failed to send Instagram DM")
  }

  const { data: conversation } = await supabase
    .from("conversations")
    .select("id")
    .eq("user_id", owner.id)
    .eq("recipient_id", recipientId)
    .maybeSingle()

  if (conversation) {
    await supabase.from("messages").insert({
      id: result.id || `mid_mcp_${Date.now()}_${Math.random()}`,
      conversation_id: conversation.id,
      user_id: owner.id,
      sender_id: accountNode,
      sender_username: owner.username,
      content: message,
      is_from_instagram: false,
    })
    await supabase
      .from("conversations")
      .update({ last_message_at: new Date().toISOString() })
      .eq("id", conversation.id)
  }

  return result
}
