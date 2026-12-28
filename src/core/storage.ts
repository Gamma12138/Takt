import { detectLocale } from "../i18n";
import type { AppPreferences, EncryptedVaultEnvelope, TotpToken, VaultMode } from "./types";
import { isEncryptedVaultEnvelope, sanitizeToken } from "./vault.crypto";

const STORAGE_VAULT_KEY = "takt:v2:vault";
const STORAGE_PREFS_KEY = "takt:v1:prefs";

export interface PlainStorageRecord {
  mode: "plain";
  version: 2;
  tokens: TotpToken[];
}

export interface EncryptedStorageRecord {
  mode: "encrypted";
  version: 2;
  envelope: EncryptedVaultEnvelope;
}

export type StoredVaultRecord = PlainStorageRecord | EncryptedStorageRecord;

export const DEFAULT_PREFERENCES: AppPreferences = {
  theme: "light",
  locale: "zh",
  autoLockMinutes: 5,
  showNextCode: true,
};

export function loadPreferences(): AppPreferences {
  const detectedLocale = detectLocale();
  try {
    const raw = localStorage.getItem(STORAGE_PREFS_KEY);
    if (!raw) {
      const prefersDark =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-color-scheme: dark)").matches;
      return {
        ...DEFAULT_PREFERENCES,
        theme: prefersDark ? "dark" : "light",
        locale: detectedLocale,
      };
    }
    const parsed = JSON.parse(raw) as Partial<AppPreferences>;
    return {
      theme: parsed.theme === "dark" ? "dark" : "light",
      locale: parsed.locale === "en" || parsed.locale === "zh" ? parsed.locale : detectedLocale,
      autoLockMinutes:
        typeof parsed.autoLockMinutes === "number" && parsed.autoLockMinutes >= 0
          ? parsed.autoLockMinutes
          : DEFAULT_PREFERENCES.autoLockMinutes,
      showNextCode:
        typeof parsed.showNextCode === "boolean"
          ? parsed.showNextCode
          : DEFAULT_PREFERENCES.showNextCode,
    };
  } catch {
    return { ...DEFAULT_PREFERENCES, locale: detectedLocale };
  }
}

export function savePreferences(prefs: AppPreferences): void {
  localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(prefs));
}

export function loadStoredVault(): StoredVaultRecord {
  try {
    const raw = localStorage.getItem(STORAGE_VAULT_KEY);
    if (!raw) {
      return { mode: "plain", version: 2, tokens: [] };
    }
    const parsed = JSON.parse(raw) as Partial<StoredVaultRecord>;
    if (parsed.mode === "encrypted" && isEncryptedVaultEnvelope(parsed.envelope)) {
      return { mode: "encrypted", version: 2, envelope: parsed.envelope };
    }
    if (parsed.mode === "plain" && Array.isArray(parsed.tokens)) {
      const tokens = parsed.tokens
        .map((item) => sanitizeToken(item))
        .filter((item): item is TotpToken => item !== null);
      return { mode: "plain", version: 2, tokens };
    }
  } catch {
    // Fall back to empty plain storage
  }
  return { mode: "plain", version: 2, tokens: [] };
}

export function savePlainVault(tokens: TotpToken[]): void {
  const record: PlainStorageRecord = { mode: "plain", version: 2, tokens };
  localStorage.setItem(STORAGE_VAULT_KEY, JSON.stringify(record));
}

export function saveEncryptedVault(envelope: EncryptedVaultEnvelope): void {
  const record: EncryptedStorageRecord = { mode: "encrypted", version: 2, envelope };
  localStorage.setItem(STORAGE_VAULT_KEY, JSON.stringify(record));
}

export function clearStoredVault(): void {
  localStorage.removeItem(STORAGE_VAULT_KEY);
}

export function getStoredVaultMode(): VaultMode {
  return loadStoredVault().mode;
}

export function createTokenId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `ck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Curated realistic demo tokens covering SHA-1/30s/6d and SHA-256/60s/8d.
 */
export function createDemoTokens(): TotpToken[] {
  const now = Date.now();
  return [
    {
      id: createTokenId(),
      issuer: "GitHub",
      account: "alice@example.dev",
      secret: "JBSWY3DPEHPK3PXP",
      algorithm: "SHA-1",
      digits: 6,
      period: 30,
      tag: "Dev",
      pinned: true,
      createdAt: now - 600_000,
    },
    {
      id: createTokenId(),
      issuer: "Cloudflare",
      account: "ops@homelab.net",
      secret: "MFRGGZDFMZTWQ2LK",
      algorithm: "SHA-1",
      digits: 6,
      period: 30,
      tag: "Cloud",
      pinned: true,
      createdAt: now - 500_000,
    },
    {
      id: createTokenId(),
      issuer: "AWS Root",
      account: "prod-ap-east-1",
      secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
      algorithm: "SHA-256",
      digits: 8,
      period: 60,
      tag: "Cloud",
      pinned: false,
      createdAt: now - 400_000,
    },
    {
      id: createTokenId(),
      issuer: "Tailscale",
      account: "alice@tailnet",
      secret: "NBSWY3DPFQQHO33SNRSCC",
      algorithm: "SHA-1",
      digits: 6,
      period: 30,
      tag: "Work",
      pinned: false,
      createdAt: now - 300_000,
    },
    {
      id: createTokenId(),
      issuer: "Vaultwarden",
      account: "vault.example.com",
      secret: "KRSXG5CTMVRXEZLU",
      algorithm: "SHA-1",
      digits: 6,
      period: 30,
      tag: "Personal",
      pinned: false,
      createdAt: now - 200_000,
    },
    {
      id: createTokenId(),
      issuer: "Stripe",
      account: "billing@studio.io",
      secret: "ONSWG4TFOQ2TMNRA",
      algorithm: "SHA-1",
      digits: 6,
      period: 30,
      tag: "Finance",
      pinned: false,
      createdAt: now - 100_000,
    },
  ];
}
