"use client"

import { Suspense, useEffect } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import { LandingPage } from "@/components/layout/landing-page"
import { Loader2 } from "lucide-react"

function HomeContent() {
  const router = useRouter()
  const searchParams = useSearchParams()

  useEffect(() => {
    const code = searchParams.get("code")
    if (code) {
      router.replace("/dashboard?code=" + encodeURIComponent(code))
      return
    }

    let cancelled = false
    fetch("/api/instagram/session", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.authenticated) {
          router.replace("/dashboard")
        }
      })
      .catch(() => {})

    return () => { cancelled = true }
  }, [searchParams, router])

  return <LandingPage />
}

export default function Home() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#09090b] text-zinc-400">
          <Loader2 className="size-5 animate-spin" />
        </div>
      }
    >
      <HomeContent />
    </Suspense>
  )
}
