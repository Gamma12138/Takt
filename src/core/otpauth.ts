import { decodeBase32, encodeBase32, normalizeBase32 } from "./base32";
import type { TotpAlgorithm, TotpDigits, TotpToken } from "./types";

export interface ParsedTokenDraft {
  issuer: string;
  account: string;
  secret: string;
  algorithm: TotpAlgorithm;
  digits: TotpDigits;
  period: number;
  tag?: string;
}

function normalizeAlgorithm(raw: string | null): TotpAlgorithm {
  if (!raw) return "SHA-1";
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (cleaned === "SHA1") return "SHA-1";
  if (cleaned === "SHA256") return "SHA-256";
  if (cleaned === "SHA512") return "SHA-512";
  throw new Error(`不支持的哈希算法: ${raw}`);
}

function normalizeDigits(raw: string | null): TotpDigits {
  if (!raw) return 6;
  const num = Number.parseInt(raw, 10);
  if (num === 6 || num === 8) return num;
  throw new Error(`仅支持 6 位或 8 位验证码，收到: ${raw}`);
}

function normalizePeriod(raw: string | null): number {
  if (!raw) return 30;
  const num = Number.parseInt(raw, 10);
  if (!Number.isFinite(num) || num < 5 || num > 300) {
    throw new Error(`刷新周期需在 5–300 秒之间，收到: ${raw}`);
  }
  return num;
}

/**
 * Parse a standard `otpauth://totp/...` URI.
 */
export function parseOtpAuthUri(rawUri: string): ParsedTokenDraft {
  const trimmed = rawUri.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("无效的 otpauth:// URI 格式");
  }

  if (parsed.protocol !== "otpauth:") {
    throw new Error(`不支持的协议: ${parsed.protocol}`);
  }

  const kind = parsed.hostname.toLowerCase();
  if (kind !== "totp") {
    throw new Error(`仅支持 TOTP（otpauth://totp/...），当前为: ${kind}`);
  }

  const rawSecret = parsed.searchParams.get("secret");
  if (!rawSecret) {
    throw new Error("URI 缺少必填参数 secret");
  }
  const secret = normalizeBase32(rawSecret);
  decodeBase32(secret); // Validate

  const rawLabel = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
  let labelIssuer = "";
  let account = rawLabel;
  const colonIdx = rawLabel.indexOf(":");
  if (colonIdx !== -1) {
    labelIssuer = rawLabel.slice(0, colonIdx).trim();
    account = rawLabel.slice(colonIdx + 1).trim();
  }

  const paramIssuer = parsed.searchParams.get("issuer")?.trim() ?? "";
  const issuer = paramIssuer || labelIssuer || "Unknown";
  const finalAccount = account || "default";

  const algorithm = normalizeAlgorithm(parsed.searchParams.get("algorithm"));
  const digits = normalizeDigits(parsed.searchParams.get("digits"));
  const period = normalizePeriod(parsed.searchParams.get("period"));

  return {
    issuer,
    account: finalAccount,
    secret,
    algorithm,
    digits,
    period,
  };
}

/**
 * Serialize a token into a standard `otpauth://totp/...` URI.
 */
export function buildOtpAuthUri(
  token: Pick<TotpToken, "issuer" | "account" | "secret" | "algorithm" | "digits" | "period">,
): string {
  const issuer = token.issuer.trim() || "Takt";
  const account = token.account.trim() || "account";
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const params = new URLSearchParams();
  params.set("secret", normalizeBase32(token.secret));
  params.set("issuer", issuer);
  params.set("algorithm", token.algorithm.replace("-", ""));
  params.set("digits", String(token.digits));
  params.set("period", String(token.period));
  return `otpauth://totp/${label}?${params.toString()}`;
}

/* ── Minimal Protobuf Wire Decoder for Google Authenticator Migration ── */

function base64ToBytes(b64: string): Uint8Array {
  const normalized = b64
    .replace(/ /g, "+")
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .replace(/\s+/g, "");
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(padLen);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function readVarint(buf: Uint8Array, pos: number): [number, number] {
  let result = 0;
  let shift = 0;
  let i = pos;
  while (i < buf.length) {
    const byte = buf[i++] ?? 0;
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return [result >>> 0, i];
    shift += 7;
    if (shift > 35) throw new Error("Protobuf varint 溢出");
  }
  throw new Error("Protobuf 数据不完整");
}

function skipField(buf: Uint8Array, pos: number, wireType: number): number {
  if (wireType === 0) {
    const [, next] = readVarint(buf, pos);
    return next;
  }
  if (wireType === 1) return pos + 8;
  if (wireType === 2) {
    const [len, next] = readVarint(buf, pos);
    return next + len;
  }
  if (wireType === 5) return pos + 4;
  throw new Error(`不支持的 Protobuf wire type: ${wireType}`);
}

function decodeOtpParameters(buf: Uint8Array): ParsedTokenDraft | null {
  const decoder = new TextDecoder();
  let secretBytes: Uint8Array | null = null;
  let name = "";
  let issuer = "";
  let algorithm: TotpAlgorithm = "SHA-1";
  let digits: TotpDigits = 6;
  let otpType = 2; // 2 = TOTP

  let pos = 0;
  while (pos < buf.length) {
    const [tag, afterTag] = readVarint(buf, pos);
    const fieldNum = tag >>> 3;
    const wireType = tag & 0x07;
    pos = afterTag;

    if (fieldNum === 1 && wireType === 2) {
      const [len, start] = readVarint(buf, pos);
      secretBytes = buf.subarray(start, start + len);
      pos = start + len;
    } else if (fieldNum === 2 && wireType === 2) {
      const [len, start] = readVarint(buf, pos);
      name = decoder.decode(buf.subarray(start, start + len));
      pos = start + len;
    } else if (fieldNum === 3 && wireType === 2) {
      const [len, start] = readVarint(buf, pos);
      issuer = decoder.decode(buf.subarray(start, start + len));
      pos = start + len;
    } else if (fieldNum === 4 && wireType === 0) {
      const [val, next] = readVarint(buf, pos);
      pos = next;
      if (val === 2) algorithm = "SHA-256";
      else if (val === 3) algorithm = "SHA-512";
      else algorithm = "SHA-1";
    } else if (fieldNum === 5 && wireType === 0) {
      const [val, next] = readVarint(buf, pos);
      pos = next;
      digits = val === 2 ? 8 : 6;
    } else if (fieldNum === 6 && wireType === 0) {
      const [val, next] = readVarint(buf, pos);
      pos = next;
      otpType = val;
    } else {
      pos = skipField(buf, pos, wireType);
    }
  }

  if (otpType !== 2 || !secretBytes || secretBytes.length === 0) {
    return null;
  }

  let account = name.trim();
  let resolvedIssuer = issuer.trim();
  const colonIdx = account.indexOf(":");
  if (colonIdx !== -1) {
    if (!resolvedIssuer) resolvedIssuer = account.slice(0, colonIdx).trim();
    account = account.slice(colonIdx + 1).trim();
  }

  return {
    issuer: resolvedIssuer || "Imported",
    account: account || "account",
    secret: encodeBase32(secretBytes),
    algorithm,
    digits,
    period: 30,
  };
}

/**
 * Parse Google Authenticator `otpauth-migration://offline?data=...` URI.
 */
export function parseOtpAuthMigrationUri(rawUri: string): ParsedTokenDraft[] {
  const trimmed = rawUri.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("无效的 otpauth-migration:// URI");
  }
  if (parsed.protocol !== "otpauth-migration:") {
    throw new Error("不是有效的 Google Authenticator 迁移链接");
  }

  // Extract raw query parameter without URLSearchParams turning unencoded '+' into spaces
  const match = /[?&]data=([^&#]*)/.exec(trimmed);
  let data: string | null = null;
  if (match?.[1]) {
    try {
      data = decodeURIComponent(match[1]);
    } catch {
      data = match[1];
    }
  }
  if (!data) {
    throw new Error("迁移链接缺少 data 参数");
  }

  const payload = base64ToBytes(data);
  const results: ParsedTokenDraft[] = [];
  let pos = 0;

  while (pos < payload.length) {
    const [tag, afterTag] = readVarint(payload, pos);
    const fieldNum = tag >>> 3;
    const wireType = tag & 0x07;
    pos = afterTag;

    if (fieldNum === 1 && wireType === 2) {
      const [len, start] = readVarint(payload, pos);
      const entry = decodeOtpParameters(payload.subarray(start, start + len));
      if (entry) results.push(entry);
      pos = start + len;
    } else {
      pos = skipField(payload, pos, wireType);
    }
  }

  if (results.length === 0) {
    throw new Error("迁移数据中未找到有效的 TOTP 条目");
  }
  return results;
}

/**
 * Parse one or multiple `otpauth://` or `otpauth-migration://` URIs separated by newlines.
 */
export function parseImportText(text: string): ParsedTokenDraft[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));

  if (lines.length === 0) {
    throw new Error("请输入至少一条 otpauth:// 或 otpauth-migration:// 链接");
  }

  const drafts: ParsedTokenDraft[] = [];
  for (const line of lines) {
    if (line.startsWith("otpauth-migration://")) {
      drafts.push(...parseOtpAuthMigrationUri(line));
    } else {
      drafts.push(parseOtpAuthUri(line));
    }
  }
  return drafts;
}
