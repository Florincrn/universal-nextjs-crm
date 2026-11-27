const DISCORD_WEBHOOK_RE =
  /^https:\/\/(?:(?:ptb|canary)\.)?(?:discord\.com|discordapp\.com)\/api\/webhooks\/\d{17,22}\/[A-Za-z0-9_-]{40,128}$/;

const TELEGRAM_TOKEN_RE = /^\d{6,15}:[A-Za-z0-9_-]{25,80}$/;
const TELEGRAM_CHAT_ID_RE = /^-?\d{5,20}$/;

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^0\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^\[?::1\]?$/,
  /^\[?fe80:/i,
  /^\[?fc/i,
  /^\[?fd/i,
  /\.local$/i,
  /\.internal$/i,
];

export function isValidDiscordWebhookUrl(url: string): boolean {
  return DISCORD_WEBHOOK_RE.test(url.trim());
}

export function isValidTelegramToken(token: string): boolean {
  return TELEGRAM_TOKEN_RE.test(token.trim());
}

export function isValidTelegramChatId(chatId: string): boolean {
  return TELEGRAM_CHAT_ID_RE.test(chatId.trim());
}

/**
 * Validates outbound webhook URLs (e.g. Next.js revalidate endpoint) against SSRF:
 * requires https:// in production and blocks loopback, link-local (169.254.169.254),
 * and RFC1918 private addresses in production.
 */
export function isSafeOutboundWebhookUrl(
  rawUrl: string,
  allowLocalInDev = process.env.NODE_ENV !== "production",
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }

  if (parsed.username || parsed.password) return false;

  const isHttps = parsed.protocol === "https:";
  const isHttp = parsed.protocol === "http:";
  if (!isHttps && !(allowLocalInDev && isHttp)) return false;

  const host = parsed.hostname.toLowerCase();
  const isPrivate = PRIVATE_HOST_PATTERNS.some((re) => re.test(host));
  if (isPrivate && !allowLocalInDev) return false;

  return true;
}
