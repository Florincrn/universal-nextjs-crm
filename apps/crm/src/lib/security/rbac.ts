import type Database from "better-sqlite3";

export type SectionAccess = "none" | "read" | "write";

export type SectionKey = "analytics" | "funnels" | "leads" | "pages" | "collections" | "media";

export interface UserPermissions {
  sections: Record<SectionKey, SectionAccess>;
  canPublish: boolean;
  canManageUsers: boolean;
  canViewSecurityLogs: boolean;
  canManageSettings: boolean;
}

export type RolePreset = "admin" | "editor" | "analyst" | "viewer";

export const ROLE_PRESETS: Record<RolePreset, UserPermissions> = {
  admin: {
    sections: {
      analytics: "write",
      funnels: "write",
      leads: "write",
      pages: "write",
      collections: "write",
      media: "write",
    },
    canPublish: true,
    canManageUsers: true,
    canViewSecurityLogs: true,
    canManageSettings: true,
  },
  editor: {
    sections: {
      analytics: "read",
      funnels: "read",
      leads: "write",
      pages: "write",
      collections: "write",
      media: "write",
    },
    canPublish: true,
    canManageUsers: false,
    canViewSecurityLogs: false,
    canManageSettings: false,
  },
  analyst: {
    sections: {
      analytics: "write",
      funnels: "write",
      leads: "read",
      pages: "read",
      collections: "read",
      media: "read",
    },
    canPublish: false,
    canManageUsers: false,
    canViewSecurityLogs: false,
    canManageSettings: false,
  },
  viewer: {
    sections: {
      analytics: "read",
      funnels: "read",
      leads: "read",
      pages: "read",
      collections: "read",
      media: "read",
    },
    canPublish: false,
    canManageUsers: false,
    canViewSecurityLogs: false,
    canManageSettings: false,
  },
};

export function parsePermissions(json: string, fallbackPreset: string = "viewer"): UserPermissions {
  const base =
    ROLE_PRESETS[
      (fallbackPreset as RolePreset) in ROLE_PRESETS ? (fallbackPreset as RolePreset) : "viewer"
    ];
  try {
    const parsed = JSON.parse(json) as Partial<UserPermissions>;
    return {
      sections: {
        analytics: parsed.sections?.analytics ?? base.sections.analytics,
        funnels: parsed.sections?.funnels ?? base.sections.funnels,
        leads: parsed.sections?.leads ?? base.sections.leads,
        pages: parsed.sections?.pages ?? base.sections.pages,
        collections: parsed.sections?.collections ?? base.sections.collections,
        media: parsed.sections?.media ?? base.sections.media,
      },
      canPublish: Boolean(parsed.canPublish ?? base.canPublish),
      canManageUsers: Boolean(parsed.canManageUsers ?? base.canManageUsers),
      canViewSecurityLogs: Boolean(parsed.canViewSecurityLogs ?? base.canViewSecurityLogs),
      canManageSettings: Boolean(parsed.canManageSettings ?? base.canManageSettings),
    };
  } catch {
    return base;
  }
}

export function canAccessSection(
  perms: UserPermissions,
  section: SectionKey,
  required: "read" | "write",
): boolean {
  const level = perms.sections[section];
  if (required === "read") return level === "read" || level === "write";
  return level === "write";
}

/**
 * Counts active accounts that can manage users — enforced before deactivating
 * or removing `canManageUsers` so the CRM can never lock itself out.
 */
export function countActiveUserManagers(sqlite: Database.Database): number {
  const rows = sqlite
    .prepare(`SELECT role_preset, permissions_json FROM users WHERE is_active = 1`)
    .all() as Array<{ role_preset: string; permissions_json: string }>;

  let count = 0;
  for (const row of rows) {
    const perms = parsePermissions(row.permissions_json, row.role_preset);
    if (perms.canManageUsers) count++;
  }
  return count;
}
