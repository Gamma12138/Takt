import { describe, expect, it } from "vitest";
import { encodeBase32 } from "../src/core/base32";
import {
  buildOtpAuthUri,
  parseImportText,
  parseOtpAuthMigrationUri,
  parseOtpAuthUri,
} from "../src/core/otpauth";

function encodeVarint(value: number): number[] {
  const bytes: number[] = [];
  let v = value >>> 0;
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return bytes;
}

function fieldBytes(fieldNum: number, data: Uint8Array): number[] {
  return [...encodeVarint((fieldNum << 3) | 2), ...encodeVarint(data.length), ...data];
}

function fieldVarint(fieldNum: number, val: number): number[] {
  return [...encodeVarint((fieldNum << 3) | 0), ...encodeVarint(val)];
}

describe("otpauth:// URI codec", () => {
  it("parses and round-trips standard TOTP URIs", () => {
    const uri =
      "otpauth://totp/GitHub:zeta%40surface.dev?secret=JBSWY3DPEHPK3PXP&issuer=GitHub&algorithm=SHA256&digits=8&period=60";
    const parsed = parseOtpAuthUri(uri);
    expect(parsed).toEqual({
      issuer: "GitHub",
      account: "zeta@surface.dev",
      secret: "JBSWY3DPEHPK3PXP",
      algorithm: "SHA-256",
      digits: 8,
      period: 60,
    });

    const rebuilt = buildOtpAuthUri(parsed);
    expect(parseOtpAuthUri(rebuilt)).toEqual(parsed);
  });

  it("rejects HOTP and malformed URIs", () => {
    expect(() =>
      parseOtpAuthUri("otpauth://hotp/Test:user?secret=JBSWY3DPEHPK3PXP&counter=1"),
    ).toThrow(/仅支持 TOTP/);
    expect(() => parseOtpAuthUri("https://example.com")).toThrow();
  });
});

describe("Google Authenticator otpauth-migration:// protobuf decoder", () => {
  it("decodes multi-entry protobuf payloads and ignores non-TOTP entries", () => {
    const enc = new TextEncoder();
    const secretBytes = enc.encode("1234567890");
    const totpEntry = new Uint8Array([
      ...fieldBytes(1, secretBytes),
      ...fieldBytes(2, enc.encode("Cloudflare:ops@lab")),
      ...fieldBytes(3, enc.encode("Cloudflare")),
      ...fieldVarint(4, 2), // SHA-256
      ...fieldVarint(5, 2), // 8 digits
      ...fieldVarint(6, 2), // TOTP
    ]);
    const hotpEntry = new Uint8Array([
      ...fieldBytes(1, secretBytes),
      ...fieldBytes(2, enc.encode("IgnoredHOTP")),
      ...fieldVarint(6, 1), // HOTP (skipped)
    ]);

    const payload = new Uint8Array([...fieldBytes(1, totpEntry), ...fieldBytes(1, hotpEntry)]);
    const b64 = Buffer.from(payload).toString("base64");
    const migrationUri = `otpauth-migration://offline?data=${encodeURIComponent(b64)}`;

    const drafts = parseOtpAuthMigrationUri(migrationUri);
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toEqual({
      issuer: "Cloudflare",
      account: "ops@lab",
      secret: encodeBase32(secretBytes),
      algorithm: "SHA-256",
      digits: 8,
      period: 30,
    });

    const multi = parseImportText(
      `# comment\n${migrationUri}\notpauth://totp/Stripe:me@io?secret=JBSWY3DPEHPK3PXP`,
    );
    expect(multi).toHaveLength(2);
  });

  it("preserves unencoded '+' and '/' in raw otpauth-migration:// query strings", () => {
    const enc = new TextEncoder();
    // Pick secret bytes that force '+' (0x3e) and '/' (0x3f) in standard Base64 output
    const secretBytes = new Uint8Array([0xfb, 0xef, 0xbe, 0xff, 0xfe, 0xfb, 0xef, 0xbe, 0xff, 0xfe]);
    const totpEntry = new Uint8Array([
      ...fieldBytes(1, secretBytes),
      ...fieldBytes(2, enc.encode("GitHub:alice+plus@example.com")),
      ...fieldBytes(3, enc.encode("GitHub")),
      ...fieldVarint(4, 1),
      ...fieldVarint(5, 1),
      ...fieldVarint(6, 2),
    ]);
    const payload = new Uint8Array([...fieldBytes(1, totpEntry)]);
    const rawB64 = Buffer.from(payload).toString("base64");
    expect(rawB64).toContain("+");
    expect(rawB64).toContain("/");

    // Raw unencoded '+' and '/' as returned by QR scanners
    const rawMigrationUri = `otpauth-migration://offline?data=${rawB64}`;
    const drafts = parseOtpAuthMigrationUri(rawMigrationUri);
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.secret).toBe(encodeBase32(secretBytes));
    expect(drafts[0]?.issuer).toBe("GitHub");
  });
});
