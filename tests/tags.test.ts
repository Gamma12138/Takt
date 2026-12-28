import { describe, expect, it } from "vitest";
import { inferTag, normalizeIssuer } from "../src/core/tags";

describe("normalizeIssuer", () => {
  it("shortens well-known domain-style issuers into clean brand names", () => {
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
  });

  it("preserves non-domain and unknown issuers", () => {
    expect(normalizeIssuer("JetBrains Account")).toBe("JetBrains Account");
    expect(normalizeIssuer("巴哈姆特")).toBe("巴哈姆特");
    expect(normalizeIssuer("internal.example.org")).toBe("internal.example.org");
  });
});

describe("inferTag", () => {
  it("classifies common issuers into appropriate categories", () => {
    expect(inferTag("GitHub")).toBe("Dev");
    expect(inferTag("GitLab")).toBe("Dev");
    expect(inferTag("Codeberg")).toBe("Dev");
    expect(inferTag("JetBrains Account")).toBe("Dev");

    expect(inferTag("Cloudflare")).toBe("Cloud");
    expect(inferTag("Vercel")).toBe("Cloud");
    expect(inferTag("MEGA")).toBe("Cloud");

    expect(inferTag("openai.com ")).toBe("AI");
    expect(inferTag("OpenAI")).toBe("AI");
    expect(inferTag("OpenRouter")).toBe("AI");

    expect(inferTag("Binance")).toBe("Finance");
    expect(inferTag("HTX")).toBe("Finance");
    expect(inferTag("OKX")).toBe("Finance");

    expect(inferTag("Discord")).toBe("Social");
    expect(inferTag("Instagram/Threads")).toBe("Social");
    expect(inferTag("Pixiv")).toBe("Social");
    expect(inferTag("TikTok")).toBe("Social");
    expect(inferTag("Twitter")).toBe("Social");
    expect(inferTag("V2EX")).toBe("Social");

    expect(inferTag("Epic Games")).toBe("Game");
    expect(inferTag("Nexus Mods")).toBe("Game");
    expect(inferTag("Twitch")).toBe("Game");
    expect(inferTag("巴哈姆特")).toBe("Game");

    expect(inferTag("Google")).toBe("Personal");
    expect(inferTag("Firefox")).toBe("Personal");
  });

  it("falls back to General for unknown or empty issuers", () => {
    expect(inferTag("My Custom Intranet")).toBe("General");
    expect(inferTag("   ")).toBe("General");
  });
});
