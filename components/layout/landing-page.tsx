"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import Image from "next/image"
import { ArrowUpRight, AtSign, Check, ChevronRight, Github, Inbox, Instagram, KeyRound, MessageCircle, Sparkles, Terminal, Zap } from "lucide-react"
import { toast } from "sonner"
import styles from "./landing-page.module.css"

const GITHUB_URL = "https://github.com/ayuuxh2/insta-p8"
const TELEGRAM_URL = "https://t.me/instagramautomationp8"
const features = [
  { icon: MessageCircle, text: "Turn a keyword on your posts into a personal DM. Send the link while the interest is still there.", label: "COMMENT TO DM" },
  { icon: Sparkles, text: "Give AI your context and tone. Let it handle unmatched DMs, and jump in whenever you need.", label: "AI AUTO-REPLIES" },
  { icon: Inbox, text: "Bring your conversations into one live inbox. Keep the human touch, without the busywork.", label: "LIVE INBOX" },
  { icon: AtSign, text: "Start conversations from story mentions, reactions, and replies. Catch the moments that matter.", label: "STORY TRIGGERS" },
]

export function LandingPage() {
  const router = useRouter()
  const [ownerEnabled, setOwnerEnabled] = useState(false)
  const [showOwnerForm, setShowOwnerForm] = useState(false)
  const [ownerPin, setOwnerPin] = useState("")
  const [ownerLoading, setOwnerLoading] = useState(false)

  useEffect(() => {
    fetch("/api/instagram/owner-login")
      .then((r) => r.json())
      .then((data) => setOwnerEnabled(Boolean(data?.enabled)))
      .catch(() => {})
  }, [])

  const handleLogin = () => {
    const clientId = process.env.NEXT_PUBLIC_INSTAGRAM_APP_ID
    const redirectUri = encodeURIComponent(process.env.NEXT_PUBLIC_INSTAGRAM_REDIRECT_URI || "")
    const configId = process.env.NEXT_PUBLIC_META_CONFIG_ID
    if (configId) {
      window.location.href = `https://www.facebook.com/dialog/oauth?client_id=${clientId}&config_id=${configId}&override_default_response_type=true&redirect_uri=${redirectUri}&response_type=code`
      return
    }
    window.location.href = `https://www.instagram.com/oauth/authorize?enable_fb_login=0&force_authentication=1&client_id=${clientId}&redirect_uri=${redirectUri}&response_type=code&scope=instagram_business_basic%2Cinstagram_business_manage_messages%2Cinstagram_business_manage_comments`
  }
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
    <div className={styles.page}>
      <header className={styles.header}>
        <a href="#" className={styles.brand} aria-label="Insta-P8 home"><span className={styles.brandIcon}><Zap size={21} fill="currentColor" /></span>insta-p8</a>
        <nav className={styles.nav} aria-label="Main navigation"><a href="#features">Features</a><a href="#open-source">Why open source?</a><a href={TELEGRAM_URL} target="_blank" rel="noreferrer">Community <ArrowUpRight size={13} /></a></nav>
        <div className={styles.headerActions}><a href={GITHUB_URL} target="_blank" rel="noreferrer" className={styles.github} aria-label="Star Insta-P8 on GitHub"><Github size={18} /></a><button onClick={handleLogin} className={styles.login}>Log in <ArrowUpRight size={15} /></button></div>
      </header>
      <main>
        <section className={styles.hero} aria-labelledby="hero-title">
          <div className={styles.heroCopy}>
            <h1 id="hero-title">Your Instagram.<br /><span>On autopilot.</span></h1>
            <p className={styles.intro}>Automate Instagram replies, turn comments into DMs, and manage conversations in one place.</p>
            <div className={styles.ctas}><button className={styles.primary} onClick={handleLogin}><Instagram size={19} /> Connect Instagram <ArrowUpRight size={18} /></button><a className={styles.secondary} href={GITHUB_URL} target="_blank" rel="noreferrer">Explore the code <ChevronRight size={16} /></a></div>
            <div className={styles.assurances}><span><Check size={14} /> Self-hosted</span><span><Check size={14} /> No subscription</span><span><Check size={14} /> Your data, yours</span></div>
            {ownerEnabled && !showOwnerForm && (
              <button className={styles.devLogin} onClick={() => setShowOwnerForm(true)}>
                <KeyRound size={13} /> Owner Access <ArrowUpRight size={12} />
              </button>
            )}
            {ownerEnabled && showOwnerForm && (
              <form onSubmit={handleOwnerLogin} style={{ display: "flex", gap: "8px", marginTop: "14px", alignItems: "center", flexWrap: "wrap" }}>
                <input
                  type="password"
                  value={ownerPin}
                  onChange={(e) => setOwnerPin(e.target.value)}
                  placeholder="Enter Owner PIN"
                  autoFocus
                  style={{
                    height: "36px",
                    padding: "0 12px",
                    borderRadius: "999px",
                    border: "1px solid rgba(255,255,255,0.22)",
                    background: "rgba(255,255,255,0.08)",
                    color: "#f5f5f5",
                    fontSize: "12px",
                    outline: "none",
                  }}
                />
                <button
                  type="submit"
                  disabled={ownerLoading}
                  style={{
                    height: "36px",
                    padding: "0 16px",
                    borderRadius: "999px",
                    border: 0,
                    background: "#f5f5f5",
                    color: "#222222",
                    fontSize: "12px",
                    fontWeight: 600,
                  }}
                >
                  {ownerLoading ? "Signing in..." : "Unlock"}
                </button>
              </form>
            )}
            {process.env.NODE_ENV === "development" && <button className={styles.devLogin} onClick={handleTestLogin}><Terminal size={13} /> Dev Login <ArrowUpRight size={12} /></button>}
          </div>
          <div className={styles.visual} aria-label="Example: tzlkww comments and receives an automatic reply">
            <div className={styles.chatHeader}>
              <Image className={styles.avatar} src="/landing-flowers.webp" alt="" width={36} height={36} />
              <strong>tzlkww</strong>
              <Instagram size={17} strokeWidth={1.5} aria-hidden="true" />
            </div>
            <p className={styles.commentText}>NEED this! Send me the link!</p>
            <div className={styles.dmCard}>Hey tzlkww! Here&apos;s the link you asked for.</div>
            <span className={styles.delivered}>Sent automatically <Check size={12} /></span>
          </div>
        </section>
        <section id="features" className={styles.features}>
          <div className={styles.sectionIntro}><div><h2>Less busywork. More conversations.</h2></div></div>
          <div className={styles.featureGrid}>{features.map(({ icon: Icon, text, label }) => <article className={styles.feature} key={label}><div className={styles.featureTop}><Icon size={23} strokeWidth={1.5} /></div><h3>{label}</h3><p>{text}</p></article>)}</div>
        </section>
        <section id="open-source" className={styles.openSource}><div><h2>Open source. Yours to run.</h2><p>Read the code. Make it yours. Run it on your own stack.<br />Built with Next.js + Supabase, with your data under your control.</p></div><a href={GITHUB_URL} target="_blank" rel="noreferrer" className={styles.primary}><Github size={18} /> View on GitHub <ArrowUpRight size={18} /></a></section>
      </main>
      <footer className={styles.footer}><a className={styles.brand} href="#"><Zap size={19} fill="currentColor" />insta-p8</a><div><a href={TELEGRAM_URL} target="_blank" rel="noreferrer">Telegram support <ArrowUpRight size={13} /></a><span>Open source / MIT licensed</span></div></footer>
    </div>
  )
}
