const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const LOOKUP = new Int8Array(128).fill(-1);
for (let i = 0; i < ALPHABET.length; i++) {
  LOOKUP[ALPHABET.charCodeAt(i)] = i;
}

/**
 * Normalize a Base32 string by stripping spaces, hyphens, and trailing '=' padding.
 */
export function normalizeBase32(input: string): string {
  return input.replace(/[\s-]+/g, "").replace(/=+$/g, "").toUpperCase();
}

/**
 * Validate and decode an RFC 4648 Base32 secret into raw bytes.
 */
export function decodeBase32(input: string): Uint8Array {
  const clean = normalizeBase32(input);
  if (clean.length === 0) {
    throw new Error("密钥不能为空");
  }

  const output = new Uint8Array(Math.floor((clean.length * 5) / 8));
  let buffer = 0;
  let bitsLeft = 0;
  let index = 0;

  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    const val = code < 128 ? LOOKUP[code] : -1;
    if (val === undefined || val === -1) {
      throw new Error(`密钥包含无效 Base32 字符: "${clean[i]}"`);
    }

    buffer = (buffer << 5) | val;
    bitsLeft += 5;

    if (bitsLeft >= 8) {
      bitsLeft -= 8;
      output[index++] = (buffer >>> bitsLeft) & 0xff;
    }
  }

  if (index === 0) {
    throw new Error("密钥长度过短，无法解码为有效字节");
  }

  return output.subarray(0, index);
}

/**
 * Encode raw bytes to canonical unpadded uppercase RFC 4648 Base32.
 */
export function encodeBase32(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  let out = "";
  let buffer = 0;
  let bitsLeft = 0;

  for (let i = 0; i < bytes.length; i++) {
    buffer = (buffer << 8) | (bytes[i] ?? 0);
    bitsLeft += 8;
    while (bitsLeft >= 5) {
      bitsLeft -= 5;
      out += ALPHABET[(buffer >>> bitsLeft) & 0x1f];
    }
  }

  if (bitsLeft > 0) {
    out += ALPHABET[(buffer << (5 - bitsLeft)) & 0x1f];
  }

  return out;
}
