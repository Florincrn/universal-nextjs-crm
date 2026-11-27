import type Database from "better-sqlite3";
import { decryptSecret } from "./crypto";
import { isValidDiscordWebhookUrl, isValidTelegramChatId, isValidTelegramToken } from "./url-guard";

export interface AlertPayload {
  event: string;
  severity: "info" | "warning" | "critical";
  title: string;
  summary: string;
  metadata?: Record<string, unknown>;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 4500): Promise<void> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    await fetch(url, { ...init, signal: ctrl.signal });
  } catch {
    // Non-blocking alert delivery: never break primary request flow
  } finally {
    clearTimeout(timer);
  }
}

async function sendDiscord(webhookUrl: string, payload: AlertPayload): Promise<void> {
  if (!isValidDiscordWebhookUrl(webhookUrl)) return;
  const color =
    payload.severity === "critical"
      ? 0xef4444
      : payload.severity === "warning"
        ? 0xf59e0b
        : 0x4f46e5;
  await fetchWithTimeout(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      embeds: [
        {
          title: payload.title,
          description: payload.summary,
          color,
          fields: payload.metadata
            ? Object.entries(payload.metadata)
                .slice(0, 6)
                .map(([name, value]) => ({
                  name,
                  value: String(value ?? "-").slice(0, 200),
                  inline: true,
                }))
            : [],
          timestamp: new Date().toISOString(),
        },
      ],
    }),
  });
}

async function sendTelegram(
  botToken: string,
  chatId: string,
  payload: AlertPayload,
): Promise<void> {
  if (!isValidTelegramToken(botToken) || !isValidTelegramChatId(chatId)) return;
  const text = `[${payload.severity.toUpperCase()}] ${payload.title}\n${payload.summary}`;
  await fetchWithTimeout(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
}

async function sendResendEmail(
  apiKey: string,
  from: string,
  to: string,
  payload: AlertPayload,
): Promise<void> {
  await fetchWithTimeout("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: `[CRNWeb CRM · ${payload.severity.toUpperCase()}] ${payload.title}`,
      text: `${payload.summary}\n\nEvent: ${payload.event}\nTimestamp: ${new Date().toISOString()}`,
    }),
  });
}

export async function dispatchAlerts(
  sqlite: Database.Database,
  payload: AlertPayload,
): Promise<void> {
  const promises: Promise<void>[] = [];

  // 1. DB-configured encrypted channels
  const channels = sqlite
    .prepare(`SELECT type, config_enc, events_json FROM alert_channels WHERE enabled = 1`)
    .all() as Array<{ type: string; config_enc: string; events_json: string }>;

  for (const ch of channels) {
    try {
      const subscribed = JSON.parse(ch.events_json) as string[];
      const match =
        subscribed.includes("*") ||
        subscribed.includes(payload.event) ||
        (payload.severity === "critical" && subscribed.includes("security.critical"));
      if (!match) continue;

      const cfg = JSON.parse(decryptSecret(ch.config_enc)) as Record<string, string>;
      if (ch.type === "discord" && cfg.webhookUrl) {
        promises.push(sendDiscord(cfg.webhookUrl, payload));
      } else if (ch.type === "telegram" && cfg.botToken && cfg.chatId) {
        promises.push(sendTelegram(cfg.botToken, cfg.chatId, payload));
      } else if (ch.type === "email" && cfg.apiKey && cfg.from && cfg.to) {
        promises.push(sendResendEmail(cfg.apiKey, cfg.from, cfg.to, payload));
      }
    } catch {
      // Ignore malformed channel configs
    }
  }

  // 2. Environment fallback channels for critical alerts & new leads
  const shouldNotifyEnv =
    payload.severity === "critical" ||
    payload.event === "auth.lockout" ||
    payload.event === "lead.created";

  if (shouldNotifyEnv) {
    if (process.env.ALERT_DISCORD_WEBHOOK_URL) {
      promises.push(sendDiscord(process.env.ALERT_DISCORD_WEBHOOK_URL, payload));
    }
    if (process.env.ALERT_TELEGRAM_BOT_TOKEN && process.env.ALERT_TELEGRAM_CHAT_ID) {
      promises.push(
        sendTelegram(
          process.env.ALERT_TELEGRAM_BOT_TOKEN,
          process.env.ALERT_TELEGRAM_CHAT_ID,
          payload,
        ),
      );
    }
    if (process.env.RESEND_API_KEY && process.env.ALERT_EMAIL_FROM && process.env.ALERT_EMAIL_TO) {
      promises.push(
        sendResendEmail(
          process.env.RESEND_API_KEY,
          process.env.ALERT_EMAIL_FROM,
          process.env.ALERT_EMAIL_TO,
          payload,
        ),
      );
    }
  }

  if (promises.length > 0) {
    await Promise.allSettled(promises);
  }
}
