"use client"

import { useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowRight, Eye, EyeOff, KeyRound, Lock, ShieldCheck, Terminal, Zap } from "lucide-react"
import { toast } from "sonner"

export function LandingPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [ownerEnabled, setOwnerEnabled] = useState<boolean | null>(null)
  const [ownerPin, setOwnerPin] = useState("")
  const [showPin, setShowPin] = useState(false)
  const [ownerLoading, setOwnerLoading] = useState(false)

  useEffect(() => {
    const err = searchParams.get("error")
    if (err) {
      toast.error("Authentication denied. Only the workspace owner can sign in.")
    }
    fetch("/api/instagram/owner-login")
      .then((r) => r.json())
      .then((data) => setOwnerEnabled(Boolean(data?.enabled)))
      .catch(() => setOwnerEnabled(false))
  }, [searchParams])

  const handleOwnerLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!ownerPin.trim() || ownerLoading) return
    setOwnerLoading(true)
    try {
      const response = await fetch("/api/instagram/owner-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: ownerPin.trim() }),
      })
      const data = await response.json()
      if (!response.ok || !data.success) {
        toast.error(data.error || "Invalid owner PIN")
        return
      }
      localStorage.setItem("ig_user_id", data.userId)
      localStorage.setItem("ig_username", data.username)
      if (data.profilePic) localStorage.setItem("ig_profile_pic", data.profilePic)
      router.push("/dashboard")
    } catch {
      toast.error("Could not connect to server")
    } finally {
      setOwnerLoading(false)
    }
  }

  const handleTestLogin = async () => {
    const response = await fetch("/api/instagram/test-login", { method: "POST" })
    if (!response.ok) return
    const { userId, username } = await response.json()
    localStorage.setItem("ig_user_id", userId)
    localStorage.setItem("ig_username", username)
    router.push("/dashboard")
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#09090b] px-4 py-12 text-zinc-100">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(255,255,255,0.06),transparent_60%)]"
      />

      <div className="relative w-full max-w-md rounded-2xl border border-zinc-800/90 bg-zinc-950/90 p-7 shadow-2xl backdrop-blur-xl sm:p-8">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-xl bg-zinc-100 text-zinc-950 shadow-sm">
              <Zap className="size-4 fill-current" />
            </span>
            <div>
              <p className="text-sm font-semibold tracking-tight text-zinc-50">AutoDM Studio</p>
              <p className="text-[11px] text-zinc-400">Personal Workspace</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[10px] font-medium text-emerald-300">
            <Lock className="size-3" />
            Private Lock
          </span>
        </div>

        <div className="mt-7 space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-50">
            Owner access only
          </h1>
          <p className="text-sm leading-relaxed text-zinc-400">
            Public signups and external Instagram logins are disabled. Enter your owner PIN to open your Reel workflows, inbox, and MCP automation controls.
          </p>
        </div>

        {ownerEnabled === false ? (
          <div className="mt-6 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
            Set <code className="font-mono text-amber-100">OWNER_ACCESS_PIN</code> in your environment variables to unlock owner sign-in.
          </div>
        ) : (
          <form onSubmit={handleOwnerLogin} className="mt-6 space-y-4">
            <label className="block space-y-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                <KeyRound className="size-3.5 text-zinc-400" />
                Owner PIN
              </span>
              <div className="relative">
                <input
                  type={showPin ? "text" : "password"}
                  value={ownerPin}
                  onChange={(e) => setOwnerPin(e.target.value)}
                  placeholder="Enter your private PIN"
                  autoComplete="current-password"
                  autoFocus
                  className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-900/90 pl-4 pr-11 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-500 focus:outline-none focus:ring-2 focus:ring-zinc-600/40"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((v) => !v)}
                  aria-label={showPin ? "Hide PIN" : "Show PIN"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
                >
                  {showPin ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </label>

            <button
              type="submit"
              disabled={ownerLoading || !ownerPin.trim() || ownerEnabled === null}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-zinc-100 px-4 text-sm font-semibold text-zinc-950 transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {ownerLoading ? "Verifying..." : "Unlock Studio"}
              <ArrowRight className="size-4" />
            </button>
          </form>
        )}

        <div className="mt-6 flex items-center justify-between border-t border-zinc-800/80 pt-4 text-[11px] text-zinc-500">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="size-3.5 text-zinc-400" />
            Protected by owner session &amp; OAuth allowlist
          </span>
          {process.env.NODE_ENV === "development" && (
            <button
              type="button"
              onClick={handleTestLogin}
              className="inline-flex items-center gap-1 text-zinc-400 hover:text-zinc-200"
            >
              <Terminal className="size-3" /> Dev
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
