// Built-in crawler User-Agent presets for live bot simulation (`--as <bot>`).
// Helps catch Cloudflare/WAF blocks or bot-specific HTML differences on live URLs.

export type BotPreset = {
  /** Canonical short name used in CLI (`--as linkedin`). */
  id: string;
  /** Human-readable bot label for messages. */
  label: string;
  /** Primary crawler token matched in robots.txt and X-Robots-Tag. */
  token: string;
  /** HTTP User-Agent string sent on live requests. */
  userAgent: string;
  /** Accepted case-insensitive aliases. */
  aliases: readonly string[];
};

export type ResolvedBot = {
  id: string;
  label: string;
  token: string;
  userAgent: string;
};

export const BOT_PRESETS: readonly BotPreset[] = [
  {
    id: "linkedin",
    label: "LinkedInBot",
    token: "LinkedInBot",
    userAgent: "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
    aliases: ["linkedin", "linkedinbot"],
  },
  {
    id: "facebook",
    label: "facebookexternalhit",
    token: "facebookexternalhit",
    userAgent: "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    aliases: ["facebook", "meta", "facebookexternalhit"],
  },
  {
    id: "x",
    label: "Twitterbot",
    token: "Twitterbot",
    userAgent: "Twitterbot/1.0",
    aliases: ["x", "twitter", "twitterbot"],
  },
  {
    id: "slack",
    label: "Slackbot-LinkExpanding",
    token: "Slackbot-LinkExpanding",
    userAgent: "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    aliases: ["slack", "slackbot", "slackbot-linkexpanding"],
  },
  {
    id: "discord",
    label: "Discordbot",
    token: "Discordbot",
    userAgent: "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
    aliases: ["discord", "discordbot"],
  },
  {
    id: "whatsapp",
    label: "WhatsApp",
    token: "WhatsApp",
    userAgent: "WhatsApp/2.23.20.0",
    aliases: ["whatsapp"],
  },
  {
    id: "telegram",
    label: "TelegramBot",
    token: "TelegramBot",
    userAgent: "TelegramBot (like TwitterBot)",
    aliases: ["telegram", "telegrambot"],
  },
  {
    id: "bluesky",
    label: "Bluesky",
    token: "Bluesky",
    userAgent: "Bluesky Cardyb/1.1",
    aliases: ["bluesky", "bsky", "cardyb"],
  },
  {
    id: "google",
    label: "Googlebot",
    token: "Googlebot",
    userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    aliases: ["google", "googlebot"],
  },
  {
    id: "bing",
    label: "Bingbot",
    token: "Bingbot",
    userAgent: "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bot.htm)",
    aliases: ["bing", "bingbot"],
  },
  {
    id: "openai",
    label: "OAI-SearchBot",
    token: "OAI-SearchBot",
    userAgent: "Mozilla/5.0 (compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)",
    aliases: ["openai", "chatgpt", "oai-searchbot"],
  },
  {
    id: "claude",
    label: "Claude-SearchBot",
    token: "Claude-SearchBot",
    userAgent: "Mozilla/5.0 (compatible; Claude-SearchBot/1.0; +https://www.anthropic.com)",
    aliases: ["claude", "anthropic", "claude-searchbot"],
  },
  {
    id: "perplexity",
    label: "PerplexityBot",
    token: "PerplexityBot",
    userAgent: "Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
    aliases: ["perplexity", "perplexitybot"],
  },
];

const ALIAS_MAP = new Map<string, BotPreset>();
for (const preset of BOT_PRESETS) {
  for (const alias of preset.aliases) {
    ALIAS_MAP.set(alias, preset);
  }
}

/** Resolve a bot preset name (e.g. "linkedin") or full User-Agent string (e.g. "CustomBot/1.0"). */
export function resolveBotUserAgent(input: string): ResolvedBot {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error(
      `--as requires a bot name (${BOT_PRESETS.map((b) => b.id).join(", ")}) or a User-Agent string.`,
    );
  }
  if (/[\r\n\0]/.test(trimmed)) {
    throw new Error("Custom --as User-Agent must not contain newline or null characters.");
  }
  const preset = ALIAS_MAP.get(trimmed.toLowerCase());
  if (preset) {
    return {
      id: preset.id,
      label: preset.label,
      token: preset.token,
      userAgent: preset.userAgent,
    };
  }
  if (trimmed.includes("/") || /\s/.test(trimmed)) {
    const token = trimmed.split(/[\s/]/)[0] || trimmed;
    return { id: "custom", label: trimmed, token, userAgent: trimmed };
  }
  throw new Error(
    `Unknown bot "${trimmed}". Use one of: ${BOT_PRESETS.map((b) => b.id).join(", ")} (or a full User-Agent string like "CustomBot/1.0").`,
  );
}

/** Resolve the effective User-Agent for an audit, falling back to `shipcard/<version>`. */
export function resolveUserAgent(
  as: string | undefined,
  version: string,
): { userAgent: string; bot: ResolvedBot | null } {
  if (!as) return { userAgent: `shipcard/${version}`, bot: null };
  const bot = resolveBotUserAgent(as);
  return { userAgent: bot.userAgent, bot };
}

/** Format an HTTP error status with bot-blocking context when simulating a crawler. */
export function formatBotHttpError(status: number, url: string, bot: ResolvedBot | null): string {
  if (!bot) return `HTTP ${status} when fetching ${url}`;
  if (status === 401 || status === 403 || status === 429) {
    return `HTTP ${status} when fetching ${url} as ${bot.label} (likely blocked by WAF, Cloudflare, or bot protection)`;
  }
  return `HTTP ${status} when fetching ${url} as ${bot.label}`;
}
