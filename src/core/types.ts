export type TotpAlgorithm = "SHA-1" | "SHA-256" | "SHA-512";
export type TotpDigits = 6 | 8;
export type ThemeMode = "light" | "dark";
export type Locale = "zh" | "en";
export type VaultMode = "plain" | "encrypted";

export interface TotpToken {
  id: string;
  issuer: string;
  account: string;
  secret: string; // Canonical uppercase unpadded Base32
  algorithm: TotpAlgorithm;
  digits: TotpDigits;
  period: number; // Seconds, 5..300 (default 30)
  tag: string;
  pinned: boolean;
  accent?: string;
  createdAt: number;
}

export interface TotpComputation {
  current: string;
  next: string;
  counter: bigint;
  remainingMs: number;
  remainingSeconds: number;
  progress: number; // 0..1 remaining fraction
  period: number;
}

export interface VaultPayload {
  version: 2;
  rev: number; // Monotonic client revision authenticated inside ciphertext & AAD
  exportedAt?: number;
  tokens: TotpToken[];
}

export interface EncryptedVaultEnvelope {
  format: "takt-vault";
  version: 2;
  rev: number;
  kdf: "PBKDF2-SHA256";
  iterations: number;
  cipher: "AES-256-GCM";
  salt: string; // Base64
  iv: string; // Base64
  ciphertext: string; // Base64
}

export interface AppPreferences {
  theme: ThemeMode;
  locale: Locale;
  autoLockMinutes: number; // 0 = disabled
  showNextCode: boolean;
}

export interface FilterState {
  query: string;
  tag: string; // "ALL" | "PINNED" | custom tag
}
