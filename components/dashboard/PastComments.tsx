"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { AlertTriangle, CheckCircle2, MessageSquareWarning, RefreshCw, Send } from "lucide-react"
import { Button } from "@/components/ui/button"

type PendingComment = { id: string; text: string; timestamp: string; username?: string }
type FailedComment = {
  id: string
  text: string
  timestamp: string
  username?: string
  privateState?: string
  publicState?: string
  errorCode?: number
  errorSubcode?: number
  errorDetail?: string
}

function describeMetaError(code?: number, subcode?: number, detail?: string): string {
  if (subcode === 2534025) return "Reply slot already used (subcode 2534025)"
  if (code === 200 || code === 10) return "Recipient privacy / message requests restricted"
  if (code === 2) return "Meta blocked cold private-reply template (code 2)"
  if (code === 100) return detail || "Unsupported or invalid private reply parameter (code 100)"
  return detail || (code ? `Meta error code ${code}` : "Delivery unconfirmed")
}

export function PastComments({
  ruleId,
  posts,
  mediaTitles,
}: {
  ruleId: string
  posts: string[]
  mediaTitles?: Record<string, string>
}) {
  const [postId, setPostId] = useState(posts[0] || "")
  const [comments, setComments] = useState<PendingComment[]>([])
  const [failedComments, setFailedComments] = useState<FailedComment[]>([])
  const [tab, setTab] = useState<"pending" | "failed">("pending")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [sending, setSending] = useState<string | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    if (!postId && posts[0]) setPostId(posts[0])
  }, [posts, postId])

  useEffect(() => {
    if (!postId) {
      setLoading(false)
      return
    }
    const controller = new AbortController()
    setLoading(true)
    setError("")
    const params = new URLSearchParams({ ruleId, postId })
    fetch(`/api/instagram/past-comments?${params}`, { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.error)
        if (!controller.signal.aborted) {
          setComments(Array.isArray(data.comments) ? data.comments : [])
          const failed = Array.isArray(data.failedComments) ? data.failedComments : []
          setFailedComments(failed)
          if (data.comments?.length === 0 && failed.length > 0) setTab("failed")
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message || "Could not load comments.")
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [ruleId, postId, reload])

  async function send(commentId: string) {
    setSending(commentId)
    try {
      const response = await fetch("/api/instagram/past-comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ruleId, postId, commentId }),
      })
      const data = await response.json()
      if (response.ok || response.status === 409 || response.status === 404) {
        setComments((current) => current.filter((comment) => comment.id !== commentId))
      }
      if (!response.ok) throw new Error(data.error)
      toast.success("Private reply sent")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send the private reply.")
    } finally {
      setSending(null)
    }
  }

  if (!posts.length) {
    return (
      <div className="rounded-xl border border-border bg-background/70 p-3 text-xs text-muted-foreground">
        Select a Reel or inspect individual Reel cards in Reel Board to load past comments for this global rule.
      </div>
    )
  }

  return (
    <div className="space-y-3 rounded-xl border border-border bg-background/80 p-3.5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-lg border border-border bg-muted/50 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setTab("pending")}
            className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
              tab === "pending" ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Pending ({comments.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("failed")}
            className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
              tab === "failed" ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            DM Blocked / Failed ({failedComments.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          {posts.length > 1 && (
            <select
              value={postId}
              onChange={(event) => {
                setLoading(true)
                setPostId(event.target.value)
              }}
              disabled={sending !== null}
              className="max-w-52 truncate rounded-md border border-border bg-card px-2 py-1 text-xs"
            >
              {posts.map((id) => (
                <option key={id} value={id}>
                  {mediaTitles?.[id] ? `${mediaTitles[id].slice(0, 32)}…` : `Reel #${id.slice(-6)}`}
                </option>
              ))}
            </select>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setReload((c) => c + 1)}
            disabled={loading}
            className="h-7 px-2 text-xs"
          >
            <RefreshCw className={`size-3 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      {loading ? (
        <p role="status" className="py-2 text-xs text-muted-foreground">
          Checking comments &amp; delivery logs…
        </p>
      ) : error ? (
        <div className="flex flex-wrap items-center gap-2 py-1">
          <p role="alert" className="text-xs text-destructive">{error}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setReload((count) => count + 1)}>
            Retry
          </Button>
        </div>
      ) : tab === "pending" ? (
        comments.length === 0 ? (
          <p className="py-2 text-xs text-muted-foreground">No pending un-replied comments from the last 7 days.</p>
        ) : (
          <ul className="max-h-72 divide-y divide-border overflow-y-auto">
            {comments.map((comment) => (
              <li key={comment.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0 break-words">
                  <p className="text-[11px] text-muted-foreground">
                    {comment.username ? `@${comment.username}` : "Instagram commenter"} ·{" "}
                    {new Date(comment.timestamp).toLocaleString()}
                  </p>
                  <p className="mt-0.5 text-xs text-foreground">{comment.text}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={sending !== null}
                  onClick={() => void send(comment.id)}
                  className="shrink-0 gap-1.5 text-xs"
                >
                  <Send className="size-3" />
                  {sending === comment.id ? "Sending…" : "Send DM"}
                </Button>
              </li>
            ))}
          </ul>
        )
      ) : failedComments.length === 0 ? (
        <p className="py-2 text-xs text-muted-foreground">Zero DM delivery failures recorded on this reel.</p>
      ) : (
        <ul className="max-h-72 divide-y divide-border overflow-y-auto">
          {failedComments.map((comment) => (
            <li key={comment.id} className="space-y-1.5 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground">
                  {comment.username ? `@${comment.username}` : "Instagram commenter"} ·{" "}
                  {new Date(comment.timestamp).toLocaleString()}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-400">
                    <AlertTriangle className="size-2.5" />
                    DM {comment.privateState}
                  </span>
                  {comment.publicState === "sent" && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
                      <CheckCircle2 className="size-2.5" />
                      Fallback replied publicly
                    </span>
                  )}
                </div>
              </div>
              <p className="text-xs font-medium text-foreground">&ldquo;{comment.text}&rdquo;</p>
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <MessageSquareWarning className="size-3 shrink-0 text-amber-400" />
                {describeMetaError(comment.errorCode, comment.errorSubcode, comment.errorDetail)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
