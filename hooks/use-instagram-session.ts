"use client"

import { useState, useEffect } from "react"
import { useSearchParams, useRouter, usePathname } from "next/navigation"
import { toast } from "sonner"

export function useInstagramSession() {
    const [username, setUsername] = useState<string | null>(null)
    const [userId, setUserId] = useState<string | null>(null)
    const [profilePic, setProfilePic] = useState<string | null>(null)
    const [isLoading, setIsLoading] = useState(true)

    const searchParams = useSearchParams()
    const router = useRouter()
    const pathname = usePathname()

    useEffect(() => {
        const code = searchParams.get("code")
        let cancelled = false

        const clearLocal = () => {
            localStorage.removeItem("ig_user_id")
            localStorage.removeItem("ig_username")
            localStorage.removeItem("ig_profile_pic")
            if (!cancelled) {
                setUserId(null)
                setUsername(null)
                setProfilePic(null)
            }
        }

        const handleSession = async () => {
            // CASE A: Owner OAuth reconnect callback
            if (code) {
                try {
                    const res = await fetch("/api/instagram/callback", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ code }),
                    })
                    const data = await res.json().catch(() => ({}))

                    if (res.ok && data.success) {
                        localStorage.setItem("ig_user_id", data.userId)
                        localStorage.setItem("ig_username", data.username)
                        if (data.profilePic) localStorage.setItem("ig_profile_pic", data.profilePic)

                        if (!cancelled) {
                            setUserId(data.userId)
                            setUsername(data.username)
                            setProfilePic(data.profilePic || null)
                            toast.success("Meta account reconnected")
                            router.replace("/dashboard")
                        }
                    } else {
                        clearLocal()
                        toast.error(data.error || "Authorization denied")
                        router.replace("/")
                    }
                } catch (err) {
                    console.error("Login failed:", err)
                    clearLocal()
                    router.replace("/")
                } finally {
                    if (!cancelled) setIsLoading(false)
                }
                return
            }

            // CASE B: Verify HttpOnly owner session with server
            try {
                const res = await fetch("/api/instagram/session", { cache: "no-store" })
                const data = await res.json().catch(() => ({}))
                if (res.ok && data.authenticated && data.userId) {
                    localStorage.setItem("ig_user_id", data.userId)
                    localStorage.setItem("ig_username", data.username)
                    if (!cancelled) {
                        setUserId(data.userId)
                        setUsername(data.username)
                        setProfilePic(localStorage.getItem("ig_profile_pic"))
                    }
                } else {
                    clearLocal()
                    if (!cancelled && pathname?.startsWith("/dashboard")) {
                        router.replace("/")
                    }
                }
            } catch {
                clearLocal()
                if (!cancelled && pathname?.startsWith("/dashboard")) {
                    router.replace("/")
                }
            } finally {
                if (!cancelled) setIsLoading(false)
            }
        }

        void handleSession()
        return () => { cancelled = true }
    }, [searchParams, router, pathname])

    const logout = async () => {
        try {
            const response = await fetch("/api/instagram/logout", { method: "POST" })
            if (!response.ok) throw new Error("Logout failed")
        } catch {
            toast.error("Could not sign out. Try again.")
            return
        }
        localStorage.removeItem("ig_user_id")
        localStorage.removeItem("ig_username")
        localStorage.removeItem("ig_profile_pic")
        setUsername(null)
        setUserId(null)
        setProfilePic(null)
        router.push("/")
    }

    return { userId, username, profilePic, isLoading, logout }
}
