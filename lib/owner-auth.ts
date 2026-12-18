import { type NextRequest, NextResponse } from "next/server"
import type { SupabaseClient } from "@supabase/supabase-js"
import { getInstagramSession } from "./instagram-session"
import { getSupabaseServerClient } from "./supabase-server"

export const TEST_USER_ID = "9999999999"

export function configuredOwnerIds(): string[] {
  return (process.env.OWNER_INSTAGRAM_USER_ID || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean)
}

export async function getAllowedOwnerIds(supabase: SupabaseClient): Promise<Set<string>> {
  const configured = configuredOwnerIds()
  if (configured.length > 0) return new Set(configured)

  // Use only .select() so lightweight mock DBs in tests stay compatible.
  const { data, error } = await supabase.from("users").select("id:id::text")
  if (error || !data) return new Set()

  const rows = Array.isArray(data) ? data : [data]
  const realIds = rows
    .map((row: any) => String(row?.id || ""))
    .filter((id) => id && id !== TEST_USER_ID)
  return new Set(realIds)
}

export async function isAllowedOwnerId(supabase: SupabaseClient, userId: string): Promise<boolean> {
  if (!userId) return false
  if (process.env.NODE_ENV !== "production" && userId === TEST_USER_ID) return true
  const allowed = await getAllowedOwnerIds(supabase)
  if (allowed.size === 0) return true
  return allowed.has(userId)
}

export async function canRegisterOAuthAccount(supabase: SupabaseClient, loginUserId: string): Promise<boolean> {
  if (!loginUserId) return false
  const configured = configuredOwnerIds()
  if (configured.length > 0) return configured.includes(loginUserId)

  const allowed = await getAllowedOwnerIds(supabase)
  // Allow only initial setup when zero accounts exist, or refreshing the already-bound owner account.
  return allowed.size === 0 || allowed.has(loginUserId)
}

export async function requireOwnerSession(
  request: NextRequest,
  expectedUserId?: string | null,
): Promise<
  | { ok: true; userId: string; supabase: SupabaseClient }
  | { ok: false; response: NextResponse }
> {
  const sessionUserId = getInstagramSession(request)
  if (!sessionUserId) {
    return { ok: false, response: NextResponse.json({ error: "Owner authentication required." }, { status: 401 }) }
  }

  if (expectedUserId && expectedUserId !== sessionUserId) {
    return { ok: false, response: NextResponse.json({ error: "Forbidden." }, { status: 403 }) }
  }

  const configured = configuredOwnerIds()
  if (configured.length > 0 && !(process.env.NODE_ENV !== "production" && sessionUserId === TEST_USER_ID)) {
    if (!configured.includes(sessionUserId)) {
      return {
        ok: false,
        response: NextResponse.json({ error: "This workspace is restricted to its owner account." }, { status: 403 }),
      }
    }
  }

  const supabase = await getSupabaseServerClient()
  const allowed = await isAllowedOwnerId(supabase, sessionUserId)
  if (!allowed) {
    return {
      ok: false,
      response: NextResponse.json({ error: "This workspace is restricted to its owner account." }, { status: 403 }),
    }
  }

  return { ok: true, userId: sessionUserId, supabase }
}
