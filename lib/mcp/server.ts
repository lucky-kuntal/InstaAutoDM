import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import {
  buildResponseContent,
  createAutomationForUser,
  deleteAutomationForUser,
  fetchUserMediaList,
  listAutomationsForUser,
  resolveOwnerAccount,
  sendAndLogDM,
  setAutomationActiveState,
  updateAutomationForUser,
} from "@/lib/automation-service"
import { parseAutomationPosts } from "@/lib/automation-posts"
import { parseContent } from "@/lib/automation-matching"
import { alreadyRepliedPublicly, findRecoveryComments, getCommentAutomations } from "@/lib/comment-recovery"
import { deliverCommentAutomation, getCommentDeliveries } from "@/lib/comment-automation"
import { getAccountNode, getGraphBaseUrl } from "@/lib/instagram-api"
import type { ResponseContent } from "@/lib/types"

const accountParam = z
  .string()
  .optional()
  .describe("Optional Instagram username (e.g. studyy.wallah) or account ID. Defaults to your connected personal account.")

function ok(payload: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
  }
}

function fail(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true as const,
  }
}

function runTool<T>(handler: (args: T) => Promise<ReturnType<typeof ok>>) {
  return async (args: T) => {
    try {
      return await handler(args)
    } catch (error) {
      return fail(error)
    }
  }
}

function joinKeywords(keywords?: string[], fallback = "*"): string {
  const cleaned = (keywords || []).map((k) => k.trim()).filter(Boolean)
  return cleaned.length > 0 ? cleaned.join(", ") : fallback
}

const ButtonSchema = z.object({
  type: z.enum(["web_url", "postback"]),
  title: z.string().min(1).describe("Button label (max 20 chars)"),
  url: z.string().optional().describe("Target https URL when type is web_url"),
  payload: z.string().optional().describe("Postback payload when type is postback"),
})

/**
 * Create a fresh, stateless MCP server instance wired to Supabase and Meta Graph API.
 */
export function createInstaAutoMcpServer(): McpServer {
  const server = new McpServer({
    name: "insta-autodm",
    version: "1.0.0",
  })

  // 1. Account Status & Overview
  server.registerTool(
    "get_account_status",
    {
      title: "Get Instagram Account Status",
      description:
        "Verify the connected Instagram Professional account, AI auto-reply state, and automation/inbox counts. Call this first when unsure which account is active.",
      inputSchema: { account: accountParam },
    },
    runTool(async ({ account }) => {
      const supabase = await getSupabaseServerClient()
      const owner = await resolveOwnerAccount(supabase, account)

      const [totalAuto, activeAuto, convCount, sentCount] = await Promise.all([
        supabase.from("automations").select("*", { count: "exact", head: true }).eq("user_id", owner.id),
        supabase.from("automations").select("*", { count: "exact", head: true }).eq("user_id", owner.id).eq("is_active", true),
        supabase.from("conversations").select("*", { count: "exact", head: true }).eq("user_id", owner.id),
        supabase.from("messages").select("*", { count: "exact", head: true }).eq("user_id", owner.id).eq("is_from_instagram", false),
      ])

      return ok({
        account: {
          user_id: owner.id,
          username: owner.username,
          business_account_id: owner.business_account_id,
          has_token: Boolean(owner.access_token),
          ai_auto_reply_enabled: Boolean(owner.groq_auto_reply_enabled),
          ai_model: owner.ai_model || process.env.AI_MODEL || "qwen/qwen3.8-27b",
          has_ai_context: Boolean(owner.ai_context),
        },
        stats: {
          total_automations: totalAuto.count || 0,
          active_automations: activeAuto.count || 0,
          conversations: convCount.count || 0,
          messages_sent: sentCount.count || 0,
        },
      })
    }),
  )

  // 2. List Recent Instagram Media (Reels & Posts)
  server.registerTool(
    "list_instagram_media",
    {
      title: "List Instagram Reels & Posts",
      description:
        "Fetch recent Reels and Posts from Instagram with their IDs, captions, media_type, and permalinks. Use the returned id in post_ids when setting up a Reel-specific Comment-to-DM automation.",
      inputSchema: {
        account: accountParam,
        limit: z.number().int().min(1).max(25).default(12).describe("Number of recent posts/reels to fetch"),
        media_type: z
          .enum(["ALL", "VIDEO", "IMAGE", "CAROUSEL_ALBUM"])
          .default("ALL")
          .describe("Filter by Instagram media_type (Reels are VIDEO)"),
      },
    },
    runTool(async ({ account, limit, media_type }) => {
      const supabase = await getSupabaseServerClient()
      const owner = await resolveOwnerAccount(supabase, account)
      const media = await fetchUserMediaList(owner, limit)
      const filtered = media_type === "ALL" ? media : media.filter((item: any) => item.media_type === media_type)
      return ok({
        username: owner.username,
        count: filtered.length,
        media: filtered.map((m: any) => ({
          id: m.id,
          media_type: m.media_type,
          caption: m.caption || "",
          permalink: m.permalink || null,
          timestamp: m.timestamp || null,
          image_url: m.image_url || null,
        })),
      })
    }),
  )

  // 3. List Automations
  server.registerTool(
    "list_automations",
    {
      title: "List Automation Rules",
      description: "List existing Comment, DM, or Story automation rules for the connected Instagram account.",
      inputSchema: {
        account: accountParam,
        trigger_source: z.enum(["comment", "dm", "story"]).optional().describe("Filter by trigger source"),
        is_active: z.boolean().optional().describe("Filter by active/paused status"),
      },
    },
    runTool(async ({ account, trigger_source, is_active }) => {
      const supabase = await getSupabaseServerClient()
      const owner = await resolveOwnerAccount(supabase, account)
      const rules = await listAutomationsForUser(supabase, owner.id, { trigger_source, is_active })
      return ok({ username: owner.username, count: rules.length, automations: rules })
    }),
  )

  // 4. Create Comment-to-DM Funnel (primary material launch tool)
  server.registerTool(
    "create_comment_to_dm_automation",
    {
      title: "Create Comment-to-DM Automation",
      description:
        "Create a live Instagram Comment-to-DM automation rule (ideal when publishing a new Reel or study material). Supports keyword triggers or reply-all, targeting specific Reel/Post IDs or all posts, rotating public comment replies, DM text + CTA link button, and optional follow-gate.",
      inputSchema: {
        account: accountParam,
        name: z.string().min(1).describe("Friendly rule name, e.g. 'Class 12 Maths Notes Funnel'"),
        keywords: z
          .array(z.string().min(1))
          .optional()
          .describe("Comment trigger words (case-insensitive), e.g. ['NOTES', 'PDF']. Omit if reply_all=true."),
        reply_all: z.boolean().default(false).describe("Set true to trigger on every comment instead of specific keywords"),
        post_ids: z
          .array(z.string().regex(/^\d{1,32}$/))
          .optional()
          .describe("Optional array of Instagram Reel/Post IDs from list_instagram_media. Omit to apply globally."),
        dm_message: z.string().optional().describe("Private DM text sent to the commenter (max 640 chars when button is included)"),
        material_url: z.string().optional().describe("Optional https URL for your study material/product (adds a clickable CTA button in DM)"),
        button_label: z.string().optional().describe("CTA button label (max 20 chars), e.g. 'Get Notes 📚'"),
        buttons: z.array(ButtonSchema).max(3).optional().describe("Optional custom buttons (up to 3) instead of single material_url"),
        public_replies: z
          .array(z.string().min(1))
          .optional()
          .describe("Rotating public replies posted under the user's comment, e.g. ['Check your DM! 📩', 'Sent! 📚']"),
        reply_mode: z.enum(["both", "dm_only", "public_only"]).default("both").describe("Reply via DM + public comment, DM only, or public only"),
        include_replies: z.boolean().default(false).describe("Also trigger on replies to existing comments"),
        fallback_public_reply: z.boolean().default(true).describe("Post a public comment warning when a private account / restricted DM blocks delivery"),
        dm_failed_reply: z.string().optional().describe("Custom public reply text when DM is blocked (supports {username})"),
        check_follow: z.boolean().default(false).describe("Require user to follow your account before unlocking the link"),
        gate_text: z.string().optional().describe("Custom message shown when user does not follow yet"),
        not_follow_text: z.string().optional().describe("Retry message if user clicks 'I Followed' without following"),
        delay_seconds: z.number().int().min(0).max(8).default(0).describe("Optional natural delay before sending DM (0-8s)"),
        is_active: z.boolean().default(true).describe("Whether to activate the rule immediately"),
      },
    },
    runTool(async (args) => {
      if (!args.reply_all && (!args.keywords || args.keywords.every((k) => !k.trim()))) {
        throw new Error("Provide at least one keyword in `keywords` (e.g. ['NOTES']) or set `reply_all: true`.")
      }
      const supabase = await getSupabaseServerClient()
      const owner = await resolveOwnerAccount(supabase, args.account)
      const content = buildResponseContent({
        trigger_source: "comment",
        dm_message: args.dm_message,
        material_url: args.material_url,
        button_label: args.button_label,
        buttons: args.buttons,
        public_replies: args.public_replies,
        reply_mode: args.reply_mode,
        include_replies: args.include_replies,
        fallback_public_reply: args.fallback_public_reply,
        dm_failed_reply: args.dm_failed_reply,
        check_follow: args.check_follow,
        gate_text: args.gate_text,
        not_follow_text: args.not_follow_text,
        delay_seconds: args.delay_seconds,
      })
      const created = await createAutomationForUser(supabase, {
        userId: owner.id,
        name: args.name,
        trigger_source: "comment",
        trigger_type: args.reply_all ? "reply_all" : "keyword",
        trigger_value: args.reply_all ? "ALL_COMMENTS" : joinKeywords(args.keywords),
        content,
        specific_media_id: args.post_ids?.length ? args.post_ids.join(",") : null,
        is_active: args.is_active,
      })
      return ok({ created: true, username: owner.username, automation: created })
    }),
  )

  // 5. Create DM or Story Automation
  server.registerTool(
    "create_dm_or_story_automation",
    {
      title: "Create DM or Story Automation",
      description: "Create an Instagram DM keyword auto-reply or Story automation (mention, reaction, or reply).",
      inputSchema: {
        account: accountParam,
        name: z.string().min(1).describe("Friendly rule name"),
        trigger_source: z.enum(["dm", "story"]).describe("Trigger source: 'dm' or 'story'"),
        story_trigger_type: z
          .enum(["mention", "reaction", "reply"])
          .optional()
          .describe("Required when trigger_source='story': mention, reaction, or reply"),
        keywords: z
          .array(z.string().min(1))
          .optional()
          .describe("Trigger keywords (or emojis for story reactions). Omit if match_all=true or story mention."),
        match_all: z.boolean().default(false).describe("Match any DM or story event using '*' / 'ALL'"),
        dm_message: z.string().min(1).describe("Message sent to the user"),
        material_url: z.string().optional().describe("Optional https URL to include as a clickable CTA button"),
        button_label: z.string().optional().describe("CTA button label (max 20 chars)"),
        check_follow: z.boolean().default(false).describe("Require user to follow before sending content"),
        gate_text: z.string().optional().describe("Custom follow-gate prompt text"),
        typing_indicator: z.boolean().default(true).describe("Show typing indicator before sending DM"),
        is_active: z.boolean().default(true),
      },
    },
    runTool(async (args) => {
      const supabase = await getSupabaseServerClient()
      const owner = await resolveOwnerAccount(supabase, args.account)
      const triggerType = args.trigger_source === "story" ? args.story_trigger_type || "reply" : "keyword"
      const hasKeywords = Boolean(args.keywords?.some((k) => k.trim()))

      if (args.trigger_source === "dm" && !args.match_all && !hasKeywords) {
        throw new Error("Provide `keywords` for DM automation or set `match_all: true`.")
      }

      const triggerValue =
        args.trigger_source === "story" && triggerType === "mention"
          ? "ALL_MENTIONS"
          : args.match_all || !hasKeywords
            ? args.trigger_source === "story" && triggerType === "reaction"
              ? "ALL_REACTIONS"
              : "*"
            : joinKeywords(args.keywords)

      const content = buildResponseContent({
        trigger_source: args.trigger_source,
        dm_message: args.dm_message,
        material_url: args.material_url,
        button_label: args.button_label,
        check_follow: args.check_follow,
        gate_text: args.gate_text,
        typing_indicator: args.typing_indicator,
      })

      const created = await createAutomationForUser(supabase, {
        userId: owner.id,
        name: args.name,
        trigger_source: args.trigger_source,
        trigger_type: triggerType,
        trigger_value: triggerValue,
        content,
        is_active: args.is_active,
      })
      return ok({ created: true, username: owner.username, automation: created })
    }),
  )

  // 6. Update Automation
  server.registerTool(
    "update_automation",
    {
      title: "Update Automation Rule",
      description:
        "Update an existing automation's name, keywords, target post_ids, DM text, material_url/button_label, public_replies, follow gate, or active state. Unspecified fields are preserved.",
      inputSchema: {
        account: accountParam,
        id: z.string().uuid().describe("Automation UUID from list_automations"),
        name: z.string().min(1).optional(),
        keywords: z.array(z.string().min(1)).optional(),
        reply_all: z.boolean().optional(),
        post_ids: z
          .array(z.string().regex(/^\d{1,32}$/))
          .optional()
          .describe("Pass [] to switch back to All posts/reels, or array of Reel/Post IDs"),
        dm_message: z.string().optional(),
        material_url: z.string().optional().describe("Pass new https URL, or empty string '' to remove button"),
        button_label: z.string().max(20).optional(),
        public_replies: z.array(z.string().min(1)).optional(),
        reply_mode: z.enum(["both", "dm_only", "public_only"]).optional(),
        fallback_public_reply: z.boolean().optional(),
        dm_failed_reply: z.string().optional(),
        check_follow: z.boolean().optional(),
        is_active: z.boolean().optional(),
      },
    },
    runTool(async (args) => {
      const supabase = await getSupabaseServerClient()
      const owner = await resolveOwnerAccount(supabase, args.account)
      const { data: existing, error } = await supabase
        .from("automations")
        .select("*")
        .eq("id", args.id)
        .eq("user_id", owner.id)
        .single()

      if (error || !existing) throw new Error(`Automation ${args.id} not found`)

      const prevContent: ResponseContent = parseContent(existing.response_content)
      const prevText = prevContent.text_buttons?.text ?? prevContent.message ?? ""
      const prevUrl = prevContent.text_buttons?.buttons?.find((b) => b.type === "web_url")?.url
      const prevLabel = prevContent.text_buttons?.buttons?.find((b) => b.type === "web_url")?.title

      const nextUrl = args.material_url !== undefined ? args.material_url : prevUrl
      const nextText = args.dm_message !== undefined ? args.dm_message : prevText

      const nextContent = buildResponseContent({
        trigger_source: existing.trigger_source,
        dm_message: nextText,
        material_url: nextUrl || undefined,
        button_label: args.button_label ?? prevLabel,
        public_replies: args.public_replies ?? prevContent.public_replies,
        reply_mode: args.reply_mode ?? prevContent.reply_mode,
        include_replies: prevContent.include_replies,
        fallback_public_reply: args.fallback_public_reply ?? prevContent.fallback_public_reply,
        dm_failed_reply: args.dm_failed_reply ?? prevContent.dm_failed_reply,
        check_follow: args.check_follow ?? prevContent.check_follow,
        gate_text: prevContent.gate_text,
        not_follow_text: prevContent.not_follow_text,
        gate_button_label: prevContent.gate_button_label,
        gate_link_label: prevContent.gate_link_label,
        gate_show_follow_link: prevContent.gate_show_follow_link,
        delay_seconds: prevContent.delay_seconds,
        typing_indicator: prevContent.typing_indicator,
      })

      const triggerType =
        args.reply_all === true ? "reply_all" : args.keywords?.length ? "keyword" : existing.trigger_type
      const triggerValue =
        args.reply_all === true
          ? "ALL_COMMENTS"
          : args.keywords?.length
            ? joinKeywords(args.keywords)
            : existing.trigger_value

      const updated = await updateAutomationForUser(supabase, owner.id, args.id, {
        name: args.name,
        trigger_type: triggerType,
        trigger_value: triggerValue,
        content: nextContent,
        specific_media_id:
          args.post_ids !== undefined ? (args.post_ids.length ? parseAutomationPosts(args.post_ids.join(",")) : null) : undefined,
        is_active: args.is_active,
      })
      return ok({ updated: true, automation: updated })
    }),
  )

  // 7. Toggle Automation
  server.registerTool(
    "toggle_automation",
    {
      title: "Enable or Pause Automation",
      description: "Quickly activate or pause an existing automation rule by ID.",
      inputSchema: {
        account: accountParam,
        id: z.string().uuid().describe("Automation UUID"),
        is_active: z.boolean().describe("true to activate, false to pause"),
      },
    },
    runTool(async ({ account, id, is_active }) => {
      const supabase = await getSupabaseServerClient()
      const owner = await resolveOwnerAccount(supabase, account)
      const automation = await setAutomationActiveState(supabase, owner.id, id, is_active)
      return ok({ updated: true, automation })
    }),
  )

  // 8. Delete Automation
  server.registerTool(
    "delete_automation",
    {
      title: "Delete Automation",
      description: "Permanently delete an automation rule by ID.",
      inputSchema: {
        account: accountParam,
        id: z.string().uuid().describe("Automation UUID to delete"),
      },
    },
    runTool(async ({ account, id }) => {
      const supabase = await getSupabaseServerClient()
      const owner = await resolveOwnerAccount(supabase, account)
      await deleteAutomationForUser(supabase, owner.id, id)
      return ok({ deleted: true, id })
    }),
  )

  // 9. List Inbox Conversations
  server.registerTool(
    "list_inbox_conversations",
    {
      title: "List Inbox Conversations",
      description: "List recent Instagram DM conversations with recipient usernames and scoped IDs.",
      inputSchema: {
        account: accountParam,
        limit: z.number().int().min(1).max(50).default(20),
      },
    },
    runTool(async ({ account, limit }) => {
      const supabase = await getSupabaseServerClient()
      const owner = await resolveOwnerAccount(supabase, account)
      const { data, error } = await supabase
        .from("conversations")
        .select("*")
        .eq("user_id", owner.id)
        .order("last_message_at", { ascending: false })
        .limit(limit)

      if (error) throw error
      return ok({ username: owner.username, conversations: data || [] })
    }),
  )

  // 10. Get Conversation Messages
  server.registerTool(
    "get_conversation_messages",
    {
      title: "Get Conversation Messages",
      description: "Read recent DM messages inside a specific conversation ID.",
      inputSchema: {
        account: accountParam,
        conversation_id: z.string().uuid().describe("Conversation UUID from list_inbox_conversations"),
        limit: z.number().int().min(1).max(100).default(30),
      },
    },
    runTool(async ({ account, conversation_id, limit }) => {
      const supabase = await getSupabaseServerClient()
      const owner = await resolveOwnerAccount(supabase, account)
      const { data, error } = await supabase
        .from("messages")
        .select("*")
        .eq("conversation_id", conversation_id)
        .eq("user_id", owner.id)
        .order("created_at", { ascending: true })
        .limit(limit)

      if (error) throw error
      return ok({ conversation_id, messages: data || [] })
    }),
  )

  // 11. Send Instagram DM
  server.registerTool(
    "send_instagram_dm",
    {
      title: "Send Instagram DM",
      description: "Send a direct text message to a specific Instagram user (recipient_id from inbox conversations).",
      inputSchema: {
        account: accountParam,
        recipient_id: z.string().min(1).describe("Recipient Instagram-scoped ID (IGSID)"),
        message: z.string().min(1).max(1000).describe("Text message to send"),
      },
    },
    runTool(async ({ account, recipient_id, message }) => {
      const supabase = await getSupabaseServerClient()
      const owner = await resolveOwnerAccount(supabase, account)
      const result = await sendAndLogDM(supabase, owner, recipient_id.trim(), message)
      return ok({ sent: true, message_id: result.id || null })
    }),
  )

  // 12. Configure AI Assistant
  server.registerTool(
    "configure_ai_assistant",
    {
      title: "Configure AI Auto-Reply Assistant",
      description:
        "Enable or disable AI DM fallback replies and update business knowledge / AI context (e.g., new notes catalog, prices, FAQs) stored for the account.",
      inputSchema: {
        account: accountParam,
        enabled: z.boolean().optional().describe("Turn Groq AI fallback replies on or off"),
        ai_context: z.string().optional().describe("Plain-text instructions/context for the AI assistant"),
        business_knowledge: z
          .record(z.string())
          .optional()
          .describe("Structured knowledge fields (e.g. business_name, services, policies, faq)"),
        ai_model: z.string().optional().describe("Optional model override (defaults to qwen/qwen3.8-27b)"),
      },
    },
    runTool(async ({ account, enabled, ai_context, business_knowledge, ai_model }) => {
      const supabase = await getSupabaseServerClient()
      const owner = await resolveOwnerAccount(supabase, account)
      const update: Record<string, unknown> = { updated_at: new Date().toISOString() }
      if (typeof enabled === "boolean") update.groq_auto_reply_enabled = enabled
      if (ai_model !== undefined) update.ai_model = ai_model.trim() || null

      if (business_knowledge) {
        let existingObj: Record<string, string> = {}
        try {
          existingObj = owner.ai_context ? JSON.parse(owner.ai_context) : {}
        } catch {
          if (owner.ai_context) existingObj = { business_description: owner.ai_context }
        }
        update.ai_context = JSON.stringify({ ...existingObj, ...business_knowledge })
      } else if (ai_context !== undefined) {
        update.ai_context = ai_context.trim()
      }

      const { error } = await supabase.from("users").update(update).eq("id", owner.id)
      if (error) throw error
      return ok({
        updated: true,
        username: owner.username,
        enabled: typeof enabled === "boolean" ? enabled : Boolean(owner.groq_auto_reply_enabled),
        ai_model: (update.ai_model as string | null) ?? owner.ai_model ?? "qwen/qwen3.8-27b",
      })
    }),
  )

  // 13. Manage Ice Breakers
  server.registerTool(
    "manage_ice_breakers",
    {
      title: "Manage Instagram Ice Breakers",
      description: "List existing Instagram DM Ice Breakers or replace and sync up to 4 Ice Breaker questions + auto-replies.",
      inputSchema: {
        account: accountParam,
        action: z.enum(["list", "set"]).describe("'list' to inspect, 'set' to replace and sync with Instagram"),
        ice_breakers: z
          .array(
            z.object({
              question: z.string().min(1).max(80),
              response: z.string().min(1).max(1000),
            }),
          )
          .max(4)
          .optional()
          .describe("Up to 4 Ice Breaker items when action='set'"),
      },
    },
    runTool(async ({ account, action, ice_breakers }) => {
      const supabase = await getSupabaseServerClient()
      const owner = await resolveOwnerAccount(supabase, account)

      if (action === "list") {
        const { data, error } = await supabase
          .from("ice_breakers")
          .select("*")
          .eq("user_id", owner.id)
          .order("created_at", { ascending: true })
        if (error) throw error
        return ok({ username: owner.username, ice_breakers: data || [] })
      }

      const items = ice_breakers || []
      await supabase.from("ice_breakers").delete().eq("user_id", owner.id)
      const { data: inserted, error: insertErr } = items.length
        ? await supabase
            .from("ice_breakers")
            .insert(items.map((ib) => ({ user_id: owner.id, question: ib.question, response: ib.response, is_active: true })))
            .select()
        : { data: [], error: null }
      if (insertErr) throw insertErr

      const accountNode = getAccountNode(owner.access_token, owner.page_id || owner.business_account_id || owner.id)
      const igRes = await fetch(
        `${getGraphBaseUrl(owner.access_token)}/${accountNode}/messenger_profile?access_token=${encodeURIComponent(owner.access_token)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            platform: "instagram",
            ice_breakers: (inserted || []).map((ib: any) => ({
              question: ib.question,
              payload: `ICE_BREAKER_${ib.id}`,
            })),
          }),
        },
      )
      const igJson = await igRes.json().catch(() => ({}))
      return ok({
        saved: true,
        synced_to_instagram: !igJson.error,
        sync_error: igJson.error || null,
        ice_breakers: inserted || [],
      })
    }),
  )

  // 14. Recover Missed Comments
  server.registerTool(
    "recover_missed_comments",
    {
      title: "Recover Missed Post Comments",
      description:
        "Preview (send=false) or reply to (send=true) eligible missed comments from the last 7 days for an active keyword or reply-all automation on a specific post.",
      inputSchema: {
        account: accountParam,
        automation_id: z.string().uuid().describe("Active comment keyword automation UUID"),
        post_id: z.string().regex(/^\d{1,32}$/).describe("Instagram Reel/Post ID"),
        send: z.boolean().default(false).describe("false = dry-run list of pending comments; true = actually send replies"),
      },
    },
    runTool(async ({ account, automation_id, post_id, send }) => {
      const supabase = await getSupabaseServerClient()
      const owner = await resolveOwnerAccount(supabase, account)
      const rules = await getCommentAutomations(supabase, owner.id)
      const rule = rules.find((r) => r.id === automation_id)
      if (!rule) throw new Error(`Active comment automation ${automation_id} not found`)

      const candidates = (await findRecoveryComments(owner as any, rules, post_id, { historical: true }))
        .filter((c) => c.rule.id === rule.id)
      const deliveries = await getCommentDeliveries(
        supabase,
        owner.id,
        candidates.map((c) => c.comment.id),
      )
      const pending = candidates.filter((c) => !deliveries.get(c.comment.id)?.private)

      if (!send) {
        return ok({
          mode: "preview",
          pending_count: pending.length,
          comments: pending.map((c) => ({
            id: c.comment.id,
            text: c.comment.text,
            username: c.comment.username || c.comment.from?.username || null,
            timestamp: c.comment.timestamp || null,
          })),
        })
      }

      const results = []
      for (const item of pending.slice(0, 15)) {
        const delivery = await deliverCommentAutomation(supabase, owner as any, item.rule, item.comment, {
          recovering: true,
          alreadyPublic: () => alreadyRepliedPublicly(owner as any, item.comment.id),
        })
        results.push({ comment_id: item.comment.id, ...delivery })
        if (delivery.private === "rate_limited" || delivery.public === "rate_limited") break
      }
      return ok({ mode: "executed", processed: results.length, results })
    }),
  )

  // Resource 1: Account Overview
  server.registerResource(
    "account-overview",
    "instap8://account/overview",
    {
      title: "Account & Automations Overview",
      description: "Live summary of connected Instagram account, stats, and active automations",
      mimeType: "application/json",
    },
    async (uri) => {
      const supabase = await getSupabaseServerClient()
      const owner = await resolveOwnerAccount(supabase)
      const rules = await listAutomationsForUser(supabase, owner.id)
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(
              {
                username: owner.username,
                user_id: owner.id,
                ai_enabled: Boolean(owner.groq_auto_reply_enabled),
                ai_context: owner.ai_context || "",
                automations: rules,
              },
              null,
              2,
            ),
          },
        ],
      }
    },
  )

  // Resource 2: Recent Instagram Media
  server.registerResource(
    "account-media",
    "instap8://account/media",
    {
      title: "Recent Instagram Reels & Posts",
      description: "Latest 15 Reels and Posts with IDs and captions for targeting automations",
      mimeType: "application/json",
    },
    async (uri) => {
      const supabase = await getSupabaseServerClient()
      const owner = await resolveOwnerAccount(supabase)
      const media = await fetchUserMediaList(owner, 15)
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(media, null, 2),
          },
        ],
      }
    },
  )

  // Prompt: Setup Material Funnel
  server.registerPrompt(
    "setup-material-funnel",
    {
      title: "Setup Comment-to-DM Funnel for New Study Material",
      description: "Guide the agent to match a Reel and create a Comment-to-DM funnel for newly created material.",
      argsSchema: {
        material_title: z.string().describe("Name of the study material, e.g. Class 12 Maths PYQ Notes"),
        material_url: z.string().describe("Link to the material page or PDF"),
        keyword: z.string().default("NOTES").describe("Trigger keyword viewers will comment"),
      },
    },
    ({ material_title, material_url, keyword }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              `Set up an Instagram Comment-to-DM funnel for "${material_title}".`,
              `1. Call list_instagram_media to find the matching Reel ID (if already posted).`,
              `2. Call create_comment_to_dm_automation with:`,
              `   - name: "${material_title}"`,
              `   - keywords: ["${keyword}"]`,
              `   - material_url: "${material_url}"`,
              `   - button_label: "Get Notes 📚"`,
              `   - concise Hinglish/English DM text & 3 rotating public comment replies.`,
              `3. Return the created rule ID and summary.`,
            ].join("\n"),
          },
        },
      ],
    }),
  )

  return server
}
