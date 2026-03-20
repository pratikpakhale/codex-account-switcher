import { homedir } from "os";
import { join } from "path";
import { readFile, writeFile, readdir, mkdir, unlink } from "fs/promises";
import { existsSync } from "fs";

const CODEX_DIR = join(homedir(), ".codex");
const AUTH_FILE = join(CODEX_DIR, "auth.json");
const PROFILES_DIR = join(CODEX_DIR, "profiles");

export interface CodexAuth {
  auth_mode: string;
  OPENAI_API_KEY: string | null;
  tokens?: {
    id_token: string;
    access_token: string;
    refresh_token: string;
    account_id: string;
  };
  last_refresh?: string;
}

export interface Profile {
  name: string;
  email: string;
  plan: string;
  auth: CodexAuth;
  createdAt: string;
}

function decodeJwtPayload(token: string): Record<string, unknown> {
  try {
    const payload = token.split(".")[1];
    const decoded = Buffer.from(payload, "base64url").toString("utf-8");
    return JSON.parse(decoded);
  } catch {
    return {};
  }
}

export function extractEmailFromAuth(auth: CodexAuth): string {
  if (auth.tokens?.id_token) {
    const payload = decodeJwtPayload(auth.tokens.id_token);
    return (payload.email as string) || "unknown";
  }
  if (auth.tokens?.access_token) {
    const payload = decodeJwtPayload(auth.tokens.access_token);
    const profile = payload["https://api.openai.com/profile"] as Record<string, string> | undefined;
    return profile?.email || "unknown";
  }
  return auth.OPENAI_API_KEY ? "API Key" : "unknown";
}

export function extractPlanFromAuth(auth: CodexAuth): string {
  if (auth.tokens?.id_token) {
    const payload = decodeJwtPayload(auth.tokens.id_token);
    const authInfo = payload["https://api.openai.com/auth"] as Record<string, string> | undefined;
    return authInfo?.chatgpt_plan_type || "unknown";
  }
  return auth.OPENAI_API_KEY ? "api-key" : "unknown";
}

export async function ensureProfilesDir(): Promise<void> {
  if (!existsSync(PROFILES_DIR)) {
    await mkdir(PROFILES_DIR, { recursive: true });
  }
}

export async function getCurrentAuth(): Promise<CodexAuth | null> {
  try {
    const content = await readFile(AUTH_FILE, "utf-8");
    return JSON.parse(content) as CodexAuth;
  } catch {
    return null;
  }
}

export async function listProfiles(): Promise<Profile[]> {
  await ensureProfilesDir();
  try {
    const files = await readdir(PROFILES_DIR);
    const profiles: Profile[] = [];
    for (const file of files) {
      if (!file.endsWith(".json")) continue;
      const content = await readFile(join(PROFILES_DIR, file), "utf-8");
      profiles.push(JSON.parse(content) as Profile);
    }
    return profiles.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

export async function findProfileByEmail(email: string): Promise<Profile | null> {
  const profiles = await listProfiles();
  return profiles.find((p) => p.email === email) || null;
}

export async function saveProfile(profile: Profile): Promise<void> {
  await ensureProfilesDir();
  const filename = `${profile.name.replace(/[^a-zA-Z0-9_-]/g, "_")}.json`;
  await writeFile(join(PROFILES_DIR, filename), JSON.stringify(profile, null, 2));
}

export async function deleteProfile(profile: Profile): Promise<void> {
  const filename = `${profile.name.replace(/[^a-zA-Z0-9_-]/g, "_")}.json`;
  const filepath = join(PROFILES_DIR, filename);
  if (existsSync(filepath)) {
    await unlink(filepath);
  }
}

export async function applyProfile(profile: Profile): Promise<void> {
  await writeFile(AUTH_FILE, JSON.stringify(profile.auth, null, 2));
}

export async function getActiveAccountId(): Promise<string | null> {
  const auth = await getCurrentAuth();
  return auth?.tokens?.account_id || null;
}

// --- Rate Limit Types & Fetching ---

export interface RateLimitWindow {
  used_percent: number;
  limit_window_seconds: number;
  reset_after_seconds: number;
  reset_at: number;
}

export interface RateLimitUsage {
  plan_type: string;
  rate_limit: {
    allowed: boolean;
    limit_reached: boolean;
    primary_window?: RateLimitWindow;
    secondary_window?: RateLimitWindow;
  };
  credits?: {
    has_credits: boolean;
    unlimited: boolean;
    balance: string;
  };
}

export async function fetchRateLimits(auth: CodexAuth): Promise<RateLimitUsage | null> {
  if (!auth.tokens?.access_token || !auth.tokens?.account_id) {
    return null;
  }

  const url = "https://chatgpt.com/backend-api/wham/usage";
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${auth.tokens.access_token}`,
      "ChatGPT-Account-Id": auth.tokens.account_id,
      "User-Agent": "codex-cli",
    },
  });

  if (!res.ok) return null;
  return (await res.json()) as RateLimitUsage;
}

export function formatWindowLabel(seconds: number): string {
  const hours = seconds / 3600;
  if (hours < 24) return `${Math.round(hours)}h`;
  const days = hours / 24;
  if (days <= 8) return "Weekly";
  return "Monthly";
}

export function formatResetTime(resetAt: number): string {
  const now = Math.floor(Date.now() / 1000);
  const diff = resetAt - now;
  if (diff <= 0) return "Resetting now";

  const days = Math.floor(diff / 86400);
  const hours = Math.floor((diff % 86400) / 3600);
  const minutes = Math.floor((diff % 3600) / 60);
  const seconds = diff % 60;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  if (parts.length === 0) parts.push(`${seconds}s`);

  const resetDate = new Date(resetAt * 1000);
  const timeStr = resetDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const dateStr = days > 0
    ? resetDate.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })
    : "Today";

  return `${parts.join(" ")} (${dateStr} at ${timeStr})`;
}
