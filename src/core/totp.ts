import { decodeBase32 } from "./base32";
import type { TotpAlgorithm, TotpComputation, TotpDigits, TotpToken } from "./types";

const subtle = (): SubtleCrypto => {
  if (!globalThis.crypto?.subtle) {
    throw new Error("当前浏览器环境不支持 Web Crypto API (crypto.subtle)");
  }
  return globalThis.crypto.subtle;
};

/**
 * RFC 4226 HOTP computation using native Web Crypto HMAC.
 */
export async function generateHotp(
  secretBytes: Uint8Array,
  counter: bigint,
  algorithm: TotpAlgorithm = "SHA-1",
  digits: TotpDigits = 6,
): Promise<string> {
  const counterBuf = new ArrayBuffer(8);
  new DataView(counterBuf).setBigUint64(0, counter, false);

  const keyBytes = new Uint8Array(secretBytes.byteLength);
  keyBytes.set(secretBytes);

  const key = await subtle().importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: { name: algorithm } },
    false,
    ["sign"],
  );

  const signature = new Uint8Array(await subtle().sign("HMAC", key, counterBuf));
  const lastByte = signature[signature.length - 1] ?? 0;
  const offset = lastByte & 0x0f;

  const binary =
    (((signature[offset] ?? 0) & 0x7f) << 24) |
    (((signature[offset + 1] ?? 0) & 0xff) << 16) |
    (((signature[offset + 2] ?? 0) & 0xff) << 8) |
    ((signature[offset + 3] ?? 0) & 0xff);

  const mod = 10 ** digits;
  return (binary % mod).toString().padStart(digits, "0");
}

/**
 * RFC 6238 TOTP computation from raw secret bytes and Unix timestamp in ms.
 */
export async function generateTotpFromBytes(
  secretBytes: Uint8Array,
  timestampMs: number,
  algorithm: TotpAlgorithm = "SHA-1",
  digits: TotpDigits = 6,
  period = 30,
): Promise<string> {
  const stepSeconds = Math.max(1, Math.floor(period));
  const unixSeconds = Math.floor(timestampMs / 1000);
  const counter = BigInt(Math.floor(unixSeconds / stepSeconds));
  return generateHotp(secretBytes, counter, algorithm, digits);
}

/**
 * Generate a single TOTP code for a token at a given timestamp (ms).
 */
export async function generateTotp(
  token: Pick<TotpToken, "secret" | "algorithm" | "digits" | "period">,
  timestampMs = Date.now(),
): Promise<string> {
  const bytes = decodeBase32(token.secret);
  return generateTotpFromBytes(bytes, timestampMs, token.algorithm, token.digits, token.period);
}

/**
 * Compute current + next TOTP codes and sub-second timing metrics.
 */
export async function generateCurrentAndNext(
  token: Pick<TotpToken, "secret" | "algorithm" | "digits" | "period">,
  timestampMs = Date.now(),
): Promise<TotpComputation> {
  const period = Math.max(1, Math.floor(token.period || 30));
  const periodMs = period * 1000;
  const epochIndex = Math.floor(timestampMs / periodMs);
  const counter = BigInt(epochIndex);
  const elapsedMs = timestampMs - epochIndex * periodMs;
  const remainingMs = Math.max(0, periodMs - elapsedMs);

  const bytes = decodeBase32(token.secret);
  const [current, next] = await Promise.all([
    generateHotp(bytes, counter, token.algorithm, token.digits),
    generateHotp(bytes, counter + 1n, token.algorithm, token.digits),
  ]);

  return {
    current,
    next,
    counter,
    remainingMs,
    remainingSeconds: Math.ceil(remainingMs / 1000),
    progress: remainingMs / periodMs,
    period,
  };
}

/**
 * Format 6-digit ("123 456") or 8-digit ("1234 5678") TOTP code for legibility.
 */
export function formatTotpCode(code: string): string {
  if (code.length === 6) return `${code.slice(0, 3)} ${code.slice(3)}`;
  if (code.length === 8) return `${code.slice(0, 4)} ${code.slice(4)}`;
  return code;
}
