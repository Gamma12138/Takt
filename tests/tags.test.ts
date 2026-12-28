import { describe, expect, it } from "vitest";
import { inferTag, normalizeIssuer } from "../src/core/tags";

describe("normalizeIssuer (2fa.directory + curated overrides)", () => {
  it("shortens well-known domain and subdomain issuers into canonical brand names", () => {
    expect(normalizeIssuer("Binance.com")).toBe("Binance");
    expect(normalizeIssuer("openai.com ")).toBe("OpenAI");
    expect(normalizeIssuer("codeberg.org")).toBe("Codeberg");
    expect(normalizeIssuer("www.epicgames.com")).toBe("Epic Games");
    expect(normalizeIssuer("gitlab.com")).toBe("GitLab");
    expect(normalizeIssuer("HTX.com")).toBe("HTX");
    expect(normalizeIssuer("mega.nz")).toBe("MEGA");
    expect(normalizeIssuer("firefox.com")).toBe("Firefox");
    expect(normalizeIssuer("okx.com")).toBe("OKX");
    expect(normalizeIssuer("pixiv.net")).toBe("Pixiv");

    // Subdomain suffix matching via curated + 2fa.directory
    expect(normalizeIssuer("dash.cloudflare.com")).toBe("Cloudflare");
    expect(normalizeIssuer("users.nexusmods.com")).toBe("Nexus Mods");
    expect(normalizeIssuer("my.vultr.com")).toBe("Vultr");
    expect(normalizeIssuer("https://account.jetbrains.com/login")).toBe("JetBrains");
    expect(normalizeIssuer("digitalocean.com")).toBe("DigitalOcean");
    expect(normalizeIssuer("hetzner.com")).toBe("Hetzner");
    expect(normalizeIssuer("porkbun.com")).toBe("Porkbun");
    expect(normalizeIssuer("fastmail.com")).toBe("Fastmail");
  });

  it("preserves non-domain and unknown issuers", () => {
    expect(normalizeIssuer("JetBrains Account")).toBe("JetBrains Account");
    expect(normalizeIssuer("巴哈姆特")).toBe("巴哈姆特");
    expect(normalizeIssuer("internal.example.org")).toBe("internal.example.org");
  });
});

describe("inferTag (2fa.directory + curated overrides)", () => {
  it("classifies issuers from curated rules and 2fa.directory catalog", () => {
    expect(inferTag("GitHub")).toBe("Dev");
    expect(inferTag("GitLab")).toBe("Dev");
    expect(inferTag("Codeberg")).toBe("Dev");
    expect(inferTag("JetBrains Account")).toBe("Dev");
    expect(inferTag("Linear")).toBe("Dev");

    expect(inferTag("Cloudflare")).toBe("Cloud");
    expect(inferTag("Vercel")).toBe("Cloud");
    expect(inferTag("MEGA")).toBe("Cloud");
    expect(inferTag("DigitalOcean")).toBe("Cloud");
    expect(inferTag("Porkbun")).toBe("Cloud");
    expect(inferTag("Spaceship")).toBe("Cloud");

    expect(inferTag("openai.com ")).toBe("AI");
    expect(inferTag("OpenAI")).toBe("AI");
    expect(inferTag("OpenRouter")).toBe("AI");
    expect(inferTag("deepseek.com")).toBe("AI");

    expect(inferTag("Binance")).toBe("Finance");
    expect(inferTag("HTX")).toBe("Finance");
    expect(inferTag("OKX")).toBe("Finance");
    expect(inferTag("Coinbase")).toBe("Finance");

    expect(inferTag("Discord")).toBe("Social");
    expect(inferTag("Instagram/Threads")).toBe("Social");
    expect(inferTag("Pixiv")).toBe("Social");
    expect(inferTag("TikTok")).toBe("Social");
    expect(inferTag("Twitter")).toBe("Social");
    expect(inferTag("V2EX")).toBe("Social");
    expect(inferTag("Reddit")).toBe("Social");

    expect(inferTag("Epic Games")).toBe("Game");
    expect(inferTag("Nexus Mods")).toBe("Game");
    expect(inferTag("Twitch")).toBe("Game");
    expect(inferTag("Steam")).toBe("Game");
    expect(inferTag("巴哈姆特")).toBe("Game");

    expect(inferTag("Google")).toBe("Personal");
    expect(inferTag("Firefox")).toBe("Personal");
    expect(inferTag("Fastmail")).toBe("Personal");
    expect(inferTag("Bitwarden")).toBe("Personal");
  });

  it("falls back to General for unknown or empty issuers", () => {
    expect(inferTag("My Custom Intranet")).toBe("General");
    expect(inferTag("   ")).toBe("General");
  });
});
