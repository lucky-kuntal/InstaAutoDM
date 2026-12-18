"use client"

import { useCallback, useEffect, useState } from "react"
import {
  Activity, AlertTriangle, CheckCircle2, ExternalLink, RefreshCw, ShieldAlert, ShieldCheck, Webhook,
} from "lucide-react"
import { toast } from "sonner"

interface HealthResponse {
  status: "ok" | "meta_checkpoint_blocked" | "token_expired" | "webhook_unsubscribed" | "error"
  headline: string
  detail: string
  code?: number
  subcode?: number
  reconnectUrl?: string | null
  account: { id: string; username: string; followers_count?: number; media_count?: number }
  webhooks: { subscribed: boolean; fields: string[] }
  recentDeliveries: {
    privateSent: number
    privateRejected: number
    publicSent: number
    fallbackSent: number
    lastEventAt: string | null
    recentErrors: Array<{ commentId: string; code?: number; subcode?: number; detail?: string; at?: string }>
  }
}

export function SystemHealthBanner({ compact = false }: { compact?: boolean }) {
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [acting, setActing] = useState(false)

  const loadHealth = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/instagram/health", { cache: "no-store" })
      if (!res.ok) return
      const data = await res.json()
      setHealth(data)
    } catch {
      // ignore transient client fetch error
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadHealth()
  }, [loadHealth])

  const handleResubscribe = async () => {
    if (acting) return
    setActing(true)
    try {
      const res = await fetch("/api/instagram/health", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resubscribe" }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Failed to subscribe webhooks")
      setHealth(data)
      toast.success("Meta webhooks re-subscribed")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not subscribe webhooks")
    } finally {
      setActing(false)
    }
  }

  if (loading && !health) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
        <Activity className="size-3.5 animate-pulse" />
        Checking live Meta API &amp; webhook connection...
      </div>
    )
  }

  if (!health) return null

  const isHealthy = health.status === "ok"
  const isCritical = health.status === "meta_checkpoint_blocked" || health.status === "token_expired"
  const borderClass = isHealthy
    ? "border-emerald-500/25 bg-emerald-500/[0.04]"
    : isCritical
      ? "border-destructive/40 bg-destructive/[0.07]"
      : "border-amber-500/35 bg-amber-500/[0.06]"

  return (
    <div className={`rounded-2xl border p-4 transition-colors ${borderClass}`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 shrink-0">
            {isHealthy ? (
              <CheckCircle2 className="size-5 text-emerald-500" />
            ) : isCritical ? (
              <ShieldAlert className="size-5 text-destructive" />
            ) : (
              <AlertTriangle className="size-5 text-amber-500" />
            )}
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-foreground">{health.headline}</p>
              <span className="rounded-full border border-border bg-background/80 px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                @{health.account.username}
              </span>
              {health.webhooks.subscribed && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-500">
                  <Webhook className="size-2.5" /> Webhooks Active
                </span>
              )}
              {health.code !== undefined && (
                <span className="rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5 font-mono text-[10px] text-destructive">
                  code {health.code}{health.subcode ? ` / ${health.subcode}` : ""}
                </span>
              )}
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">{health.detail}</p>
            {!compact && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[11px] text-muted-foreground">
                <span>DMs Sent: <strong className="text-foreground">{health.recentDeliveries.privateSent}</strong></span>
                <span>DM Blocked: <strong className="text-foreground">{health.recentDeliveries.privateRejected}</strong></span>
                <span>Public Fallbacks: <strong className="text-foreground">{health.recentDeliveries.fallbackSent}</strong></span>
                {health.recentDeliveries.lastEventAt && (
                  <span>
                    Last event: <strong className="text-foreground">{new Date(health.recentDeliveries.lastEventAt).toLocaleString()}</strong>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {health.status === "webhook_unsubscribed" && (
            <button
              type="button"
              onClick={handleResubscribe}
              disabled={acting}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-foreground px-3 text-xs font-semibold text-background hover:opacity-90 disabled:opacity-50"
            >
              <ShieldCheck className="size-3.5" />
              {acting ? "Subscribing..." : "Re-subscribe Webhooks"}
            </button>
          )}
          {!isHealthy && health.reconnectUrl && (
            <a
              href={health.reconnectUrl}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-accent"
            >
              Reconnect Meta
              <ExternalLink className="size-3" />
            </a>
          )}
          <button
            type="button"
            onClick={loadHealth}
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-accent disabled:opacity-50"
          >
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
            Check
          </button>
        </div>
      </div>
    </div>
  )
}
