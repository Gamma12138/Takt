export const DEFAULT_TAG_SUGGESTIONS = [
  "Dev",
  "Cloud",
  "AI",
  "Finance",
  "Social",
  "Game",
  "Work",
  "Personal",
] as const;

const KNOWN_BRAND_DOMAINS: Record<string, string> = {
  "binance.com": "Binance",
  "openai.com": "OpenAI",
  "chatgpt.com": "ChatGPT",
  "claude.ai": "Claude",
  "anthropic.com": "Anthropic",
  "openrouter.ai": "OpenRouter",
  "codeberg.org": "Codeberg",
  "github.com": "GitHub",
  "gitlab.com": "GitLab",
  "bitbucket.org": "Bitbucket",
  "jetbrains.com": "JetBrains",
  "cloudflare.com": "Cloudflare",
  "vercel.com": "Vercel",
  "mega.nz": "MEGA",
  "tailscale.com": "Tailscale",
  "htx.com": "HTX",
  "okx.com": "OKX",
  "bybit.com": "Bybit",
  "coinbase.com": "Coinbase",
  "kraken.com": "Kraken",
  "paypal.com": "PayPal",
  "stripe.com": "Stripe",
  "epicgames.com": "Epic Games",
  "steampowered.com": "Steam",
  "nexusmods.com": "Nexus Mods",
  "twitch.tv": "Twitch",
  "discord.com": "Discord",
  "twitter.com": "Twitter",
  "x.com": "X",
  "instagram.com": "Instagram",
  "tiktok.com": "TikTok",
  "pixiv.net": "Pixiv",
  "v2ex.com": "V2EX",
  "reddit.com": "Reddit",
  "google.com": "Google",
  "firefox.com": "Firefox",
  "mozilla.org": "Mozilla",
  "apple.com": "Apple",
  "microsoft.com": "Microsoft",
  "proton.me": "Proton",
  "amazon.com": "Amazon",
};

const TAG_RULES: ReadonlyArray<{ tag: string; pattern: RegExp }> = [
  {
    tag: "AI",
    pattern:
      /\b(openai|chatgpt|claude|anthropic|openrouter|gemini|perplexity|deepseek|huggingface|midjourney|poe|groq|mistral|cohere)\b/i,
  },
  {
    tag: "Dev",
    pattern:
      /\b(github|gitlab|codeberg|bitbucket|jetbrains|npm|pypi|crates|docker|linear|sentry|gitea|sourceforge|hackerrank|leetcode)\b/i,
  },
  {
    tag: "Cloud",
    pattern:
      /\b(cloudflare|vercel|aws|amazon\s*web|azure|gcp|digitalocean|hetzner|linode|vultr|netlify|fly\.io|supabase|heroku|oracle\s*cloud|tailscale|mega\.nz|mega|backblaze|dropbox|nextcloud|onedrive|pcloud|aliyun|tencent\s*cloud)\b/i,
  },
  {
    tag: "Finance",
    pattern:
      /\b(binance|okx|htx|huobi|bybit|coinbase|kraken|bitget|kucoin|paypal|stripe|wise|revolut|chase|amex|alipay|wechat\s*pay|interactive\s*brokers|schwab|fidelity|coinmarketcap)\b/i,
  },
  {
    tag: "Game",
    pattern:
      /\b(steam|epic\s*games|epicgames|nexus\s*mods|twitch|playstation|xbox|nintendo|ubisoft|ea\b|riot|blizzard|battle\.net|hoyoverse|mihoyo|roblox|itch\.io|gog)\b|巴哈姆特/i,
  },
  {
    tag: "Social",
    pattern:
      /\b(discord|twitter|x\.com|instagram|threads|tiktok|pixiv|v2ex|reddit|telegram|mastodon|bluesky|facebook|meta|linkedin|snapchat|pinterest|bilibili|weibo|zhihu|douban)\b/i,
  },
  {
    tag: "Work",
    pattern:
      /\b(slack|notion|figma|jira|confluence|atlassian|zoom|okta|duo|1password|bitwarden|proton\s*business)\b/i,
  },
  {
    tag: "Personal",
    pattern:
      /\b(google|gmail|apple|icloud|microsoft|outlook|firefox|mozilla|proton|fastmail|tuta|yahoo|amazon|ebay|taobao)\b/i,
  },
];

/** Normalize well-known domain-style issuer names (e.g. "www.epicgames.com") into clean brand names. */
export function normalizeIssuer(issuer: string): string {
  const trimmed = issuer.trim();
  if (!trimmed) return trimmed;
  const host = trimmed
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "");
  return KNOWN_BRAND_DOMAINS[host] ?? trimmed;
}

/** Infer a clean category tag from an issuer name when importing tokens without explicit tags. */
export function inferTag(issuer: string): string {
  const normalized = issuer.trim();
  if (!normalized) return "General";
  for (const rule of TAG_RULES) {
    if (rule.pattern.test(normalized)) {
      return rule.tag;
    }
  }
  return "General";
}
