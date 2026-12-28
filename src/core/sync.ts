import type { EncryptedVaultEnvelope } from "./types";
import { isEncryptedVaultEnvelope } from "./vault-crypto";

const STORAGE_SYNC_KEY = "takt:v1:sync";

export interface SyncConfig {
  enabled: boolean;
  token: string;
  version: number;
  lastSyncedAt: number | null;
}

export interface ServerHealth {
  available: boolean;
  hasVault: boolean;
  version: number;
}

export interface RemoteVaultRecord {
  version: number;
  updatedAt: string;
  envelope: EncryptedVaultEnvelope;
}

export type PullResult =
  | { status: "ok"; record: RemoteVaultRecord }
  | { status: "empty" }
  | { status: "unauthorized" };

export type PushResult =
  | { status: "ok"; version: number; updatedAt: string }
  | { status: "conflict"; latest: RemoteVaultRecord }
  | { status: "unauthorized" };

export const DEFAULT_SYNC_CONFIG: SyncConfig = {
  enabled: false,
  token: "",
  version: 0,
  lastSyncedAt: null,
};

export function loadSyncConfig(): SyncConfig {
  try {
    const raw = localStorage.getItem(STORAGE_SYNC_KEY);
    if (!raw) return { ...DEFAULT_SYNC_CONFIG };
    const parsed = JSON.parse(raw) as Partial<SyncConfig>;
    return {
      enabled: Boolean(parsed.enabled && typeof parsed.token === "string" && parsed.token.length > 0),
      token: typeof parsed.token === "string" ? parsed.token : "",
      version: typeof parsed.version === "number" && parsed.version >= 0 ? parsed.version : 0,
      lastSyncedAt: typeof parsed.lastSyncedAt === "number" ? parsed.lastSyncedAt : null,
    };
  } catch {
    return { ...DEFAULT_SYNC_CONFIG };
  }
}

export function saveSyncConfig(cfg: SyncConfig): void {
  localStorage.setItem(STORAGE_SYNC_KEY, JSON.stringify(cfg));
}

export function clearSyncConfig(): void {
  localStorage.removeItem(STORAGE_SYNC_KEY);
}

/**
 * Probe same-origin /api/health to detect whether the Takt Go server is active.
 */
export async function checkServerHealth(): Promise<ServerHealth> {
  try {
    const resp = await fetch("/api/health", { cache: "no-store" });
    if (!resp.ok) return { available: false, hasVault: false, version: 0 };
    const data = (await resp.json()) as {
      status?: string;
      app?: string;
      hasVault?: boolean;
      version?: number;
    };
    if (data.status !== "ok" || data.app !== "takt") {
      return { available: false, hasVault: false, version: 0 };
    }
    return {
      available: true,
      hasVault: Boolean(data.hasVault),
      version: typeof data.version === "number" ? data.version : 0,
    };
  } catch {
    return { available: false, hasVault: false, version: 0 };
  }
}

export async function pullRemoteVault(token: string): Promise<PullResult> {
  const resp = await fetch("/api/vault", {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (resp.status === 401) return { status: "unauthorized" };
  if (resp.status === 404) return { status: "empty" };
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

  const data = (await resp.json()) as RemoteVaultRecord;
  if (!data || !isEncryptedVaultEnvelope(data.envelope)) {
    throw new Error("Invalid remote vault payload");
  }
  return { status: "ok", record: data };
}

export async function pushRemoteVault(
  token: string,
  envelope: EncryptedVaultEnvelope,
  expectedVersion: number,
): Promise<PushResult> {
  const resp = await fetch("/api/vault", {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ expectedVersion, envelope }),
    cache: "no-store",
  });

  if (resp.status === 401) return { status: "unauthorized" };
  if (resp.status === 409) {
    const body = (await resp.json()) as { latest?: RemoteVaultRecord };
    if (body.latest && isEncryptedVaultEnvelope(body.latest.envelope)) {
      return { status: "conflict", latest: body.latest };
    }
    throw new Error("Sync version conflict");
  }
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

  const saved = (await resp.json()) as { version: number; updatedAt: string };
  return { status: "ok", version: saved.version, updatedAt: saved.updatedAt };
}

export async function deleteRemoteVault(token: string): Promise<"ok" | "unauthorized"> {
  const resp = await fetch("/api/vault", {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (resp.status === 401) return "unauthorized";
  if (!resp.ok && resp.status !== 404) throw new Error(`HTTP ${resp.status}`);
  return "ok";
}
