"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Briefcase,
  ChartLineUp,
  CheckCircle,
  CloudArrowUp,
  FileText,
  Funnel,
  GearSix,
  House,
  Images,
  List,
  Question,
  ShieldCheck,
  SidebarSimple,
  SignOut,
  Stack,
  Tray,
  UsersThree,
  X,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export interface NavCollectionItem {
  slug: string;
  label: string;
  icon?: string;
}

interface AppShellProps {
  brand: {
    name: string;
    domain: string;
    logoText: string;
    logoUrl?: string;
  };
  user: {
    name: string;
    email: string;
    rolePreset: string;
  };
  collections: NavCollectionItem[];
  counts: {
    pendingDrafts: number;
    newLeads: number;
    publishedVersion: number;
  };
  children: React.ReactNode;
}

function CollectionIcon({ name, active }: { name?: string; active: boolean }) {
  const weight = active ? "fill" : "regular";
  switch (name) {
    case "Briefcase":
      return <Briefcase size={19} weight={weight} />;
    case "UsersThree":
      return <UsersThree size={19} weight={weight} />;
    case "Question":
      return <Question size={19} weight={weight} />;
    default:
      return <Stack size={19} weight={weight} />;
  }
}

export function AppShell({ brand, user, collections, counts, children }: AppShellProps) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);

  React.useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  async function onLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }

  const initials = user.name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  const navGroups = [
    {
      label: "Activity",
      items: [
        {
          href: "/",
          label: "Overview",
          icon: (active: boolean) => <House size={19} weight={active ? "fill" : "regular"} />,
        },
        {
          href: "/funnels",
          label: "Funnels",
          icon: (active: boolean) => <Funnel size={19} weight={active ? "fill" : "regular"} />,
        },
        {
          href: "/analytics",
          label: "Analytics",
          icon: (active: boolean) => <ChartLineUp size={19} weight={active ? "fill" : "regular"} />,
        },
        {
          href: "/leads",
          label: "Leads & Inbox",
          badge: counts.newLeads > 0 ? counts.newLeads : undefined,
          icon: (active: boolean) => <Tray size={19} weight={active ? "fill" : "regular"} />,
        },
      ],
    },
    {
      label: "Your Website",
      items: [
        {
          href: "/content/pages",
          label: "Pages & Copy",
          icon: (active: boolean) => <FileText size={19} weight={active ? "fill" : "regular"} />,
        },
        ...collections.map((c) => ({
          href: `/content/collections/${c.slug}`,
          label: c.label,
          icon: (active: boolean) => <CollectionIcon name={c.icon} active={active} />,
        })),
        {
          href: "/media",
          label: "Media Library",
          icon: (active: boolean) => <Images size={19} weight={active ? "fill" : "regular"} />,
        },
        {
          href: "/publish",
          label: "Publish",
          badge: counts.pendingDrafts > 0 ? counts.pendingDrafts : undefined,
          icon: (active: boolean) => (
            <CloudArrowUp size={19} weight={active ? "fill" : "regular"} />
          ),
        },
      ],
    },
    {
      label: "Administration",
      items: [
        {
          href: "/security/logs",
          label: "Activity Log",
          icon: (active: boolean) => <ShieldCheck size={19} weight={active ? "fill" : "regular"} />,
        },
        {
          href: "/security/accounts",
          label: "Team & Access",
          icon: (active: boolean) => <UsersThree size={19} weight={active ? "fill" : "regular"} />,
        },
        {
          href: "/settings",
          label: "Settings",
          icon: (active: boolean) => <GearSix size={19} weight={active ? "fill" : "regular"} />,
        },
      ],
    },
  ];

  const currentTitle = React.useMemo(() => {
    for (const g of navGroups) {
      for (const item of g.items) {
        if (isActive(item.href)) return item.label;
      }
    }
    return "Overview";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, collections]);

  const publishCtaLabel =
    counts.pendingDrafts === 1 ? "Publish 1 change" : `Publish ${counts.pendingDrafts} changes`;

  const sidebarContent = (isCompact: boolean) => (
    <div className="flex h-full flex-col bg-sidebar">
      <div
        className={cn(
          "flex h-16 items-center border-b border-border px-4",
          isCompact ? "justify-center px-2" : "justify-between",
        )}
      >
        <Link href="/" className="flex items-center gap-3 min-w-0">
          {brand.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={brand.logoUrl}
              alt={brand.name}
              className="h-9 w-9 shrink-0 rounded-none bg-canvas p-1 border border-border object-contain"
            />
          ) : (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-none bg-[var(--brand-accent)] font-heading text-xs font-bold text-[#F4F5F6]">
              {brand.logoText.slice(0, 3).toUpperCase()}
            </div>
          )}
          {!isCompact ? (
            <div className="min-w-0">
              <div className="truncate font-heading text-[15px] font-bold text-ink leading-tight">
                {brand.name}
              </div>
              <div className="truncate text-[12.5px] font-light text-muted">{brand.domain}</div>
            </div>
          ) : null}
        </Link>
        {!isCompact ? (
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
            className="hidden lg:inline-flex h-8 w-8 items-center justify-center rounded-none text-muted hover:bg-subtle hover:text-ink transition-colors cursor-pointer"
          >
            <SidebarSimple size={18} />
          </button>
        ) : null}
      </div>

      <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
        {navGroups.map((group) => (
          <div key={group.label}>
            {!isCompact ? (
              <div className="mb-1.5 px-3 text-[12.5px] font-medium text-muted">{group.label}</div>
            ) : (
              <div className="mx-3 mb-2 border-t border-border" />
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActive(item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      title={isCompact ? item.label : undefined}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "group flex min-h-[44px] lg:min-h-[42px] items-center gap-3 rounded-none px-3 py-2 text-[14.5px] transition-colors duration-150",
                        isCompact && "justify-center px-0",
                        active
                          ? "bg-subtle text-ink font-semibold border border-border-strong/70"
                          : "text-secondary font-normal border border-transparent hover:bg-subtle/50 hover:text-ink",
                      )}
                    >
                      <span
                        className={cn(
                          "shrink-0 transition-colors",
                          active ? "text-[#1350C6]" : "text-muted group-hover:text-secondary",
                        )}
                      >
                        {item.icon(active)}
                      </span>
                      {!isCompact ? (
                        <>
                          <span className="flex-1 truncate">{item.label}</span>
                          {"badge" in item && item.badge ? (
                            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-none bg-[var(--brand-accent)] px-1.5 text-[12px] font-semibold text-[#F4F5F6] tabular-nums">
                              {item.badge}
                            </span>
                          ) : null}
                        </>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-border p-3">
        {isCompact ? (
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="mx-auto flex h-10 w-10 items-center justify-center rounded-none text-secondary hover:bg-subtle hover:text-ink transition-colors cursor-pointer"
          >
            <SidebarSimple size={19} />
          </button>
        ) : (
          <div className="flex items-center justify-between gap-2.5 px-2.5 py-2 hover:bg-subtle/60 transition-colors">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-none bg-brand-soft border border-brand-border font-heading text-[13px] font-bold text-brand-text">
                {initials || "AD"}
              </div>
              <div className="min-w-0">
                <div className="truncate text-[14px] font-medium text-ink leading-tight">
                  {user.name}
                </div>
                <div className="truncate text-[12.5px] font-light text-muted">{user.email}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              title="Sign out"
              aria-label="Sign out"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-none text-muted hover:bg-subtle hover:text-rose-400 transition-colors cursor-pointer"
            >
              <SignOut size={18} />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-[100dvh] w-full bg-canvas text-ink">
      <a
        href="#crm-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-none focus:bg-[var(--brand-accent)] focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-[#F4F5F6]"
      >
        Skip to content
      </a>

      <aside
        className={cn(
          "hidden lg:flex shrink-0 flex-col border-r border-border bg-sidebar transition-[width] duration-200 sticky top-0 h-[100dvh]",
          collapsed ? "w-[74px]" : "w-[264px]",
        )}
      >
        {sidebarContent(collapsed)}
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-[280px] max-w-[85vw] flex-col border-r border-border bg-sidebar shadow-[0_2.8px_2.2px_rgba(0,0,0,0.08),0_12.5px_10px_rgba(0,0,0,0.16),0_41.8px_33.4px_rgba(0,0,0,0.28)]">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close menu"
              className="absolute right-3 top-4 flex h-9 w-9 items-center justify-center rounded-none text-secondary hover:bg-subtle hover:text-ink cursor-pointer"
            >
              <X size={19} />
            </button>
            {sidebarContent(false)}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-15 sm:h-16 items-center justify-between gap-3 border-b border-border bg-[#0D1012]/92 px-4 backdrop-blur-xl lg:px-10">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="inline-flex lg:hidden h-10 w-10 -ml-1.5 items-center justify-center rounded-none text-ink hover:bg-subtle transition-colors cursor-pointer"
            >
              <List size={22} weight="regular" />
            </button>
            <span className="truncate font-heading text-[16px] font-semibold text-ink">
              {currentTitle}
            </span>
          </div>

          <div className="flex items-center shrink-0">
            {counts.pendingDrafts > 0 ? (
              <Link href="/publish">
                <Button
                  variant="primary"
                  size="md"
                  className="h-9 px-3 text-[13.5px] sm:h-10 sm:px-4.5 sm:text-[14px]"
                >
                  <CloudArrowUp size={17} weight="bold" />
                  <span className="hidden sm:inline">{publishCtaLabel}</span>
                  <span className="sm:hidden">Publish ({counts.pendingDrafts})</span>
                </Button>
              </Link>
            ) : (
              <Link
                href="/publish"
                className="inline-flex items-center gap-2 rounded-none border border-border bg-surface px-3 py-1.5 sm:px-3.5 sm:py-2 text-[13px] sm:text-[13.5px] font-normal text-secondary hover:border-border-strong hover:text-ink transition-colors"
              >
                <CheckCircle size={15} weight="fill" className="text-emerald-400" />
                <span className="hidden sm:inline">
                  Site up to date
                  {counts.publishedVersion > 0 ? ` · v${counts.publishedVersion}` : ""}
                </span>
                <span className="sm:hidden">Live</span>
              </Link>
            )}
          </div>
        </header>

        <main
          id="crm-main"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1260px] flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-10 lg:py-10 focus:outline-none"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
