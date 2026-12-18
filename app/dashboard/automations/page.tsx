"use client"

import { useState, useCallback, useEffect } from "react"
import { useInstagramSession } from "@/hooks/use-instagram-session"
import { AutomationList } from "@/components/dashboard/AutomationList"
import { CreateRuleForm } from "@/components/dashboard/CreateRuleForm"
import { SystemHealthBanner } from "@/components/dashboard/SystemHealthBanner"
import { MessageCircle, Send, Sparkles, Zap, Plus, Brain, Loader2 } from "lucide-react"
import { IceBreakersManager } from "@/components/dashboard/IceBreakersManager"
import type { Automation } from "@/lib/types"
import Link from "next/link"
import { toast } from "sonner"

export default function AutomationsPage() {
    const { userId, username, profilePic, isLoading: isSessionLoading } = useInstagramSession()
    const [automations, setAutomations] = useState<Automation[]>([])
    const [isLoading, setIsLoading] = useState(true)
    const [needsLogin, setNeedsLogin] = useState(false)
    const [activeTab, setActiveTab] = useState<'comment' | 'dm' | 'story'>('comment')
    const [showCreateForm, setShowCreateForm] = useState(false)
    const [editingRule, setEditingRule] = useState<Automation | null>(null)
    const [preselectedPostIds, setPreselectedPostIds] = useState<string[] | null>(null)
    const [mediaItems, setMediaItems] = useState<any[]>([])
    const [loadingMedia, setLoadingMedia] = useState(false)

    const [aiEnabled, setAiEnabled] = useState(false)
    const [aiLoading, setAiLoading] = useState(true)
    const [aiToggling, setAiToggling] = useState(false)
    const [showAiContext, setShowAiContext] = useState(false)
    const [aiContext, setAiContext] = useState("")
    const [aiContextSaving, setAiContextSaving] = useState(false)
    const [aiContextSaved, setAiContextSaved] = useState(false)

    useEffect(() => {
        if (!userId) return
        fetch(`/api/groq/auto-reply?userId=${userId}`)
            .then(res => res.json())
            .then(data => {
                setAiEnabled(data.enabled ?? false)
                setAiContext(data.ai_context ?? "")
            })
            .catch(() => {})
            .finally(() => setAiLoading(false))
    }, [userId])

    const fetchMedia = useCallback(async () => {
        if (!userId) return
        setLoadingMedia(true)
        try {
            const res = await fetch(`/api/instagram/media?userId=${userId}&limit=50`)
            const json = await res.json()
            if (res.ok && Array.isArray(json.data)) {
                setMediaItems(json.data)
            }
        } catch {
            // ignore transient media errors (banner handles Meta status)
        } finally {
            setLoadingMedia(false)
        }
    }, [userId])

    const fetchAutomations = useCallback(async () => {
        if (!userId) return
        try {
            const res = await fetch(`/api/automations?userId=${userId}`)
            const data = await res.json()
            setNeedsLogin(res.status === 401 || res.status === 403)
            if (res.ok) setAutomations(Array.isArray(data) ? data : [])
        } catch (err) {
            console.error("Fetch error:", err)
        } finally {
            setIsLoading(false)
        }
    }, [userId])

    useEffect(() => {
        if (userId) {
            void fetchAutomations()
            void fetchMedia()
        }
    }, [userId, fetchAutomations, fetchMedia])

    const handleSaveAiContext = async () => {
        if (aiContextSaving) return
        setAiContextSaving(true)
        try {
            await fetch("/api/groq/auto-reply", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ userId, enabled: aiEnabled, ai_context: aiContext }),
            })
            setAiContextSaved(true)
            setTimeout(() => setAiContextSaved(false), 2000)
        } catch {}
        setAiContextSaving(false)
    }

    const handleToggleAI = async () => {
        if (aiToggling) return
        setAiToggling(true)
        const newState = !aiEnabled
        try {
            const res = await fetch("/api/groq/auto-reply", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ userId, enabled: newState }),
            })
            if (res.ok) setAiEnabled(newState)
        } catch {}
        setAiToggling(false)
    }

    const handleDeleteRule = async (id: string) => {
        const response = await fetch(`/api/automations?id=${id}`, { method: "DELETE" })
        if (!response.ok) {
            toast.error((await response.json()).error || "Could not delete automation")
            return
        }
        fetchAutomations()
    }

    const handleCreateForReel = (reelId: string) => {
        setEditingRule(null)
        setPreselectedPostIds([reelId])
        setActiveTab("comment")
        setShowCreateForm(true)
        window.scrollTo({ top: 0, behavior: "smooth" })
    }

    if (isSessionLoading) return <div className="flex h-screen items-center justify-center bg-background"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
    if (!userId) return <div className="flex h-screen items-center justify-center bg-background text-muted-foreground">Owner authentication required.</div>
    if (needsLogin) return (
        <div className="flex min-h-64 flex-col items-center justify-center gap-3 p-6 text-center text-sm">
            <p>Session expired. Unlock with your owner PIN to continue.</p>
            <Link className="font-medium underline" href="/">Unlock Studio</Link>
        </div>
    )

    const filteredAutomations = automations.filter(a => a.trigger_source === activeTab)
    const counts = {
        comment: automations.filter(a => a.trigger_source === 'comment').length,
        dm: automations.filter(a => a.trigger_source === 'dm').length,
        story: automations.filter(a => a.trigger_source === 'story').length,
    }

    const tabs = [
        { key: 'comment' as const, icon: <MessageCircle className="w-4 h-4" />, label: 'Comments & Reels', count: counts.comment },
        { key: 'dm' as const, icon: <Send className="w-4 h-4" />, label: 'DMs', count: counts.dm },
        { key: 'story' as const, icon: <Sparkles className="w-4 h-4" />, label: 'Stories', count: counts.story },
    ]

    return (
        <div className="min-h-screen bg-background p-5 text-foreground md:p-8 lg:p-10">
            <div className="mx-auto max-w-6xl space-y-6">
                {/* Header */}
                <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-foreground">
                            <Zap className="size-5" />
                            Workflow Studio
                        </h1>
                        <p className="mt-1 text-sm text-muted-foreground">
                            {automations.filter(a => a.is_active !== false).length} active workflow{automations.filter(a => a.is_active !== false).length !== 1 ? 's' : ''} · {mediaItems.length} recent reels &amp; posts synced
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        {aiLoading ? (
                            <Loader2 className="size-4 animate-spin text-muted-foreground" />
                        ) : (
                            <>
                                <button
                                    onClick={() => setShowAiContext(!showAiContext)}
                                    className="rounded-lg border border-border bg-card p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                                    title="AI Settings"
                                >
                                    <Brain className="w-4 h-4" />
                                </button>
                                <button
                                    onClick={handleToggleAI}
                                    disabled={aiToggling}
                                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                                        aiEnabled
                                            ? 'border-foreground bg-foreground text-background'
                                            : 'border-border bg-card text-muted-foreground hover:bg-accent'
                                    }`}
                                >
                                    <Sparkles className={`w-3.5 h-3.5 ${aiToggling ? 'animate-pulse' : ''}`} />
                                    {aiToggling ? '...' : aiEnabled ? 'AI ON' : 'AI OFF'}
                                </button>
                            </>
                        )}
                        <button
                            onClick={() => {
                                setEditingRule(null)
                                setPreselectedPostIds(null)
                                setShowCreateForm(!showCreateForm)
                            }}
                            className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                                showCreateForm
                                    ? 'border border-border bg-card text-foreground'
                                    : 'bg-foreground text-background hover:opacity-90'
                            }`}
                        >
                            <Plus className={`w-4 h-4 transition-transform duration-200 ${showCreateForm ? 'rotate-45' : ''}`} />
                            {showCreateForm ? 'Close Studio' : 'New Workflow'}
                        </button>
                    </div>
                </div>

                {/* Live Meta & Webhook Health */}
                <SystemHealthBanner compact />

                {/* AI Context Panel */}
                {showAiContext && (
                    <div className="animate-in fade-in slide-in-from-top-2 space-y-3 rounded-2xl border border-border bg-card p-5 duration-200">
                        <div className="flex items-center gap-2">
                            <Brain className="w-4 h-4 text-purple-400" />
                            <span className="text-sm font-semibold text-purple-300">AI Personality Context</span>
                        </div>
                        <p className="text-xs text-muted-foreground">Tell AI about your account — niche, products, tone, what to say or avoid.</p>
                        <textarea
                            value={aiContext}
                            onChange={e => setAiContext(e.target.value)}
                            placeholder="Describe your account, study material prices, and reply tone..."
                            rows={4}
                            className="w-full resize-none rounded-xl border border-border bg-background px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-foreground focus:outline-none"
                        />
                        <button
                            onClick={handleSaveAiContext}
                            disabled={aiContextSaving}
                            className="rounded-lg bg-foreground px-4 py-2 text-xs font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-50"
                        >
                            {aiContextSaving ? 'Saving...' : aiContextSaved ? 'Saved ✓' : 'Save Context'}
                        </button>
                    </div>
                )}

                {/* Pill Tabs */}
                <div className="flex gap-1 rounded-xl border border-border bg-muted p-1">
                    {tabs.map((tab) => (
                        <button
                            key={tab.key}
                            onClick={() => setActiveTab(tab.key)}
                            className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium transition-all ${
                                activeTab === tab.key
                                    ? 'bg-card text-foreground shadow-sm'
                                    : 'text-muted-foreground hover:bg-card/70 hover:text-foreground'
                            }`}
                        >
                            {tab.icon}
                            <span>{tab.label}</span>
                            {tab.count > 0 && (
                                <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                                    activeTab === tab.key ? 'bg-muted text-foreground' : 'bg-card text-muted-foreground'
                                }`}>
                                    {tab.count}
                                </span>
                            )}
                        </button>
                    ))}
                </div>

                {/* Studio Builder */}
                {showCreateForm && (
                    <div className="animate-in fade-in slide-in-from-top-2 rounded-2xl border border-border bg-card p-5 duration-300 sm:p-6">
                        <CreateRuleForm
                            key={`${editingRule?.id || activeTab}:${preselectedPostIds?.join(",") || "none"}`}
                            userId={userId}
                            username={username}
                            profilePic={profilePic}
                            triggerSource={editingRule?.trigger_source || activeTab}
                            editRule={editingRule}
                            preselectedPostIds={preselectedPostIds}
                            initialReels={mediaItems}
                            onCancel={() => {
                                setShowCreateForm(false)
                                setEditingRule(null)
                                setPreselectedPostIds(null)
                            }}
                            onSuccess={() => {
                                void fetchAutomations()
                                setShowCreateForm(false)
                                setEditingRule(null)
                                setPreselectedPostIds(null)
                            }}
                        />
                    </div>
                )}

                {/* Ice Breakers (DM only) */}
                {activeTab === 'dm' && (
                    <div className="rounded-2xl border border-border bg-card p-6">
                        <IceBreakersManager />
                    </div>
                )}

                {/* Reel Board / Rules List */}
                {isLoading ? (
                    <div className="flex items-center justify-center py-16">
                        <Loader2 className="size-5 animate-spin text-muted-foreground" />
                    </div>
                ) : (
                    <AutomationList
                        automations={filteredAutomations}
                        triggerSource={activeTab}
                        onDelete={handleDeleteRule}
                        onEdit={(rule) => {
                            setPreselectedPostIds(null)
                            setEditingRule(rule)
                            setShowCreateForm(true)
                            window.scrollTo({ top: 0, behavior: "smooth" })
                        }}
                        onCreateForReel={handleCreateForReel}
                        onChanged={fetchAutomations}
                        userId={userId}
                        mediaItems={mediaItems}
                        loadingMedia={loadingMedia}
                        onRefreshMedia={fetchMedia}
                    />
                )}
            </div>
        </div>
    )
}
