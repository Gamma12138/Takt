import { DIRECTORY_ENTRIES, DIRECTORY_TAG_MAP } from "./directory.data";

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

interface ServiceMeta {
  brand: string;
  tag: string;
}

/**
 * Curated overrides & modern/regional services missing or miscategorized in 2fa.directory.
 * Takes priority over the generated 2fa.directory table.
 */
const CURATED_DOMAIN_MAP: Record<string, ServiceMeta> = {
  // AI
  "openai.com": { brand: "OpenAI", tag: "AI" },
  "chatgpt.com": { brand: "ChatGPT", tag: "AI" },
  "claude.ai": { brand: "Claude", tag: "AI" },
  "anthropic.com": { brand: "Anthropic", tag: "AI" },
  "openrouter.ai": { brand: "OpenRouter", tag: "AI" },
  "deepseek.com": { brand: "DeepSeek", tag: "AI" },
  "huggingface.co": { brand: "Hugging Face", tag: "AI" },
  "perplexity.ai": { brand: "Perplexity", tag: "AI" },
  "kimi.com": { brand: "Kimi", tag: "AI" },
  "moonshot.cn": { brand: "Kimi", tag: "AI" },
  "minimax.io": { brand: "MiniMax", tag: "AI" },
  "bigmodel.cn": { brand: "智谱清言", tag: "AI" },
  "groq.com": { brand: "Groq", tag: "AI" },
  "mistral.ai": { brand: "Mistral", tag: "AI" },
  "midjourney.com": { brand: "Midjourney", tag: "AI" },
  "poe.com": { brand: "Poe", tag: "AI" },
  "x.ai": { brand: "xAI", tag: "AI" },

  // Dev
  "github.com": { brand: "GitHub", tag: "Dev" },
  "gitlab.com": { brand: "GitLab", tag: "Dev" },
  "codeberg.org": { brand: "Codeberg", tag: "Dev" },
  "gitee.com": { brand: "Gitee", tag: "Dev" },
  "bitbucket.org": { brand: "Bitbucket", tag: "Dev" },
  "jetbrains.com": { brand: "JetBrains", tag: "Dev" },
  "npmjs.com": { brand: "npm", tag: "Dev" },
  "pypi.org": { brand: "PyPI", tag: "Dev" },
  "docker.com": { brand: "Docker", tag: "Dev" },
  "archlinux.org": { brand: "Arch Linux", tag: "Dev" },
  "fedoraproject.org": { brand: "Fedora", tag: "Dev" },
  "leetcode.com": { brand: "LeetCode", tag: "Dev" },
  "leetcode.cn": { brand: "力扣", tag: "Dev" },
  "codeforces.com": { brand: "Codeforces", tag: "Dev" },
  "codewars.com": { brand: "Codewars", tag: "Dev" },
  "codepen.io": { brand: "CodePen", tag: "Dev" },
  "stackoverflow.com": { brand: "Stack Overflow", tag: "Dev" },
  "getpostman.com": { brand: "Postman", tag: "Dev" },
  "juejin.cn": { brand: "稀土掘金", tag: "Dev" },
  "52pojie.cn": { brand: "吾爱破解", tag: "Dev" },

  // Cloud / Storage / Infra
  "cloudflare.com": { brand: "Cloudflare", tag: "Cloud" },
  "vercel.com": { brand: "Vercel", tag: "Cloud" },
  "netlify.com": { brand: "Netlify", tag: "Cloud" },
  "fly.io": { brand: "Fly.io", tag: "Cloud" },
  "supabase.com": { brand: "Supabase", tag: "Cloud" },
  "tailscale.com": { brand: "Tailscale", tag: "Cloud" },
  "mega.nz": { brand: "MEGA", tag: "Cloud" },
  "aliyun.com": { brand: "阿里云", tag: "Cloud" },
  "huaweicloud.com": { brand: "华为云", tag: "Cloud" },
  "cloud.tencent.com": { brand: "腾讯云", tag: "Cloud" },
  "oracle.com": { brand: "Oracle Cloud", tag: "Cloud" },
  "vultr.com": { brand: "Vultr", tag: "Cloud" },
  "spaceship.com": { brand: "Spaceship", tag: "Cloud" },
  "123pan.com": { brand: "123云盘", tag: "Cloud" },
  "pikpak.com": { brand: "PikPak", tag: "Cloud" },
  "mypikpak.com": { brand: "PikPak", tag: "Cloud" },
  "ctfile.com": { brand: "城通网盘", tag: "Cloud" },

  // Finance
  "binance.com": { brand: "Binance", tag: "Finance" },
  "okx.com": { brand: "OKX", tag: "Finance" },
  "htx.com": { brand: "HTX", tag: "Finance" },
  "bybit.com": { brand: "Bybit", tag: "Finance" },
  "coinbase.com": { brand: "Coinbase", tag: "Finance" },
  "kraken.com": { brand: "Kraken", tag: "Finance" },
  "bitget.com": { brand: "Bitget", tag: "Finance" },
  "paypal.com": { brand: "PayPal", tag: "Finance" },
  "stripe.com": { brand: "Stripe", tag: "Finance" },
  "airwallex.com": { brand: "Airwallex", tag: "Finance" },

  // Game
  "epicgames.com": { brand: "Epic Games", tag: "Game" },
  "steampowered.com": { brand: "Steam", tag: "Game" },
  "steamcommunity.com": { brand: "Steam", tag: "Game" },
  "nexusmods.com": { brand: "Nexus Mods", tag: "Game" },
  "modrinth.com": { brand: "Modrinth", tag: "Game" },
  "twitch.tv": { brand: "Twitch", tag: "Game" },
  "battle.net": { brand: "Battle.net", tag: "Game" },
  "riotgames.com": { brand: "Riot Games", tag: "Game" },
  "ubisoft.com": { brand: "Ubisoft", tag: "Game" },
  "nintendo.com": { brand: "Nintendo", tag: "Game" },
  "capcom.com": { brand: "Capcom", tag: "Game" },
  "gamer.com.tw": { brand: "巴哈姆特", tag: "Game" },
  "nga.cn": { brand: "NGA", tag: "Game" },
  "ngabbs.com": { brand: "NGA", tag: "Game" },

  // Social / Content
  "discord.com": { brand: "Discord", tag: "Social" },
  "twitter.com": { brand: "Twitter", tag: "Social" },
  "x.com": { brand: "X", tag: "Social" },
  "instagram.com": { brand: "Instagram", tag: "Social" },
  "threads.net": { brand: "Threads", tag: "Social" },
  "tiktok.com": { brand: "TikTok", tag: "Social" },
  "douyin.com": { brand: "抖音", tag: "Social" },
  "pixiv.net": { brand: "Pixiv", tag: "Social" },
  "v2ex.com": { brand: "V2EX", tag: "Social" },
  "reddit.com": { brand: "Reddit", tag: "Social" },
  "bilibili.com": { brand: "Bilibili", tag: "Social" },
  "acfun.cn": { brand: "AcFun", tag: "Social" },
  "weibo.com": { brand: "微博", tag: "Social" },
  "zhihu.com": { brand: "知乎", tag: "Social" },
  "mastodon.social": { brand: "Mastodon", tag: "Social" },
  "afdian.com": { brand: "爱发电", tag: "Social" },
  "patreon.com": { brand: "Patreon", tag: "Social" },
  "spotify.com": { brand: "Spotify", tag: "Social" },
  "music.163.com": { brand: "网易云音乐", tag: "Social" },

  // Work / Productivity
  "notion.so": { brand: "Notion", tag: "Work" },
  "figma.com": { brand: "Figma", tag: "Work" },
  "slack.com": { brand: "Slack", tag: "Work" },
  "yuque.com": { brand: "语雀", tag: "Work" },
  "flomoapp.com": { brand: "flomo", tag: "Work" },
  "xmind.cn": { brand: "XMind", tag: "Work" },

  // Personal / Identity / Mail
  "google.com": { brand: "Google", tag: "Personal" },
  "apple.com": { brand: "Apple", tag: "Personal" },
  "microsoft.com": { brand: "Microsoft", tag: "Personal" },
  "live.com": { brand: "Microsoft", tag: "Personal" },
  "firefox.com": { brand: "Firefox", tag: "Personal" },
  "mozilla.org": { brand: "Mozilla", tag: "Personal" },
  "proton.me": { brand: "Proton", tag: "Personal" },
  "bitwarden.com": { brand: "Bitwarden", tag: "Personal" },
  "1password.com": { brand: "1Password", tag: "Personal" },
  "amazon.com": { brand: "Amazon", tag: "Personal" },
  "taobao.com": { brand: "淘宝", tag: "Personal" },
  "baidu.com": { brand: "百度", tag: "Personal" },
  "12306.cn": { brand: "12306", tag: "Personal" },
  "giffgaff.com": { brand: "giffgaff", tag: "Personal" },
};

const TAG_RULES: ReadonlyArray<{ tag: string; pattern: RegExp }> = [
  {
    tag: "AI",
    pattern:
      /\b(openai|chatgpt|claude|anthropic|openrouter|gemini|perplexity|deepseek|huggingface|hugging face|midjourney|poe|groq|mistral|cohere|kimi|minimax)\b|智谱/i,
  },
  {
    tag: "Dev",
    pattern:
      /\b(github|gitlab|codeberg|gitee|bitbucket|jetbrains|npm|pypi|crates|docker|linear|sentry|gitea|sourceforge|hackerrank|leetcode|codeforces|codewars|postman|fedora|arch linux)\b|力扣|掘金|吾爱破解/i,
  },
  {
    tag: "Cloud",
    pattern:
      /\b(cloudflare|vercel|aws|amazon\s*web|azure|gcp|digitalocean|hetzner|linode|vultr|netlify|fly\.io|supabase|heroku|oracle\s*cloud|tailscale|mega\.nz|mega|backblaze|dropbox|nextcloud|onedrive|pcloud|spaceship|pikpak|synology)\b|阿里云|腾讯云|华为云|网盘|云盘/i,
  },
  {
    tag: "Finance",
    pattern:
      /\b(binance|okx|htx|huobi|bybit|coinbase|kraken|bitget|kucoin|paypal|stripe|wise|revolut|chase|amex|alipay|wechat\s*pay|interactive\s*brokers|schwab|fidelity|airwallex)\b/i,
  },
  {
    tag: "Game",
    pattern:
      /\b(steam|epic\s*games|epicgames|nexus\s*mods|modrinth|twitch|playstation|xbox|nintendo|ubisoft|ea\b|riot|blizzard|battle\.net|hoyoverse|mihoyo|roblox|itch\.io|gog|capcom|nga)\b|巴哈姆特|老男人/i,
  },
  {
    tag: "Social",
    pattern:
      /\b(discord|twitter|x\.com|instagram|threads|tiktok|pixiv|v2ex|reddit|telegram|mastodon|bluesky|facebook|meta|linkedin|snapchat|pinterest|bilibili|acfun|weibo|zhihu|douban|spotify|patreon)\b|抖音|微博|知乎|哔哩哔哩|爱发电|网易云/i,
  },
  {
    tag: "Work",
    pattern:
      /\b(slack|notion|figma|jira|confluence|atlassian|zoom|okta|duo|xmind|flomo)\b|语雀/i,
  },
  {
    tag: "Personal",
    pattern:
      /\b(google|gmail|apple|icloud|microsoft|outlook|firefox|mozilla|proton|fastmail|tuta|yahoo|amazon|ebay|taobao|bitwarden|1password|vaultwarden|giffgaff|12306)\b|淘宝|百度|学信网/i,
  },
];

let domainIndex: Map<string, ServiceMeta> | null = null;
let brandIndex: Map<string, ServiceMeta> | null = null;

function ensureIndexes(): { domains: Map<string, ServiceMeta>; brands: Map<string, ServiceMeta> } {
  if (domainIndex && brandIndex) {
    return { domains: domainIndex, brands: brandIndex };
  }
  const domains = new Map<string, ServiceMeta>();
  const brands = new Map<string, ServiceMeta>();

  // 1. Load 2fa.directory baseline (1,654 domains)
  for (const [dom, brand, code] of DIRECTORY_ENTRIES) {
    const meta: ServiceMeta = { brand, tag: DIRECTORY_TAG_MAP[code] };
    domains.set(dom, meta);
    const brandKey = brand.toLowerCase();
    if (!brands.has(brandKey)) {
      brands.set(brandKey, meta);
    }
  }

  // 2. Apply curated overrides on top
  for (const [dom, meta] of Object.entries(CURATED_DOMAIN_MAP)) {
    domains.set(dom, meta);
    brands.set(meta.brand.toLowerCase(), meta);
  }

  domainIndex = domains;
  brandIndex = brands;
  return { domains, brands };
}

function extractHost(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.includes(" ")) return null;
  const host = trimmed
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "");
  return host.includes(".") ? host : null;
}

function lookupByHost(host: string, domains: Map<string, ServiceMeta>): ServiceMeta | null {
  const exact = domains.get(host);
  if (exact) return exact;
  // Walk parent domain suffixes so subdomains (e.g. dash.cloudflare.com, users.nexusmods.com) match
  const parts = host.split(".");
  for (let i = 1; i <= parts.length - 2; i++) {
    const candidate = parts.slice(i).join(".");
    const found = domains.get(candidate);
    if (found) return found;
  }
  return null;
}

/**
 * Normalize well-known domain-style issuer names (including subdomains like
 * "dash.cloudflare.com" or "www.epicgames.com") into canonical brand names
 * backed by 2fa.directory + curated overrides.
 */
export function normalizeIssuer(issuer: string): string {
  const trimmed = issuer.trim();
  if (!trimmed) return trimmed;
  const host = extractHost(trimmed);
  if (!host) return trimmed;
  const { domains } = ensureIndexes();
  return lookupByHost(host, domains)?.brand ?? trimmed;
}

/**
 * Infer a clean category tag from an issuer name or domain using curated rules,
 * the offline 2fa.directory TOTP catalog, and keyword fallbacks.
 */
export function inferTag(issuer: string): string {
  const normalized = issuer.trim();
  if (!normalized) return "General";

  const { domains, brands } = ensureIndexes();

  // 1. Domain / subdomain match (curated + 2fa.directory)
  const host = extractHost(normalized);
  if (host) {
    const byDom = lookupByHost(host, domains);
    if (byDom) return byDom.tag;
  }

  // 2. Exact brand name match (curated + 2fa.directory)
  const byBrand = brands.get(normalized.toLowerCase());
  if (byBrand) return byBrand.tag;

  // 3. Keyword fallback for compound names like "JetBrains Account" or "AWS Root"
  for (const rule of TAG_RULES) {
    if (rule.pattern.test(normalized)) {
      return rule.tag;
    }
  }
  return "General";
}
