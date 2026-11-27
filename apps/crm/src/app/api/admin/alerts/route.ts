import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { requireApiAuth } from "@/lib/security/auth";
import { encryptSecret, randomId } from "@/lib/security/crypto";
import { writeSecurityLog } from "@/lib/security/audit";
import { getClientIp } from "@/lib/security/rate-limit";
import {
  isValidDiscordWebhookUrl,
  isValidTelegramChatId,
  isValidTelegramToken,
} from "@/lib/security/url-guard";

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => p.canManageSettings,
  });
  if ("error" in auth) return auth.error;

  const { sqlite } = getDb();
  const rows = sqlite
    .prepare(
      `SELECT id, type, name, events_json AS eventsJson, enabled, created_at AS createdAt
       FROM alert_channels ORDER BY created_at DESC`,
    )
    .all() as Array<{
    id: string;
    type: string;
    name: string;
    eventsJson: string;
    enabled: number;
    createdAt: number;
  }>;

  return NextResponse.json({
    channels: rows.map((r) => ({
      id: r.id,
      type: r.type,
      name: r.name,
      events: JSON.parse(r.eventsJson) as string[],
      enabled: Boolean(r.enabled),
      createdAt: r.createdAt,
    })),
  });
}

const EventsSchema = z.array(z.string().trim().min(1).max(80)).min(1).max(30);

const CreateAlertSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("discord"),
    name: z.string().trim().min(2).max(60),
    config: z.object({
      webhookUrl: z
        .string()
        .trim()
        .refine(isValidDiscordWebhookUrl, "Invalid Discord webhook URL."),
    }),
    events: EventsSchema,
  }),
  z.object({
    type: z.literal("telegram"),
    name: z.string().trim().min(2).max(60),
    config: z.object({
      botToken: z.string().trim().refine(isValidTelegramToken, "Invalid Telegram bot token."),
      chatId: z.string().trim().refine(isValidTelegramChatId, "Invalid Telegram chat ID."),
    }),
    events: EventsSchema,
  }),
  z.object({
    type: z.literal("email"),
    name: z.string().trim().min(2).max(60),
    config: z.object({
      apiKey: z.string().trim().min(10).max(200),
      from: z.string().trim().email("Invalid sender email address."),
      to: z.string().trim().email("Invalid recipient email address."),
    }),
    events: EventsSchema,
  }),
]);

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => p.canManageSettings,
  });
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = CreateAlertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid alert configuration." },
      { status: 400 },
    );
  }

  const { sqlite } = getDb();
  const id = randomId("alt");
  const now = Date.now();

  sqlite
    .prepare(
      `INSERT INTO alert_channels (id, type, name, config_enc, events_json, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
    )
    .run(
      id,
      parsed.data.type,
      parsed.data.name,
      encryptSecret(JSON.stringify(parsed.data.config)),
      JSON.stringify(parsed.data.events),
      now,
      now,
    );

  writeSecurityLog({
    severity: "info",
    category: "security",
    action: "security.alert_channel.created",
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    ipAddress: getClientIp(req.headers),
    resourceType: "alert_channel",
    resourceId: id,
    metadata: { type: parsed.data.type, name: parsed.data.name },
  });

  return NextResponse.json({ ok: true, id });
}

export async function DELETE(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => p.canManageSettings,
  });
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "Missing id." }, { status: 400 });

  const { sqlite } = getDb();
  const info = sqlite.prepare(`DELETE FROM alert_channels WHERE id = ?`).run(id);
  if (info.changes === 0) {
    return NextResponse.json({ error: "Alert channel not found." }, { status: 404 });
  }

  writeSecurityLog({
    severity: "warning",
    category: "security",
    action: "security.alert_channel.deleted",
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    ipAddress: getClientIp(req.headers),
    resourceType: "alert_channel",
    resourceId: id,
  });

  return NextResponse.json({ ok: true });
}
