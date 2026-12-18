"use client"

import { useState, useEffect, useMemo } from "react"
import {
  Plus, Trash2, Film, Check, MessageCircle, Send, AtSign, Heart,
  MessageSquare, Image as ImageIcon, Timer, Eye, Lock, Link2, Zap,
  ChevronRight, ChevronLeft, Loader2, ArrowLeft, Phone, Video, Info,
  Sparkles, Smile, Camera, Mic, Image as PicIcon, Globe, Search,
  RefreshCw, ExternalLink, ShieldAlert, X, Infinity as InfinityIcon,
} from "lucide-react"
import { TagInput } from "@/components/ui/tag-input"
import { DEFAULT_FAILED_DM_PUBLIC_REPLY, isReplyAllCommentRule, resolveFailedDmReply } from "@/lib/automation-matching"
import { automationPostIds, MAX_AUTOMATION_POSTS } from "@/lib/automation-posts"
import type { ProButton, QuickReplyOption, Automation, ResponseContent } from "@/lib/types"
import { toast } from "sonner"

interface CreateRuleFormProps {
  userId: string
  username?: string | null
  profilePic?: string | null
  triggerSource: "comment" | "dm" | "story"
  onSuccess: () => void
  onCancel?: () => void
  editRule?: Automation | null
  preselectedPostIds?: string[] | null
  initialReels?: any[]
}

const STEPS = [
  { key: "trigger", label: "Trigger & Reels", sub: "Select reels and comments" },
  { key: "response", label: "Replies & Fallback", sub: "DM content & blocked fallback" },
  { key: "settings", label: "Gate & Publish", sub: "Follow check, timing & review" },
] as const

const KEYWORD_PRESETS = [
  { label: "Notes", words: ["notes", "note"] },
  { label: "PDF / Free", words: ["pdf", "free"] },
  { label: "Subjects", words: ["maths", "science", "chemistry", "physics", "sst", "hindi"] },
]

const DM_COPY_PRESETS = [
  {
    label: "Notes + PDF Funnel",
    text: "Namaste! 🙏 Tumhari FREE Important Topics PDF + handwritten notes dono ready hain 📚\nNeeche button dabao 👇",
  },
  {
    label: "FREE PDF Link",
    text: "Namaste! 🙏 Tumhari FREE Important Topics PDF ready hai 📚\nNeeche button se download karo — Class 10 & 12 chapter-wise priority topics ✅",
  },
]

const FALLBACK_PRESETS = [
  {
    label: "Hinglish (Default)",
    text: DEFAULT_FAILED_DM_PUBLIC_REPLY,
  },
  {
    label: "Short Hindi",
    text: "DM nahi ja paaya 🔒 Pehle @{username} ko follow karke Message Requests ON karein, phir dobara comment karein 👇",
  },
  {
    label: "English Clear",
    text: "Could not send DM because message requests are restricted 🔒 Follow @{username} and enable message requests, then comment again 👇",
  },
]

export function CreateRuleForm({
  userId,
  username,
  profilePic,
  triggerSource,
  onSuccess,
  onCancel,
  editRule,
  preselectedPostIds,
  initialReels,
}: CreateRuleFormProps) {
  const isEditing = !!editRule
  const ownerHandle = username?.replace(/^@/, "") || "studyy.wallah"
  const [step, setStep] = useState(0)
  const [previewMode, setPreviewMode] = useState<"normal" | "fallback">("normal")

  /* ---------- WHEN ---------- */
  const [commentMatchMode, setCommentMatchMode] = useState<"all" | "keywords">("keywords")
  const [triggers, setTriggers] = useState<string[]>([])
  const [storyTriggerType, setStoryTriggerType] = useState<"mention" | "reaction" | "reply">("mention")
  const [selectedPostIds, setSelectedPostIds] = useState<string[] | null>(() => {
    if (editRule) return automationPostIds(editRule.specific_media_id)
    if (preselectedPostIds?.length) return preselectedPostIds
    return triggerSource === "comment" ? null : []
  })
  const [reelSearch, setReelSearch] = useState("")
  const [reelFilter, setReelFilter] = useState<"ALL" | "VIDEO" | "POST">("ALL")
  const hasSelectedReelOption = selectedPostIds !== null

  /* ---------- THEN ---------- */
  const [type, setType] = useState<"text" | "buttons" | "card" | "media">("buttons")
  const [messageText, setMessageText] = useState("")
  const [cardTitle, setCardTitle] = useState("")
  const [cardSubtitle, setCardSubtitle] = useState("")
  const [cardImage, setCardImage] = useState("")
  const [buttons, setButtons] = useState<ProButton[]>([])
  const [mediaUrl, setMediaUrl] = useState("")
  const [mediaType, setMediaType] = useState<"image" | "video" | "audio">("image")
  const [quickReplies, setQuickReplies] = useState<QuickReplyOption[]>([])

  /* ---------- PUBLIC COMMENT & FALLBACK ---------- */
  const [replyMode, setReplyMode] = useState<"both" | "dm_only" | "public_only">("both")
  const [publicReplies, setPublicReplies] = useState<string[]>([])
  const [includeReplies, setIncludeReplies] = useState(false)
  const [fallbackPublicReply, setFallbackPublicReply] = useState(true)
  const [dmFailedReply, setDmFailedReply] = useState("")

  /* ---------- GATE & TIMING ---------- */
  const [name, setName] = useState("")
  const [nameEdited, setNameEdited] = useState(false)
  const [checkFollow, setCheckFollow] = useState(false)
  const [gateText, setGateText] = useState("")
  const [notFollowText, setNotFollowText] = useState("")
  const [gateButtonLabel, setGateButtonLabel] = useState("")
  const [gateLinkLabel, setGateLinkLabel] = useState("")
  const [gateShowLink, setGateShowLink] = useState(true)
  const [delaySeconds, setDelaySeconds] = useState(0)
  const [typingIndicator, setTypingIndicator] = useState(false)

  const [saving, setSaving] = useState(false)
  const [reels, setReels] = useState<any[]>(initialReels || [])
  const [loadingReels, setLoadingReels] = useState(false)

  const loadReels = async () => {
    if (!userId) return
    setLoadingReels(true)
    try {
      const r = await fetch(`/api/instagram/media?userId=${userId}&limit=50`)
      const j = await r.json()
      const list = j.data && Array.isArray(j.data) ? j.data : Array.isArray(j) ? j : []
      setReels(list)
    } catch {
      toast.error("Could not refresh Instagram reels")
    } finally {
      setLoadingReels(false)
    }
  }

  useEffect(() => {
    if (initialReels?.length) {
      setReels(initialReels)
      return
    }
    if (!userId) return
    let cancelled = false
    setLoadingReels(true)
    fetch(`/api/instagram/media?userId=${userId}&limit=50`)
      .then((r) => r.json())
      .then((j) => {
        if (cancelled) return
        const list = j.data && Array.isArray(j.data) ? j.data : Array.isArray(j) ? j : []
        setReels(list)
      })
      .catch(() => {})
      .finally(() => !cancelled && setLoadingReels(false))
    return () => { cancelled = true }
  }, [userId, initialReels])

  /* Prefill on edit */
  useEffect(() => {
    if (!editRule) return
    const content: ResponseContent =
      typeof editRule.response_content === "string"
        ? JSON.parse(editRule.response_content as any)
        : editRule.response_content || {}

    setName(editRule.name)
    setNameEdited(true)
    if (["mention", "reaction", "reply"].includes(editRule.trigger_type)) {
      setStoryTriggerType(editRule.trigger_type as any)
    }

    const isAllRule = editRule.trigger_source === "comment" && isReplyAllCommentRule(editRule)
    setCommentMatchMode(isAllRule ? "all" : "keywords")

    const rawTriggers = (editRule.trigger_value || "")
      .split(",").map((t) => t.trim())
      .filter((t) => t && !["ALL", "ALL_COMMENTS", "ALL_MENTIONS", "ALL_REACTIONS"].includes(t.toUpperCase()))
    setTriggers(rawTriggers)

    if (content.media?.url) {
      setType("media"); setMediaUrl(content.media.url); setMediaType(content.media.type || "image"); setMessageText(content.message || "")
    } else if (content.text_buttons) {
      setType("buttons")
      setMessageText(content.text_buttons.text || "")
      setButtons((content.text_buttons.buttons || []).map((button: Omit<ProButton, "id">, i: number) => ({ ...button, id: `button-${i}` })))
    } else if (content.card) {
      setType("card"); setCardTitle(content.card.title || ""); setCardSubtitle(content.card.subtitle || ""); setCardImage(content.card.image_url || "")
      setButtons((content.card.buttons || []).map((b: any, i: number) => ({ id: `${Date.now()}_${i}`, ...b })))
    } else {
      setType("text"); setMessageText(content.message || "")
    }
    setQuickReplies((content.quick_replies || []).map((q: any, i: number) => ({ id: `${Date.now()}_qr${i}`, title: q.title, payload: q.payload })))
    setReplyMode(content.reply_mode || "both")
    setPublicReplies(content.public_replies || [])
    setIncludeReplies(content.include_replies === true)
    setFallbackPublicReply(content.fallback_public_reply !== false)
    setDmFailedReply(content.dm_failed_reply || "")
    setCheckFollow(content.check_follow === true)
    setGateText(content.gate_text || "")
    setNotFollowText(content.not_follow_text || "")
    setGateButtonLabel(content.gate_button_label || "")
    setGateLinkLabel(content.gate_link_label || "")
    setGateShowLink(content.gate_show_follow_link !== false)
    setDelaySeconds(Number(content.delay_seconds) || 0)
    setTypingIndicator(content.typing_indicator === true)

    setSelectedPostIds(automationPostIds(editRule.specific_media_id))
  }, [editRule])

  /* Smart auto-naming */
  useEffect(() => {
    if (nameEdited || isEditing) return
    const selectedLabel = selectedPostIds?.length === 1
      ? reels.find((r) => r.id === selectedPostIds[0])?.caption?.slice(0, 26)?.trim()
      : null
    if (triggerSource === "comment" && commentMatchMode === "all") {
      setName(selectedLabel ? `All comments • ${selectedLabel}` : "All comments on selected reels")
    } else if (triggers[0] === "*") {
      setName(`Every ${triggerSource === "dm" ? "DM" : triggerSource === "comment" ? "comment" : "story"}`)
    } else if (triggers.length > 0) {
      setName(selectedLabel ? `${triggers[0]} • ${selectedLabel}` : `Reply to "${triggers[0]}"`)
    } else if (selectedLabel) {
      setName(`Reel: ${selectedLabel}`)
    }
  }, [triggers, nameEdited, isEditing, triggerSource, commentMatchMode, selectedPostIds, reels])

  /* Filtered reels */
  const filteredReels = useMemo(() => {
    const q = reelSearch.trim().toLowerCase()
    return reels.filter((reel) => {
      if (q && !(reel.caption || "").toLowerCase().includes(q) && !String(reel.id).includes(q)) return false
      if (reelFilter === "VIDEO") return reel.media_type === "VIDEO"
      if (reelFilter === "POST") return reel.media_type !== "VIDEO"
      return true
    })
  }, [reels, reelSearch, reelFilter])

  const isGlobalScope = selectedPostIds !== null && selectedPostIds.length === 0

  /* ---------- helpers ---------- */
  const togglePost = (id: string) => {
    const ids = selectedPostIds || []
    if (ids.includes(id)) {
      const remaining = ids.filter((selectedId) => selectedId !== id)
      setSelectedPostIds(remaining.length ? remaining : null)
    } else if (ids.length < MAX_AUTOMATION_POSTS) {
      setSelectedPostIds([...ids, id])
    }
  }

  const addButton = () => {
    if (buttons.length >= 3) return
    setButtons([...buttons, { id: Date.now().toString(), type: "web_url", title: "", url: "", payload: "" }])
  }
  const updateButton = (id: string, field: keyof ProButton, value: string) =>
    setButtons(buttons.map((b) => (b.id === id ? { ...b, [field]: value } : b)))
  const removeButton = (id: string) => setButtons(buttons.filter((b) => b.id !== id))

  const addQuickReply = () => {
    if (quickReplies.length >= 4) return
    setQuickReplies([...quickReplies, { id: Date.now().toString(), title: "" }])
  }
  const updateQuickReply = (id: string, title: string) =>
    setQuickReplies(quickReplies.map((q) => (q.id === id ? { ...q, title } : q)))
  const removeQuickReply = (id: string) => setQuickReplies(quickReplies.filter((q) => q.id !== id))

  const addKeywordsBatch = (words: string[]) => {
    const merged = Array.from(new Set([...triggers, ...words]))
    setTriggers(merged)
  }

  const needsKeywords = triggerSource === "dm"
    || (triggerSource === "story" && storyTriggerType !== "mention")
    || (triggerSource === "comment" && commentMatchMode === "keywords")

  const whenValid = triggerSource === "comment"
    ? hasSelectedReelOption && (commentMatchMode === "all" || triggers.length > 0)
    : !needsKeywords || triggers.length > 0

  const buttonMessageTooLong = type === "buttons" && messageText.length > 640
  const validTextButtons = buttons.length > 0 && buttons.every((button) =>
    button.title.trim() && (button.type === "web_url" ? getButtonLink(button.url) : button.payload?.trim()),
  )
  const thenValid =
    replyMode === "public_only" ||
    (type === "buttons"
      ? messageText.trim().length > 0 && !buttonMessageTooLong && validTextButtons
      : hasDMContent(type, messageText, cardTitle, mediaUrl))
  const canSave = whenValid && thenValid && name.trim().length > 0

  const stepValid = [whenValid, thenValid, name.trim().length > 0]
  const sourceLabel = triggerSource === "comment" ? "comment" : triggerSource === "dm" ? "direct message" : "story"

  const validationHint = step === 0
    ? triggerSource === "comment" && !hasSelectedReelOption
      ? "Select specific reels/posts OR choose All Posts & Reels (Global)."
      : needsKeywords && triggers.length === 0
        ? "Add at least one keyword, or switch to All Comments mode."
        : ""
    : step === 1 && !thenValid
      ? buttonMessageTooLong
        ? "Keep your button message within 640 characters."
        : type === "buttons" && !validTextButtons
          ? "Add at least 1 button and fill in each label and link/payload."
          : "Add the DM reply content."
      : step === 2 && !name.trim()
        ? "Give this workflow a name before publishing."
        : ""

  const summary = useMemo(() => {
    const matchesAny = triggers.includes("*")
    const isReplyAll = triggerSource === "comment" && commentMatchMode === "all"
    const who =
      triggerSource === "comment"
        ? isReplyAll
          ? `anyone leaves ANY comment (word, Hinglish, or emoji) on ${isGlobalScope ? "any reel/post" : `${selectedPostIds?.length || 1} selected reel(s)`}`
          : `someone comments "${triggers.join(", ")}" on ${isGlobalScope ? "any reel/post" : `${selectedPostIds?.length || 1} selected reel(s)`}`
        : triggerSource === "dm"
          ? matchesAny ? "someone DMs you" : `someone DMs "${triggers.join(", ")}"`
          : storyTriggerType === "mention" ? "someone mentions you in a story"
            : storyTriggerType === "reaction" ? "someone reacts to your story"
              : "someone replies to your story"
    const what =
      replyMode === "public_only"
        ? "post a rotating public comment reply"
        : type === "buttons"
          ? "send a DM with interactive buttons"
          : type === "card"
            ? "send a rich card with CTA buttons"
            : type === "media"
              ? `send ${mediaType} attachment`
              : "send a text DM"
    return { who, what }
  }, [triggerSource, commentMatchMode, triggers, isGlobalScope, selectedPostIds, storyTriggerType, replyMode, type, mediaType])

  /* ---------- save ---------- */
  const handleSubmit = async () => {
    if (!canSave || saving) return
    setSaving(true)

    const isReplyAll = triggerSource === "comment" && commentMatchMode === "all"

    const content: ResponseContent = { check_follow: checkFollow }
    if (checkFollow) {
      if (gateText.trim()) content.gate_text = gateText.trim()
      if (notFollowText.trim()) content.not_follow_text = notFollowText.trim()
      if (gateButtonLabel.trim()) content.gate_button_label = gateButtonLabel.trim().slice(0, 20)
      if (gateLinkLabel.trim()) content.gate_link_label = gateLinkLabel.trim().slice(0, 20)
      if (!gateShowLink) content.gate_show_follow_link = false
    }
    if (delaySeconds > 0) content.delay_seconds = delaySeconds
    if (typingIndicator) content.typing_indicator = true
    if (triggerSource === "comment") {
      content.reply_mode = replyMode
      if (publicReplies.length > 0) content.public_replies = publicReplies
      if (includeReplies) content.include_replies = true
      if (replyMode !== "public_only") {
        content.fallback_public_reply = fallbackPublicReply
        if (fallbackPublicReply && dmFailedReply.trim()) {
          content.dm_failed_reply = dmFailedReply.trim().slice(0, 640)
        }
      }
    }
    if (type !== "buttons" && quickReplies.filter((q) => q.title.trim()).length > 0) {
      content.quick_replies = quickReplies.filter((q) => q.title.trim()).map((q) => ({ title: q.title.trim(), payload: q.payload }))
    }

    if (type === "text") {
      content.message = messageText
    } else if (type === "buttons") {
      content.text_buttons = {
        text: messageText.trim(),
        buttons: buttons.map((button) => ({
          type: button.type,
          title: button.title.trim().slice(0, 20),
          ...(button.type === "web_url" ? { url: getButtonLink(button.url) } : { payload: button.payload?.trim() }),
        })),
      }
    } else if (type === "media") {
      content.media = { type: mediaType, url: mediaUrl.trim() }
      if (messageText.trim()) content.message = messageText
    } else {
      const cleanButtons = buttons
        .map((b) => {
          if (b.type === "web_url") {
            let cleanUrl = b.url?.trim() || ""
            if (cleanUrl.startsWith("https://https://")) cleanUrl = cleanUrl.replace("https://https://", "https://")
            return { type: "web_url" as const, title: b.title, url: cleanUrl }
          }
          return { type: "postback" as const, title: b.title, payload: b.payload }
        })
        .filter((b) => b.title)
      content.card = { title: cardTitle, subtitle: cardSubtitle || undefined, image_url: cardImage || undefined, buttons: cleanButtons }
    }

    const payload = {
      userId,
      name: name.trim(),
      trigger_source: triggerSource,
      trigger_type: isReplyAll ? "reply_all" : triggerSource === "story" ? storyTriggerType : "keyword",
      trigger_value: isReplyAll
        ? "ALL_COMMENTS"
        : triggerSource === "story" && storyTriggerType === "mention"
          ? "ALL_MENTIONS"
          : triggerSource === "story" && storyTriggerType === "reaction" && triggers.length === 0
            ? "ALL_REACTIONS"
            : triggers.length > 0
              ? triggers.join(", ")
              : "ALL",
      content,
      specific_media_id: selectedPostIds?.join(",") || null,
    }

    try {
      const res = await fetch("/api/automations", {
        method: isEditing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isEditing ? { ...payload, id: editRule!.id } : payload),
      })
      if (res.ok) {
        toast.success(isEditing ? "Workflow updated" : "Workflow published live")
        onSuccess()
      } else {
        toast.error((await res.json()).error || "Could not save. Try again.")
      }
    } catch {
      toast.error("Network error")
    } finally {
      setSaving(false)
    }
  }

  const resolvedPreviewFallback = resolveFailedDmReply(dmFailedReply, ownerHandle)

  return (
    <div className="workflow-builder space-y-5">
      {/* Studio Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            {isEditing ? "Editing workflow" : "New automation workflow"}
          </p>
          <h2 className="mt-0.5 text-lg font-semibold tracking-tight capitalize text-foreground">
            Instagram {sourceLabel} studio
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-border bg-secondary px-3 py-1 text-xs font-medium text-secondary-foreground">
            Step {step + 1} / {STEPS.length}
          </span>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="size-3.5" /> Close
            </button>
          )}
        </div>
      </div>

      {/* Stepper */}
      <div className="grid grid-cols-3 gap-2">
        {STEPS.map((s, i) => {
          const isActive = i === step
          const isCompleted = i < step
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => { if (i < step || stepValid[step]) setStep(i) }}
              className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-all ${
                isActive
                  ? "border-foreground bg-accent/60"
                  : isCompleted
                    ? "border-emerald-500/30 bg-emerald-500/[0.04]"
                    : "border-border bg-card/50 opacity-75"
              }`}
            >
              <div
                className={`flex size-7 shrink-0 items-center justify-center rounded-lg text-xs font-semibold ${
                  isCompleted
                    ? "bg-emerald-500 text-white"
                    : isActive
                      ? "bg-foreground text-background"
                      : "bg-muted text-muted-foreground"
                }`}
              >
                {isCompleted ? <Check className="size-3.5 stroke-[3]" /> : i + 1}
              </div>
              <div className="min-w-0 hidden sm:block">
                <p className="truncate text-xs font-semibold text-foreground">{s.label}</p>
                <p className="truncate text-[10px] text-muted-foreground">{s.sub}</p>
              </div>
            </button>
          )
        })}
      </div>

      {/* Persistent 2-Column Studio Workspace */}
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_320px] xl:gap-8">
        {/* LEFT CONFIG PANEL */}
        <div className="min-w-0 space-y-6 rounded-2xl border border-border bg-card p-5 sm:p-6">
          {/* ===== STEP 1 ===== */}
          {step === 0 && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <StepHeader
                number={1}
                title={triggerSource === "comment" ? "Choose target Reels & comment rule" : triggerSource === "dm" ? "Choose incoming DM keywords" : "Choose story trigger"}
                description={triggerSource === "comment" ? "Pick specific Reels/Posts (portrait view) or run globally, then choose All Comments or specific keywords." : "Define what starts this workflow."}
              />

              {triggerSource === "story" && (
                <div className="grid grid-cols-3 gap-3">
                  {([
                    { key: "mention" as const, icon: <AtSign className="size-4" />, label: "Mentions me", desc: "Tagged in story" },
                    { key: "reaction" as const, icon: <Heart className="size-4" />, label: "Reacts", desc: "Emoji reaction" },
                    { key: "reply" as const, icon: <MessageSquare className="size-4" />, label: "Replies", desc: "Text reply" },
                  ]).map(({ key, icon, label, desc }) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setStoryTriggerType(key)}
                      className={`flex flex-col gap-1.5 rounded-xl border p-3.5 text-left transition-all ${
                        storyTriggerType === key
                          ? "border-foreground bg-accent"
                          : "border-border bg-muted/20 hover:border-foreground/40"
                      }`}
                    >
                      {icon}
                      <p className="text-xs font-semibold">{label}</p>
                      <p className="text-[10px] text-muted-foreground">{desc}</p>
                    </button>
                  ))}
                </div>
              )}

              {triggerSource === "comment" && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <FieldLabel>1. Target Reels or Posts</FieldLabel>
                    <button
                      type="button"
                      onClick={loadReels}
                      disabled={loadingReels}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
                    >
                      <RefreshCw className={`size-3 ${loadingReels ? "animate-spin" : ""}`} />
                      Refresh Reels
                    </button>
                  </div>

                  {/* Scope Mode Switcher */}
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => { if (isGlobalScope || selectedPostIds === null) setSelectedPostIds(preselectedPostIds?.length ? preselectedPostIds : []) }}
                      className={`hidden`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedPostIds === null || selectedPostIds.length === 0) {
                          if (reels[0]?.id) setSelectedPostIds([reels[0].id])
                          else setSelectedPostIds([])
                        }
                      }}
                      className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all ${
                        selectedPostIds && selectedPostIds.length > 0
                          ? "border-foreground bg-accent/60 ring-1 ring-foreground/20"
                          : "border-border bg-muted/20 hover:border-foreground/40"
                      }`}
                    >
                      <Film className="mt-0.5 size-4 shrink-0 text-foreground" />
                      <div>
                        <p className="text-xs font-semibold text-foreground">Specific Reels / Posts</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">Pick 1 to {MAX_AUTOMATION_POSTS} reels with dedicated triggers.</p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedPostIds([])}
                      className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all ${
                        isGlobalScope
                          ? "border-sky-500/60 bg-sky-500/10 ring-1 ring-sky-500/30"
                          : "border-border bg-muted/20 hover:border-foreground/40"
                      }`}
                    >
                      <Globe className="mt-0.5 size-4 shrink-0 text-sky-400" />
                      <div>
                        <p className="text-xs font-semibold text-foreground">All Posts &amp; Reels (Global)</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">Fallback rule covering every current &amp; future reel.</p>
                      </div>
                    </button>
                  </div>

                  {/* Selected Reel Pill Bar */}
                  {!!selectedPostIds?.length && (
                    <div className="rounded-xl border border-border bg-muted/30 p-3 space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-foreground">
                          {selectedPostIds.length} / {MAX_AUTOMATION_POSTS} selected
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedPostIds(null)}
                          className="text-muted-foreground hover:text-destructive underline"
                        >
                          Clear selection
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedPostIds.map((id) => {
                          const item = reels.find((r) => r.id === id)
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => togglePost(id)}
                              className="inline-flex max-w-60 items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] text-foreground hover:border-destructive/50"
                            >
                              {item?.image_url && (
                                <img src={item.image_url} alt="" className="size-4 rounded-full object-cover" />
                              )}
                              <span className="truncate">{item?.caption || `Reel #${id.slice(-6)}`}</span>
                              <X className="size-3 shrink-0 text-muted-foreground" />
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {/* Search + Filter + Portrait 9:14 Reel Grid */}
                  {!isGlobalScope && (
                    <div className="space-y-3 rounded-xl border border-border bg-muted/15 p-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative min-w-44 flex-1">
                          <Search className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                          <input
                            value={reelSearch}
                            onChange={(e) => setReelSearch(e.target.value)}
                            placeholder="Search reels by caption or ID..."
                            className="h-9 w-full rounded-lg border border-border bg-card pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                          />
                        </div>
                        <div className="flex items-center rounded-lg border border-border bg-card p-0.5 text-[11px]">
                          {(["ALL", "VIDEO", "POST"] as const).map((f) => (
                            <button
                              key={f}
                              type="button"
                              onClick={() => setReelFilter(f)}
                              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                                reelFilter === f ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              {f === "ALL" ? "All" : f === "VIDEO" ? "Reels" : "Posts"}
                            </button>
                          ))}
                        </div>
                      </div>

                      {loadingReels && reels.length === 0 ? (
                        <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
                          <Loader2 className="size-5 animate-spin" />
                          Loading your Instagram Reels...
                        </div>
                      ) : filteredReels.length === 0 ? (
                        <div className="py-10 text-center text-xs text-muted-foreground">
                          No matching Reels or Posts found.
                        </div>
                      ) : (
                        <div className="grid max-h-[380px] grid-cols-2 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-3 xl:grid-cols-4">
                          {filteredReels.map((reel) => {
                            const isSelected = selectedPostIds?.includes(reel.id) ?? false
                            return (
                              <div
                                key={reel.id}
                                onClick={() => {
                                  if (!isSelected && selectedPostIds?.length === MAX_AUTOMATION_POSTS) return
                                  togglePost(reel.id)
                                }}
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); togglePost(reel.id) } }}
                                className={`group relative aspect-[9/14] cursor-pointer overflow-hidden rounded-xl border bg-zinc-950 text-left transition-all ${
                                  isSelected
                                    ? "border-emerald-400 ring-2 ring-emerald-400/40"
                                    : "border-border hover:border-foreground/50"
                                }`}
                              >
                                {reel.image_url ? (
                                  <img
                                    src={reel.image_url}
                                    alt=""
                                    loading="lazy"
                                    className="size-full object-cover transition-transform duration-300 group-hover:scale-105"
                                  />
                                ) : (
                                  <div className="flex size-full items-center justify-center bg-zinc-900 text-zinc-500">
                                    <Film className="size-6" />
                                  </div>
                                )}
                                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-black/20" />
                                <div className="absolute left-2 right-2 top-2 flex items-center justify-between gap-1">
                                  <span className="rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase text-white">
                                    {reel.media_type === "VIDEO" ? "Reel" : "Post"}
                                  </span>
                                  {reel.permalink && (
                                    <a
                                      href={reel.permalink}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      title="Open on Instagram"
                                      className="rounded-md bg-black/65 p-1 text-white/80 hover:text-white"
                                    >
                                      <ExternalLink className="size-3" />
                                    </a>
                                  )}
                                </div>

                                {isSelected && (
                                  <div className="absolute inset-0 flex items-center justify-center bg-emerald-500/20 backdrop-blur-[1px]">
                                    <div className="flex size-8 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg">
                                      <Check className="size-4 stroke-[3]" />
                                    </div>
                                  </div>
                                )}

                                <div className="pointer-events-none absolute inset-x-0 bottom-0 p-2">
                                  <p className="line-clamp-2 text-[10px] leading-snug text-white">
                                    {reel.caption || `Media #${String(reel.id).slice(-6)}`}
                                  </p>
                                  {reel.timestamp && (
                                    <p className="mt-0.5 font-mono text-[9px] text-zinc-300/80">
                                      {new Date(reel.timestamp).toLocaleDateString()}
                                    </p>
                                  )}
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Keyword vs All Comments Mode */}
              {(triggerSource !== "comment" || hasSelectedReelOption) && (
                <div className="space-y-4 border-t border-border pt-5">
                  {triggerSource === "comment" ? (
                    <div className="space-y-3">
                      <FieldLabel>2. Which comments should trigger the DM?</FieldLabel>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={() => setCommentMatchMode("all")}
                          className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all ${
                            commentMatchMode === "all"
                              ? "border-emerald-500/70 bg-emerald-500/10 ring-1 ring-emerald-500/30"
                              : "border-border bg-muted/20 hover:border-foreground/40"
                          }`}
                        >
                          <InfinityIcon className={`mt-0.5 size-4 shrink-0 ${commentMatchMode === "all" ? "text-emerald-400" : "text-muted-foreground"}`} />
                          <div>
                            <p className="text-xs font-semibold text-foreground">All Comments (Any Word / Emoji)</p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              Kuch bhi comment kare — text, Hindi, typo ya 🔥 — selected reels par har comment pe DM jayega.
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setCommentMatchMode("keywords")}
                          className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all ${
                            commentMatchMode === "keywords"
                              ? "border-foreground bg-accent/60 ring-1 ring-foreground/20"
                              : "border-border bg-muted/20 hover:border-foreground/40"
                          }`}
                        >
                          <Sparkles className="mt-0.5 size-4 shrink-0 text-amber-400" />
                          <div>
                            <p className="text-xs font-semibold text-foreground">Specific Keywords</p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              Only trigger when the comment contains exact words (e.g. NOTES, PDF, MATHS).
                            </p>
                          </div>
                        </button>
                      </div>

                      {commentMatchMode === "keywords" && (
                        <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-medium text-foreground">Trigger keywords</span>
                            <div className="flex flex-wrap gap-1.5">
                              {KEYWORD_PRESETS.map((preset) => (
                                <button
                                  key={preset.label}
                                  type="button"
                                  onClick={() => addKeywordsBatch(preset.words)}
                                  className="rounded-full border border-border bg-card px-2.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:border-foreground hover:text-foreground"
                                >
                                  + {preset.label}
                                </button>
                              ))}
                            </div>
                          </div>
                          <TagInput
                            value={triggers}
                            onChange={setTriggers}
                            placeholder="Type keyword and press Enter (e.g. notes, pdf, hindi)"
                          />
                        </div>
                      )}

                      <ToggleRow
                        icon={<MessageSquare className="size-4" />}
                        title="Also trigger on replies to comments"
                        sub="Replies to an existing comment under the reel will also trigger this DM"
                        on={includeReplies}
                        onToggle={() => setIncludeReplies(!includeReplies)}
                      />
                    </div>
                  ) : needsKeywords ? (
                    <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-4">
                      <FieldLabel>
                        {triggerSource === "story" && storyTriggerType === "reaction"
                          ? "Only trigger on these emojis"
                          : "Trigger keywords"}
                      </FieldLabel>
                      <p className="text-[11px] text-muted-foreground">
                        {triggerSource === "story" && storyTriggerType === "reaction"
                          ? "Leave empty to match any story reaction."
                          : "Enter * to match every DM, or list specific keywords."}
                      </p>
                      <TagInput
                        value={triggers}
                        onChange={setTriggers}
                        placeholder={triggerSource === "story" && storyTriggerType === "reaction" ? "e.g. ❤️, 🔥" : "e.g. price, notes, *"}
                      />
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          )}

          {/* ===== STEP 2 ===== */}
          {step === 1 && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <StepHeader
                number={2}
                title="Configure DM & comment replies"
                description="Write the DM reply and enable public warning fallback when a user's DM requests are blocked."
              />

              {triggerSource === "comment" && (
                <div className="space-y-2">
                  <FieldLabel>Flow direction</FieldLabel>
                  <div className="grid grid-cols-3 gap-2">
                    {([
                      { key: "both" as const, label: "Public Reply + DM" },
                      { key: "dm_only" as const, label: "DM Only" },
                      { key: "public_only" as const, label: "Public Only" },
                    ]).map(({ key, label }) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setReplyMode(key)}
                        className={`h-10 rounded-xl border text-xs font-semibold transition-all ${
                          replyMode === key ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {triggerSource === "comment" && replyMode !== "dm_only" && (
                <div className="space-y-2.5 rounded-xl border border-border bg-muted/20 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <FieldLabel>Public comment replies (rotated on success)</FieldLabel>
                    <button
                      type="button"
                      onClick={() => setPublicReplies(Array.from(new Set([...publicReplies, "check your dm! FREE PDF bhej di hai 📩✨", "sent! apna dm check karo 📚🔥"])))}
                      className="rounded-full border border-border bg-card px-2.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground"
                    >
                      + Hinglish presets
                    </button>
                  </div>
                  <TagInput value={publicReplies} onChange={setPublicReplies} placeholder='Type reply & press Enter (e.g. "Sent! Check your DM 📩")' />
                </div>
              )}

              {replyMode !== "public_only" && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <FieldLabel>Direct Message Format</FieldLabel>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {([
                        { key: "buttons" as const, icon: <Link2 className="size-4" />, label: "Text + Buttons" },
                        { key: "text" as const, icon: <MessageCircle className="size-4" />, label: "Text Only" },
                        { key: "card" as const, icon: <Sparkles className="size-4" />, label: "Card / Link" },
                        { key: "media" as const, icon: <ImageIcon className="size-4" />, label: "Rich Media" },
                      ]).map(({ key, icon, label }) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setType(key)}
                          className={`flex items-center justify-center gap-2 rounded-xl border p-2.5 text-xs font-semibold transition-all ${
                            type === key ? "border-foreground bg-accent" : "border-border text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {icon}
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {(type === "text" || type === "buttons") && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <FieldLabel>DM Message Text</FieldLabel>
                        <div className="flex flex-wrap gap-1.5">
                          {DM_COPY_PRESETS.map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => setMessageText(preset.text)}
                              className="rounded-full border border-border bg-muted/40 px-2.5 py-0.5 text-[10px] text-muted-foreground hover:text-foreground"
                            >
                              Use {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <textarea
                        value={messageText}
                        onChange={(e) => setMessageText(e.target.value)}
                        rows={4}
                        maxLength={type === "buttons" ? 640 : 1000}
                        className="w-full resize-y rounded-xl border border-border bg-background px-3.5 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                        placeholder="Write the DM text sent to the commenter..."
                      />
                      <p className={`text-right font-mono text-[10px] ${buttonMessageTooLong ? "text-destructive" : "text-muted-foreground"}`}>
                        {messageText.length}/{type === "buttons" ? 640 : 1000}
                      </p>
                    </div>
                  )}

                  {(type === "card" || type === "buttons") && (
                    <div className="space-y-3 rounded-xl border border-border bg-muted/15 p-4">
                      {type === "card" && (
                        <div className="space-y-2.5">
                          <FieldLabel>Card details</FieldLabel>
                          <TextField value={cardTitle} onChange={setCardTitle} placeholder="Card main title" />
                          <TextField value={cardSubtitle} onChange={setCardSubtitle} placeholder="Subtitle (optional)" />
                          <TextField value={cardImage} onChange={setCardImage} placeholder="Cover image URL (optional)" />
                        </div>
                      )}
                      <div className="flex items-center justify-between border-b border-border pb-2">
                        <span className="text-xs font-medium text-foreground">Action buttons ({buttons.length}/3)</span>
                        <button
                          type="button"
                          onClick={addButton}
                          disabled={buttons.length >= 3}
                          className="inline-flex items-center gap-1 text-xs font-medium text-foreground hover:underline disabled:opacity-40"
                        >
                          <Plus className="size-3.5" /> Add button
                        </button>
                      </div>
                      {buttons.map((btn) => (
                        <div key={btn.id} className="grid gap-2 rounded-xl border border-border bg-card p-2.5 sm:grid-cols-[1fr_115px_1.3fr_auto] sm:items-center">
                          <input
                            value={btn.title}
                            onChange={(e) => updateButton(btn.id, "title", e.target.value)}
                            maxLength={20}
                            className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground"
                            placeholder="Label (e.g. FREE PDF 📚)"
                          />
                          <select
                            value={btn.type}
                            onChange={(e) => updateButton(btn.id, "type", e.target.value)}
                            className="h-9 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
                          >
                            <option value="web_url">Open URL</option>
                            <option value="postback">Postback</option>
                          </select>
                          <input
                            value={btn.type === "web_url" ? btn.url : btn.payload}
                            onChange={(e) => updateButton(btn.id, btn.type === "web_url" ? "url" : "payload", e.target.value)}
                            className="h-9 rounded-lg border border-border bg-background px-2.5 font-mono text-xs text-foreground placeholder:text-muted-foreground"
                            placeholder={btn.type === "web_url" ? "https://drive.google.com/..." : "UNLOCK_PAYLOAD"}
                          />
                          <button type="button" aria-label="Remove button" onClick={() => removeButton(btn.id)} className="p-1.5 text-muted-foreground hover:text-destructive">
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {type === "media" && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-3 gap-2">
                        {(["image", "video", "audio"] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setMediaType(m)}
                            className={`h-9 rounded-xl border text-xs font-semibold uppercase ${
                              mediaType === m ? "border-foreground bg-accent" : "border-border text-muted-foreground"
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                      <TextField value={mediaUrl} onChange={setMediaUrl} placeholder="Public media URL (mp4, jpg, mp3)" />
                      <TextField value={messageText} onChange={setMessageText} placeholder="Optional follow-up caption" />
                    </div>
                  )}

                  {(type === "text" || type === "media") && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-foreground">Quick Reply chips ({quickReplies.length}/4)</span>
                        <button type="button" onClick={addQuickReply} disabled={quickReplies.length >= 4} className="inline-flex items-center gap-1 text-xs font-medium hover:underline disabled:opacity-40">
                          <Plus className="size-3" /> Add chip
                        </button>
                      </div>
                      {quickReplies.map((q) => (
                        <div key={q.id} className="flex items-center gap-2">
                          <input
                            value={q.title}
                            onChange={(e) => updateQuickReply(q.id, e.target.value)}
                            maxLength={20}
                            className="h-9 flex-1 rounded-lg border border-border bg-background px-3 text-xs"
                            placeholder='e.g. "Send Details!"'
                          />
                          <button type="button" onClick={() => removeQuickReply(q.id)} className="p-1.5 text-muted-foreground hover:text-destructive">
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Failed-DM / Restricted Privacy Fallback Card */}
                  {triggerSource === "comment" && (
                    <div className="space-y-3 rounded-2xl border border-amber-500/30 bg-amber-500/[0.04] p-4">
                      <ToggleRow
                        icon={<ShieldAlert className="size-4 text-amber-400" />}
                        title="Public warning reply if DM is blocked"
                        sub="Agar kisi ka account private hai ya DM requests band hain, to uske comment ke niche public reply me follow + allow requests notice post karein."
                        on={fallbackPublicReply}
                        onToggle={() => setFallbackPublicReply(!fallbackPublicReply)}
                      />
                      {fallbackPublicReply && (
                        <div className="space-y-2 pt-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-medium text-foreground">Fallback comment text (uses {"{username}"})</span>
                            <div className="flex flex-wrap gap-1">
                              {FALLBACK_PRESETS.map((p) => (
                                <button
                                  key={p.label}
                                  type="button"
                                  onClick={() => setDmFailedReply(p.text)}
                                  className="rounded-full border border-border bg-card px-2 py-0.5 text-[10px] text-muted-foreground hover:text-foreground"
                                >
                                  {p.label}
                                </button>
                              ))}
                            </div>
                          </div>
                          <textarea
                            value={dmFailedReply}
                            onChange={(e) => setDmFailedReply(e.target.value)}
                            rows={2}
                            maxLength={640}
                            placeholder={DEFAULT_FAILED_DM_PUBLIC_REPLY}
                            className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ===== STEP 3 ===== */}
          {step === 2 && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <StepHeader
                number={3}
                title="Follow gate, timing & publish"
                description="Review your workflow name, optional Follow Gate check, and natural delivery delay."
              />

              <div className="space-y-2">
                <FieldLabel>Workflow name</FieldLabel>
                <TextField
                  value={name}
                  onChange={(val) => {
                    setNameEdited(true)
                    setName(val)
                  }}
                  placeholder='e.g. "All comments • Physics Notes Reel"'
                />
              </div>

              <div className="space-y-3">
                <ToggleRow
                  icon={<Lock className="size-4" />}
                  title="Require Follow before unlocking content"
                  sub="Sends an interactive Follow + I Followed card first, and unlocks your material buttons once verified."
                  on={checkFollow}
                  onToggle={() => setCheckFollow(!checkFollow)}
                />
                {checkFollow && replyMode !== "public_only" && (
                  <div className="space-y-3 rounded-2xl border border-border bg-muted/15 p-4">
                    <label className="block space-y-1.5 text-xs font-medium">
                      <span>First follow prompt</span>
                      <textarea
                        value={gateText}
                        onChange={(e) => setGateText(e.target.value)}
                        rows={2}
                        maxLength={640}
                        placeholder="FREE PDF unlock karne ke liye pehle @studyy.wallah ko follow karein, phir niche button dabaein 👇📚"
                        className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs"
                      />
                    </label>
                    <label className="block space-y-1.5 text-xs font-medium">
                      <span>Retry prompt if user still hasn&apos;t followed</span>
                      <textarea
                        value={notFollowText}
                        onChange={(e) => setNotFollowText(e.target.value)}
                        rows={2}
                        maxLength={640}
                        placeholder="Abhi follow show nahi hua — please @{username} ko follow karke dobara button dabaein!"
                        className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs"
                      />
                    </label>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="space-y-1 text-xs font-medium">
                        <span>Quick reply label</span>
                        <TextField value={gateButtonLabel} onChange={setGateButtonLabel} placeholder="I Followed! ✅" maxLength={20} />
                      </label>
                      {gateShowLink && (
                        <label className="space-y-1 text-xs font-medium">
                          <span>Profile link label (for DM flow)</span>
                          <TextField value={gateLinkLabel} onChange={setGateLinkLabel} placeholder="Follow" maxLength={20} />
                        </label>
                      )}
                    </div>
                  </div>
                )}

                <ToggleRow
                  icon={<Eye className="size-4" />}
                  title="Show active typing status"
                  sub="Displays typing indicator before replying inside active DM chats."
                  on={typingIndicator}
                  onToggle={() => setTypingIndicator(!typingIndicator)}
                />

                <div className="flex items-center justify-between rounded-xl border border-border bg-card p-4">
                  <div className="flex items-center gap-3">
                    <Timer className="size-4 text-muted-foreground" />
                    <div>
                      <p className="text-sm font-semibold">Delivery delay</p>
                      <p className="text-xs text-muted-foreground">Optional delay before sending DM.</p>
                    </div>
                  </div>
                  <select
                    value={delaySeconds}
                    onChange={(e) => setDelaySeconds(Number(e.target.value))}
                    className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground"
                  >
                    <option value={0}>Instant</option>
                    <option value={3}>3s delay</option>
                    <option value={5}>5s delay</option>
                    <option value={8}>8s delay</option>
                  </select>
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-muted/25 p-4 space-y-1.5">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <Sparkles className="size-3.5 text-amber-400" />
                  Workflow Summary
                </p>
                <p className="text-xs leading-relaxed text-foreground">
                  When <span className="font-semibold underline decoration-emerald-500/50">{summary.who}</span>, this workflow will <span className="font-semibold">{summary.what}</span>
                  {checkFollow && replyMode !== "public_only" ? " after verifying follow" : ""}
                  {triggerSource === "comment" && replyMode !== "public_only" && fallbackPublicReply ? ", and post a public fallback warning if the user's DM is blocked" : ""}.
                </p>
              </div>
            </div>
          )}

          {/* Footer Navigation */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
            {step > 0 ? (
              <button
                type="button"
                onClick={() => setStep(step - 1)}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-background px-4 text-xs font-medium text-foreground hover:bg-accent"
              >
                <ChevronLeft className="size-4" />
                Back
              </button>
            ) : <div />}

            {validationHint && (
              <p className="order-last w-full text-xs text-amber-400 sm:order-none sm:w-auto">{validationHint}</p>
            )}

            {step < 2 ? (
              <button
                type="button"
                onClick={() => { if (stepValid[step]) setStep(step + 1) }}
                disabled={!stepValid[step]}
                className="ml-auto inline-flex h-10 items-center gap-2 rounded-xl bg-foreground px-5 text-xs font-semibold text-background hover:opacity-90 disabled:opacity-40"
              >
                Continue
                <ChevronRight className="size-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!canSave || saving}
                className="ml-auto inline-flex h-10 items-center gap-2 rounded-xl bg-foreground px-5 text-sm font-semibold text-background hover:opacity-90 disabled:opacity-40"
              >
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Zap className="size-4 fill-current" />}
                {saving ? "Saving..." : isEditing ? "Save changes" : "Publish workflow"}
              </button>
            )}
          </div>
        </div>

        {/* RIGHT STICKY LIVE PREVIEW PANEL (visible across all steps) */}
        <div className="hidden lg:block sticky top-6">
          <div className="mb-3 flex items-center justify-between gap-2 px-1">
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
              Live Preview
            </span>
            {triggerSource === "comment" && replyMode !== "public_only" && (
              <div className="flex rounded-lg border border-border bg-muted p-0.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => setPreviewMode("normal")}
                  className={`rounded-md px-2 py-0.5 font-medium ${previewMode === "normal" ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground"}`}
                >
                  DM Flow
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode("fallback")}
                  className={`rounded-md px-2 py-0.5 font-medium ${previewMode === "fallback" ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground"}`}
                >
                  DM Blocked
                </button>
              </div>
            )}
          </div>

          <div className="dark mx-auto flex h-[540px] w-[290px] flex-col overflow-hidden rounded-[2.6rem] border-[7px] border-[#1f1f1e] bg-black shadow-2xl ring-1 ring-white/10">
            <div className="flex h-8 items-end justify-between bg-neutral-950 px-6 pb-1 font-mono text-[9px] text-neutral-300">
              <span>9:41</span>
              <span className="rounded-full bg-black px-3 py-0.5 text-[8px] text-neutral-500">Dynamic</span>
              <span>5G</span>
            </div>

            {previewMode === "fallback" && triggerSource === "comment" ? (
              /* Fallback Comment Thread Preview */
              <div className="flex flex-1 flex-col justify-between bg-black p-4 text-xs text-white">
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-white/10 pb-2">
                    <span className="font-semibold">Reel Comments</span>
                    <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[9px] text-amber-300">DM Blocked Demo</span>
                  </div>
                  <div className="space-y-2.5 pt-1">
                    <div className="flex gap-2">
                      <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-[10px]">R</div>
                      <div>
                        <p className="text-[11px] font-semibold text-zinc-200">private_student</p>
                        <p className="mt-0.5 text-xs text-zinc-100">
                          {commentMatchMode === "all" ? "🔥" : triggers[0] || "notes"}
                        </p>
                      </div>
                    </div>

                    <div className="ml-7 rounded-xl border border-white/10 bg-zinc-900/90 p-2.5">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-semibold text-white">@{ownerHandle}</span>
                        <span className="rounded bg-zinc-800 px-1 text-[8px] text-zinc-400">Author</span>
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-zinc-200">
                        {fallbackPublicReply ? resolvedPreviewFallback : "(Public fallback disabled for this rule)"}
                      </p>
                    </div>
                  </div>
                </div>
                <p className="text-center text-[10px] text-zinc-500">
                  Shown when recipient disables Message Requests or private DM triggers Meta rejection.
                </p>
              </div>
            ) : (
              /* DM Inbox Flow Preview */
              <>
                <div className="flex items-center justify-between border-b border-white/10 bg-neutral-950/90 px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <ArrowLeft className="size-4 text-white" />
                    <div className="size-8 overflow-hidden rounded-full bg-gradient-to-tr from-[#8a3ab9] via-[#e95950] to-[#fccc63] p-[1.5px]">
                      {profilePic ? (
                        <img src={profilePic} alt={ownerHandle} className="size-full rounded-full object-cover" />
                      ) : (
                        <div className="flex size-full items-center justify-center rounded-full bg-black text-[10px] font-bold text-white">
                          {ownerHandle.charAt(0).toUpperCase()}
                        </div>
                      )}
                    </div>
                    <div className="leading-tight">
                      <p className="max-w-[115px] truncate text-[11px] font-semibold text-white">@{ownerHandle}</p>
                      <p className="text-[8px] text-emerald-400">Active now</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-white/80">
                    <Phone className="size-3.5" />
                    <Video className="size-3.5" />
                    <Info className="size-3.5" />
                  </div>
                </div>

                <div className="flex flex-1 flex-col justify-end space-y-3 overflow-y-auto bg-black px-3 py-3 text-white">
                  <div className="flex items-end gap-1.5">
                    <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-[9px]">U</div>
                    <div className="max-w-[78%] rounded-2xl rounded-bl-sm bg-[#1f1f1e] px-3 py-2 text-[11px] text-zinc-100">
                      {incomingMsg(triggerSource, commentMatchMode, triggers)}
                    </div>
                  </div>

                  {checkFollow && replyMode !== "public_only" && (
                    <div className="flex justify-end">
                      <div className="w-56 overflow-hidden rounded-2xl border border-white/15 bg-zinc-900">
                        <div className="whitespace-pre-wrap break-words px-3 py-2 text-[10px] text-zinc-200">
                          {(gateText || `Follow @${ownerHandle} to unlock!`).replaceAll("{username}", ownerHandle)}
                        </div>
                        {gateShowLink && (
                          <div className="border-t border-white/10 py-1.5 text-center text-[10px] font-semibold text-[#3797f0]">
                            {gateLinkLabel || "Follow"}
                          </div>
                        )}
                        <div className="border-t border-white/10 py-1.5 text-center text-[10px] font-semibold text-[#3797f0]">
                          {gateButtonLabel || "I Followed! ✅"}
                        </div>
                      </div>
                    </div>
                  )}

                  {replyMode !== "public_only" && hasDMContent(type, messageText, cardTitle, mediaUrl) ? (
                    <div className="flex flex-col items-end space-y-1.5">
                      {type === "text" && (
                        <div className="max-w-[82%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-[#3797f0] px-3.5 py-2 text-[11px] leading-relaxed text-white">
                          {messageText}
                        </div>
                      )}
                      {type === "buttons" && (
                        <div className="w-56 overflow-hidden rounded-2xl border border-white/15 bg-zinc-900">
                          <div className="whitespace-pre-wrap break-words px-3 py-2.5 text-[11px] text-zinc-100">{messageText}</div>
                          {buttons.filter((b) => b.title.trim()).map((b) => (
                            <div key={b.id} className="border-t border-white/10 py-2 text-center text-[10px] font-semibold text-[#3797f0]">
                              {b.title}
                            </div>
                          ))}
                        </div>
                      )}
                      {type === "card" && (
                        <div className="w-48 overflow-hidden rounded-2xl border border-white/15 bg-zinc-900">
                          {cardImage?.startsWith("http") && <img src={cardImage} alt="" className="h-20 w-full object-cover" />}
                          <div className="p-2.5">
                            <p className="text-[11px] font-bold text-white">{cardTitle}</p>
                            {cardSubtitle && <p className="mt-0.5 text-[10px] text-zinc-400">{cardSubtitle}</p>}
                          </div>
                          {buttons.filter((b) => b.title.trim()).map((b) => (
                            <div key={b.id} className="border-t border-white/10 py-1.5 text-center text-[10px] font-semibold text-[#3797f0]">
                              {b.title}
                            </div>
                          ))}
                        </div>
                      )}
                      {type === "media" && (
                        <div className="flex h-28 w-36 items-center justify-center rounded-2xl border border-white/15 bg-zinc-900 text-zinc-400">
                          <ImageIcon className="size-6" />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-white/15 p-3 text-center font-mono text-[10px] text-zinc-500">
                      {replyMode === "public_only" ? "Public reply only mode" : "Configure DM reply in Step 2"}
                    </div>
                  )}
                </div>

                <div className="flex h-11 items-center justify-between border-t border-white/10 bg-neutral-950 px-4 text-zinc-400">
                  <Camera className="size-3.5" />
                  <div className="flex h-6 w-36 items-center justify-between rounded-full border border-white/15 bg-zinc-900 px-3 text-[9px]">
                    <span>Message...</span>
                    <Smile className="size-3" />
                  </div>
                  <Mic className="size-3.5" />
                  <PicIcon className="size-3.5" />
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function incomingMsg(triggerSource: string, commentMatchMode: "all" | "keywords", triggers: string[]): string {
  const primaryKw = triggers.length > 0 ? triggers[0] : null
  if (triggerSource === "comment") {
    if (commentMatchMode === "all") return 'Commented "🔥 Nice"'
    return primaryKw ? `Commented "${primaryKw}"` : 'Commented "notes"'
  }
  if (triggerSource === "story") return "Interacted with your Story"
  return primaryKw ? `DMed "${primaryKw}"` : "Sent you a message"
}

function getButtonLink(value?: string): string | undefined {
  const input = value?.trim()
  if (!input) return undefined
  const url = /^[a-z][a-z\d+.-]*:/i.test(input) ? input : `https://${input}`
  try {
    const parsed = new URL(url)
    if (parsed.protocol === "https:" || parsed.protocol === "http:") return parsed.href
  } catch {
    return undefined
  }
}

function hasDMContent(type: string, messageText: string, cardTitle: string, mediaUrl: string): boolean {
  if ((type === "text" || type === "buttons") && messageText.trim().length > 0) return true
  if (type === "card" && cardTitle.trim().length > 0) return true
  if (type === "media" && mediaUrl.trim().length > 0) return true
  return false
}

function StepHeader({ number, title, description }: { number: number; title: string; description: string }) {
  return (
    <div className="border-b border-border pb-4">
      <span className="rounded-md bg-secondary px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
        Step {number}
      </span>
      <h3 className="mt-2 text-lg font-semibold tracking-tight text-foreground">{title}</h3>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{description}</p>
    </div>
  )
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-semibold text-foreground">{children}</p>
}

function TextField({ value, onChange, placeholder, maxLength }: { value: string; onChange: (v: string) => void; placeholder?: string; maxLength?: number }) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      maxLength={maxLength}
      className="h-10 w-full rounded-xl border border-border bg-background px-3.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
    />
  )
}

function ToggleRow({
  icon, title, sub, on, onToggle,
}: {
  icon: React.ReactNode
  title: string
  sub: string
  on: boolean
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`flex w-full items-center gap-3.5 rounded-xl border p-3.5 text-left transition-colors ${
        on ? "border-foreground/60 bg-accent/60" : "border-border bg-card hover:border-foreground/30"
      }`}
    >
      <span className="shrink-0 text-foreground">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold text-foreground">{title}</span>
        <span className="mt-0.5 block text-[11px] leading-relaxed text-muted-foreground">{sub}</span>
      </span>
      <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? "bg-emerald-500" : "bg-muted"}`}>
        <span className={`absolute top-0.5 size-4 rounded-full bg-white transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
      </span>
    </button>
  )
}
