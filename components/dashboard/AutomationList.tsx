"use client"

import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import {
  Trash2, Globe, Instagram, Zap, ArrowRight, Lock, MessageCircle, Send,
  Pencil, Copy, Image as ImageIcon, Megaphone, EyeOff, Timer, Film,
  Search, Plus, ExternalLink, LayoutGrid, List, ShieldAlert, Infinity as InfinityIcon,
} from "lucide-react"
import type { Automation } from "@/lib/types"
import { automationPostIds } from "@/lib/automation-posts"
import { isRecoverableCommentRule, isReplyAllCommentRule, parseContent } from "@/lib/automation-matching"
import { PastComments } from "@/components/dashboard/PastComments"
import { toast } from "sonner"

interface AutomationListProps {
  automations: Automation[]
  triggerSource: "comment" | "dm" | "story"
  onDelete: (id: string) => void
  onEdit: (rule: Automation) => void
  onCreateForReel?: (reelId: string) => void
  onChanged: () => void
  userId: string
  mediaItems?: any[]
  loadingMedia?: boolean
  onRefreshMedia?: () => void
}

export function AutomationList({
  automations,
  triggerSource,
  onDelete,
  onEdit,
  onCreateForReel,
  onChanged,
  mediaItems = [],
  loadingMedia = false,
}: AutomationListProps) {
  const [viewMode, setViewMode] = useState<"reels" | "rules">(triggerSource === "comment" ? "reels" : "rules")
  const [search, setSearch] = useState("")
  const [coverageFilter, setCoverageFilter] = useState<"all" | "covered" | "uncovered">("all")
  const [inspectReelComments, setInspectReelComments] = useState<{ reelId: string; ruleId: string } | null>(null)

  const mediaMap = useMemo(() => {
    const map: Record<string, any> = {}
    for (const item of mediaItems) {
      map[item.id] = item
    }
    return map
  }, [mediaItems])

  const mediaTitles = useMemo(() => {
    const map: Record<string, string> = {}
    for (const item of mediaItems) {
      if (item.caption) map[item.id] = item.caption
    }
    return map
  }, [mediaItems])

  const recentMediaIds = useMemo(() => mediaItems.map((m) => String(m.id)).slice(0, 20), [mediaItems])
  const globalRules = useMemo(() => automations.filter((r) => !automationPostIds(r.specific_media_id).length), [automations])
  const postSpecificRules = useMemo(() => automations.filter((r) => automationPostIds(r.specific_media_id).length), [automations])

  const filteredMedia = useMemo(() => {
    const q = search.trim().toLowerCase()
    return mediaItems.filter((item) => {
      if (q && !(item.caption || "").toLowerCase().includes(q) && !String(item.id).includes(q)) return false
      const matchedSpecific = postSpecificRules.filter((r) => automationPostIds(r.specific_media_id).includes(item.id))
      if (coverageFilter === "covered") return matchedSpecific.length > 0
      if (coverageFilter === "uncovered") return matchedSpecific.length === 0
      return true
    })
  }, [mediaItems, postSpecificRules, search, coverageFilter])

  const handleToggle = async (rule: Automation, active: boolean) => {
    const res = await fetch("/api/automations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: rule.id, is_active: active }),
    })
    if (res.ok) {
      toast.success(active ? "Automation enabled" : "Automation paused")
      onChanged()
    } else {
      toast.error("Failed to update")
    }
  }

  const handleDuplicate = async (rule: Automation) => {
    const res = await fetch("/api/automations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: rule.id, action: "duplicate" }),
    })
    if (res.ok) {
      toast.success("Duplicated — copy starts paused")
      onChanged()
    } else {
      toast.error("Failed to duplicate")
    }
  }

  if (automations.length === 0 && (triggerSource !== "comment" || mediaItems.length === 0)) {
    return (
      <div className="rounded-2xl border border-border bg-card p-12 text-center">
        <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl border border-border bg-muted">
          <Zap className="size-6 text-muted-foreground" />
        </div>
        <h3 className="text-base font-semibold text-foreground">No workflows yet</h3>
        <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
          Create your first Reel Comment-to-DM or All-Comments workflow using New Rule.
        </p>
      </div>
    )
  }

  const activeGlobalRule = globalRules.find((r) => r.is_active !== false)

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
            {triggerSource === "comment" ? "Comment Studio" : "Rules"}
          </h2>
          <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-semibold text-secondary-foreground">
            {automations.length}
          </span>
        </div>

        {triggerSource === "comment" && (
          <div className="flex flex-wrap items-center gap-2">
            {viewMode === "reels" && (
              <>
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter reels..."
                    className="h-8 w-44 rounded-lg border border-border bg-card pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                  />
                </div>
                <div className="flex rounded-lg border border-border bg-muted/40 p-0.5 text-[11px]">
                  {(["all", "covered", "uncovered"] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setCoverageFilter(f)}
                      className={`rounded-md px-2 py-1 font-medium capitalize ${
                        coverageFilter === f ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground"
                      }`}
                    >
                      {f === "covered" ? "Reel Rules" : f === "uncovered" ? "No Specific Rule" : "All"}
                    </button>
                  ))}
                </div>
              </>
            )}

            <div className="flex rounded-lg border border-border bg-muted p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode("reels")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium ${
                  viewMode === "reels" ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <LayoutGrid className="size-3.5" /> Reel Board
              </button>
              <button
                type="button"
                onClick={() => setViewMode("rules")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium ${
                  viewMode === "rules" ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <List className="size-3.5" /> Rules List
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ===== REEL BOARD VIEW (Visual 9:14 Grid) ===== */}
      {triggerSource === "comment" && viewMode === "reels" ? (
        <div className="space-y-6">
          {globalRules.length > 0 && (
            <div className="space-y-2.5">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-400">
                <Globe className="size-3.5" /> Global Catch-All Workflows (Every Post &amp; Reel)
              </p>
              <div className="grid gap-3 md:grid-cols-2">
                {globalRules.map((rule, idx) => (
                  <RuleCard
                    key={rule.id}
                    rule={rule}
                    onDelete={onDelete}
                    onEdit={onEdit}
                    onToggle={handleToggle}
                    onDuplicate={handleDuplicate}
                    index={idx}
                    mediaMap={mediaMap}
                    mediaTitles={mediaTitles}
                    recentMediaIds={recentMediaIds}
                  />
                ))}
              </div>
            </div>
          )}

          {loadingMedia && mediaItems.length === 0 ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="aspect-[9/14] animate-pulse rounded-2xl border border-border bg-muted/40" />
              ))}
            </div>
          ) : filteredMedia.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center text-xs text-muted-foreground">
              No Reels or Posts match the current filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {filteredMedia.map((reel) => {
                const matchedRules = postSpecificRules.filter((r) => automationPostIds(r.specific_media_id).includes(reel.id))
                const primaryRule = matchedRules.find((r) => r.is_active !== false) || matchedRules[0] || activeGlobalRule
                const hasSpecific = matchedRules.length > 0
                const primaryContent = primaryRule ? parseContent(primaryRule.response_content) : null
                const isAllComments = primaryRule ? isReplyAllCommentRule(primaryRule) : false
                const isInspecting = inspectReelComments?.reelId === reel.id

                return (
                  <div
                    key={reel.id}
                    className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card transition-all hover:border-foreground/30"
                  >
                    {/* Portrait Poster */}
                    <div className="relative aspect-[9/11] w-full overflow-hidden bg-zinc-950">
                      {reel.image_url ? (
                        <img src={reel.image_url} alt="" loading="lazy" className="size-full object-cover" />
                      ) : (
                        <div className="flex size-full items-center justify-center text-zinc-600">
                          <Film className="size-8" />
                        </div>
                      )}
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-black/35" />

                      <div className="absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-2">
                        <span className="rounded-md bg-black/75 px-2 py-0.5 font-mono text-[10px] font-medium uppercase text-white">
                          {reel.media_type === "VIDEO" ? "Reel" : "Post"}
                        </span>
                        {reel.permalink && (
                          <a
                            href={reel.permalink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex size-7 items-center justify-center rounded-lg bg-black/70 text-white/85 hover:text-white"
                            title="View on Instagram"
                          >
                            <ExternalLink className="size-3.5" />
                          </a>
                        )}
                      </div>

                      <div className="absolute inset-x-2.5 bottom-2.5 space-y-1">
                        {primaryRule ? (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              hasSpecific
                                ? primaryRule.is_active === false
                                  ? "bg-zinc-800 text-zinc-300"
                                  : isAllComments
                                    ? "bg-emerald-500/90 text-white"
                                    : "bg-white text-zinc-950"
                                : "bg-sky-500/90 text-white"
                            }`}
                          >
                            {isAllComments && <InfinityIcon className="size-3" />}
                            {hasSpecific
                              ? primaryRule.is_active === false
                                ? "Paused Reel Rule"
                                : isAllComments
                                  ? "All Comments"
                                  : "Keywords Active"
                              : "Inherited Global"}
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full bg-zinc-900/90 px-2 py-0.5 text-[10px] font-medium text-zinc-400">
                            No workflow yet
                          </span>
                        )}
                        <p className="line-clamp-2 text-xs font-medium leading-snug text-white">
                          {reel.caption || `Instagram #${String(reel.id).slice(-6)}`}
                        </p>
                      </div>
                    </div>

                    {/* Card Details + Actions */}
                    <div className="flex flex-1 flex-col justify-between gap-3 p-3.5">
                      <div className="space-y-2">
                        {primaryRule ? (
                          <>
                            <div className="flex items-center justify-between gap-2">
                              <p className="truncate text-xs font-semibold text-foreground">{primaryRule.name}</p>
                              {hasSpecific && (
                                <Switch
                                  checked={primaryRule.is_active !== false}
                                  onCheckedChange={(v) => handleToggle(primaryRule, v)}
                                  className="scale-75"
                                />
                              )}
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {isAllComments ? (
                                <Badge variant="secondary" className="border-emerald-500/30 bg-emerald-500/10 text-[10px] text-emerald-400">
                                  All Comments
                                </Badge>
                              ) : (
                                primaryRule.trigger_value
                                  .split(",")
                                  .map((k) => k.trim())
                                  .filter(Boolean)
                                  .slice(0, 3)
                                  .map((k) => (
                                    <Badge key={k} variant="secondary" className="font-mono text-[10px]">
                                      {k}
                                    </Badge>
                                  ))
                              )}
                              {primaryContent?.check_follow && (
                                <Badge variant="secondary" className="text-[10px]">
                                  <Lock className="mr-0.5 size-2.5" /> Gate
                                </Badge>
                              )}
                              {primaryContent?.fallback_public_reply !== false && primaryContent?.reply_mode !== "public_only" && (
                                <Badge variant="secondary" className="border-amber-500/30 bg-amber-500/10 text-[10px] text-amber-400">
                                  <ShieldAlert className="mr-0.5 size-2.5" /> Fallback
                                </Badge>
                              )}
                            </div>
                          </>
                        ) : (
                          <p className="text-xs text-muted-foreground">No specific or global rule assigned to this reel.</p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-2.5">
                        {hasSpecific ? (
                          <Button type="button" size="sm" variant="outline" className="h-7 flex-1 text-xs" onClick={() => onEdit(matchedRules[0])}>
                            <Pencil className="mr-1 size-3" /> Edit
                          </Button>
                        ) : (
                          onCreateForReel && (
                            <Button type="button" size="sm" className="h-7 flex-1 text-xs" onClick={() => onCreateForReel(reel.id)}>
                              <Plus className="mr-1 size-3" /> Set Workflow
                            </Button>
                          )
                        )}
                        {primaryRule && primaryRule.is_active !== false && isRecoverableCommentRule(primaryRule) && (
                          <Button
                            type="button"
                            size="sm"
                            variant={isInspecting ? "secondary" : "ghost"}
                            className="h-7 px-2 text-xs"
                            onClick={() =>
                              setInspectReelComments(isInspecting ? null : { reelId: reel.id, ruleId: primaryRule.id })
                            }
                          >
                            Comments
                          </Button>
                        )}
                      </div>
                    </div>

                    {isInspecting && inspectReelComments && (
                      <div className="border-t border-border p-3 bg-muted/20">
                        <PastComments
                          key={`${inspectReelComments.ruleId}:${inspectReelComments.reelId}`}
                          ruleId={inspectReelComments.ruleId}
                          posts={[inspectReelComments.reelId]}
                          mediaTitles={mediaTitles}
                        />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      ) : (
        /* ===== RULES LIST VIEW ===== */
        <div className="space-y-5">
          {globalRules.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-sky-400">
                <Globe className="size-3.5" /> Global Rules
              </div>
              {globalRules.map((rule, idx) => (
                <RuleCard
                  key={rule.id}
                  rule={rule}
                  onDelete={onDelete}
                  onEdit={onEdit}
                  onToggle={handleToggle}
                  onDuplicate={handleDuplicate}
                  index={idx}
                  mediaMap={mediaMap}
                  mediaTitles={mediaTitles}
                  recentMediaIds={recentMediaIds}
                />
              ))}
            </div>
          )}

          {postSpecificRules.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-emerald-400">
                <Instagram className="size-3.5" /> Reel &amp; Post Specific
              </div>
              {postSpecificRules.map((rule, idx) => (
                <RuleCard
                  key={rule.id}
                  rule={rule}
                  onDelete={onDelete}
                  onEdit={onEdit}
                  onToggle={handleToggle}
                  onDuplicate={handleDuplicate}
                  index={idx}
                  isSpecific
                  mediaMap={mediaMap}
                  mediaTitles={mediaTitles}
                  recentMediaIds={recentMediaIds}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function RuleCard({
  rule,
  onDelete,
  onEdit,
  onToggle,
  onDuplicate,
  index,
  isSpecific,
  mediaMap,
  mediaTitles,
  recentMediaIds,
}: {
  rule: Automation
  onDelete: (id: string) => void
  onEdit: (rule: Automation) => void
  onToggle: (rule: Automation, active: boolean) => void
  onDuplicate: (rule: Automation) => void
  index: number
  isSpecific?: boolean
  mediaMap: Record<string, any>
  mediaTitles: Record<string, string>
  recentMediaIds: string[]
}) {
  const [confirming, setConfirming] = useState(false)
  const [showPastComments, setShowPastComments] = useState(false)

  const content = parseContent(rule.response_content)
  const isAllComments = rule.trigger_source === "comment" && isReplyAllCommentRule(rule)
  const keywords = isAllComments ? [] : rule.trigger_value.split(",").map((k) => k.trim()).filter(Boolean)
  const isCard = !!content.card
  const isMedia = !!content.media
  const message = content.text_buttons?.text || content.message || ""
  const responsePreview = content.card
    ? content.card.title
    : content.media
      ? `${content.media.type} attachment`
      : message.slice(0, 64) + (message.length > 64 ? "..." : "")

  const replyMode = content.reply_mode
  const isPaused = rule.is_active === false
  const posts = automationPostIds(rule.specific_media_id)
  const inspectablePosts = posts.length > 0 ? posts : recentMediaIds
  const canReviewComments = !isPaused
    && rule.trigger_source === "comment"
    && isRecoverableCommentRule(rule)
    && replyMode !== "public_only"
    && inspectablePosts.length > 0

  return (
    <div
      className={`group rounded-2xl border p-4 transition-all duration-200 ${
        isPaused
          ? "border-border bg-muted/60 opacity-75"
          : "border-border bg-card hover:border-foreground/25"
      }`}
      style={{ animationDelay: `${index * 40}ms` }}
    >
      <div className="flex items-start gap-3.5">
        {isSpecific ? (
          <div className="size-12 shrink-0 overflow-hidden rounded-xl border border-border bg-muted">
            {posts.map((id) => mediaMap[id]?.image_url).find(Boolean) ? (
              <img src={posts.map((id) => mediaMap[id]?.image_url).find(Boolean)} alt="" className="size-full object-cover" />
            ) : (
              <div className="flex size-full items-center justify-center">
                <Film className="size-4 text-muted-foreground" />
              </div>
            )}
          </div>
        ) : (
          <div className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-sky-500/30 bg-sky-500/10">
            <Globe className="size-5 text-sky-400" />
          </div>
        )}

        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="truncate text-sm font-semibold text-foreground">{rule.name}</h4>
            <div className="flex shrink-0 items-center gap-1">
              {confirming ? (
                <div className="flex items-center gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setConfirming(false)} className="h-7 text-xs">
                    Cancel
                  </Button>
                  <Button size="sm" onClick={() => onDelete(rule.id)} className="h-7 bg-destructive text-xs text-destructive-foreground">
                    Delete
                  </Button>
                </div>
              ) : (
                <>
                  <Button variant="ghost" size="icon" onClick={() => onEdit(rule)} title="Edit" className="size-7 text-muted-foreground hover:text-foreground">
                    <Pencil className="size-3.5" />
                  </Button>
                  <Button variant="ghost" size="icon" onClick={() => onDuplicate(rule)} title="Duplicate" className="size-7 text-muted-foreground hover:text-foreground">
                    <Copy className="size-3.5" />
                  </Button>
                  <Button variant="ghost" size="icon" onClick={() => setConfirming(true)} title="Delete" className="size-7 text-muted-foreground hover:text-destructive">
                    <Trash2 className="size-3.5" />
                  </Button>
                  <Switch
                    checked={!isPaused}
                    onCheckedChange={(v) => onToggle(rule, v)}
                    aria-label={isPaused ? "Resume automation" : "Pause automation"}
                    className="ml-1 scale-90"
                  />
                </>
              )}
            </div>
          </div>

          {/* Visual strip of attached Reels with thumbnails & captions */}
          {posts.length > 0 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {posts.map((postId) => {
                const media = mediaMap[postId]
                return (
                  <a
                    key={postId}
                    href={media?.permalink || "#"}
                    target={media?.permalink ? "_blank" : undefined}
                    rel="noopener noreferrer"
                    onClick={(e) => { if (!media?.permalink) e.preventDefault() }}
                    className="inline-flex max-w-52 shrink-0 items-center gap-2 rounded-lg border border-border bg-muted/40 p-1.5 text-[11px] hover:border-foreground/30"
                  >
                    {media?.image_url ? (
                      <img src={media.image_url} alt="" className="size-6 shrink-0 rounded object-cover" />
                    ) : (
                      <Film className="size-4 shrink-0 text-muted-foreground" />
                    )}
                    <span className="truncate text-foreground">{media?.caption || `Reel #${postId.slice(-6)}`}</span>
                  </a>
                )
              })}
            </div>
          )}

          {/* Trigger + Delivery Badges */}
          <div className="flex flex-wrap items-center gap-1.5">
            {isAllComments ? (
              <Badge variant="secondary" className="border-emerald-500/30 bg-emerald-500/10 text-[10px] font-semibold text-emerald-400">
                <InfinityIcon className="mr-1 size-3" /> All Comments (Any word / emoji)
              </Badge>
            ) : (
              <>
                {keywords.slice(0, 4).map((kw, i) => (
                  <Badge key={i} variant="secondary" className="font-mono text-[10px]">
                    {kw}
                  </Badge>
                ))}
                {keywords.length > 4 && (
                  <span className="text-[10px] text-muted-foreground">+{keywords.length - 4}</span>
                )}
              </>
            )}

            <ArrowRight className="size-3 shrink-0 text-muted-foreground" />

            <div className="flex items-center gap-1.5">
              {isCard ? <Send className="size-3 text-sky-400" /> : isMedia ? <ImageIcon className="size-3 text-pink-400" /> : <MessageCircle className="size-3 text-emerald-400" />}
              <span className="max-w-56 truncate text-[11px] text-muted-foreground">{responsePreview || "Configured reply"}</span>
            </div>

            {replyMode === "dm_only" && (
              <Badge variant="secondary" className="text-[10px]"><EyeOff className="mr-1 size-2.5" /> DM only</Badge>
            )}
            {replyMode === "public_only" && (
              <Badge variant="secondary" className="text-[10px]"><Megaphone className="mr-1 size-2.5" /> Public only</Badge>
            )}
            {content.check_follow && (
              <Badge variant="secondary" className="text-[10px]"><Lock className="mr-1 size-2.5" /> Follow Gate</Badge>
            )}
            {rule.trigger_source === "comment" && replyMode !== "public_only" && content.fallback_public_reply !== false && (
              <Badge variant="secondary" className="border-amber-500/30 bg-amber-500/10 text-[10px] text-amber-400">
                <ShieldAlert className="mr-1 size-2.5" /> DM Fallback ON
              </Badge>
            )}
            {!!content.delay_seconds && content.delay_seconds > 0 && (
              <Badge variant="secondary" className="text-[10px]"><Timer className="mr-1 size-2.5" /> {content.delay_seconds}s</Badge>
            )}
            {isPaused && (
              <Badge variant="secondary" className="text-[10px]">Paused</Badge>
            )}
          </div>

          {canReviewComments && (
            <div className="space-y-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-expanded={showPastComments}
                onClick={() => setShowPastComments((show) => !show)}
                className="h-7 text-xs"
              >
                {showPastComments ? "Hide Comments & Logs" : "Review Comments & Failed DMs"}
              </Button>
              {showPastComments && (
                <PastComments
                  key={`${rule.id}:${inspectablePosts.join(",")}`}
                  ruleId={rule.id}
                  posts={inspectablePosts}
                  mediaTitles={mediaTitles}
                />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
