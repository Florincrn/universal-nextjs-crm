"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, FloppyDisk, MagnifyingGlass } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import type { InitialPageGroup } from "@/lib/dashboard-data";

type PageGroup = InitialPageGroup;

function buildValuesMap(list: PageGroup[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const p of list) {
    for (const f of p.fields) {
      map[f.key] = f.draftValue;
    }
  }
  return map;
}

export function PagesEditorClient({ initialPages }: { initialPages: PageGroup[] }) {
  const router = useRouter();
  const [pages, setPages] = React.useState<PageGroup[]>(initialPages);
  const [activeSlug, setActiveSlug] = React.useState<string>(initialPages[0]?.slug ?? "");
  const [values, setValues] = React.useState<Record<string, string>>(() =>
    buildValuesMap(initialPages),
  );
  const [search, setSearch] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [savedMsg, setSavedMsg] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    const res = await fetch("/api/admin/content/pages");
    if (!res.ok) return;
    const data = await res.json();
    const list = (data.pages ?? []) as PageGroup[];
    setPages(list);
    setActiveSlug((prev) => prev || list[0]?.slug || "");
    setValues(buildValuesMap(list));
  }, []);

  const activePage = pages.find((p) => p.slug === activeSlug) ?? pages[0];
  const filteredFields = React.useMemo(() => {
    if (!search.trim()) return activePage?.fields ?? [];
    const q = search.toLowerCase();
    return pages.flatMap((p) =>
      p.fields.filter(
        (f) =>
          f.def.label.toLowerCase().includes(q) || (values[f.key] ?? "").toLowerCase().includes(q),
      ),
    );
  }, [activePage, pages, search, values]);

  async function saveDrafts() {
    setError(null);
    setSavedMsg(null);
    const updates: Array<{ key: string; value: string }> = [];
    for (const p of pages) {
      for (const f of p.fields) {
        const current = values[f.key] ?? "";
        if (current !== f.draftValue) {
          updates.push({ key: f.key, value: current });
        }
      }
    }
    if (updates.length === 0) {
      setSavedMsg("No unsaved changes.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/admin/content/pages", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updates }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not save changes.");
        return;
      }
      setSavedMsg("Saved to drafts. The live site updates when you click Publish.");
      await load();
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-border pb-7 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-heading text-[28px] font-bold leading-[1.15] text-ink sm:text-[34px]">
            Edit website pages & copy
          </h1>
          <p className="mt-2 text-[15px] font-light text-secondary">
            Edits are saved to drafts first. Visitors see them only after you publish.
          </p>
        </div>
        <Button onClick={saveDrafts} disabled={saving}>
          <FloppyDisk size={17} weight="bold" />
          <span>{saving ? "Saving..." : "Save draft"}</span>
        </Button>
      </div>

      {error ? (
        <div className="border border-rose-500/40 bg-rose-500/10 px-5 py-3.5 text-[14px] text-rose-300">
          {error}
        </div>
      ) : null}
      {savedMsg ? (
        <div className="flex items-center gap-2.5 border border-emerald-500/35 bg-emerald-500/10 px-5 py-3.5 text-[14px] text-emerald-300">
          <Check size={17} weight="bold" />
          <span>{savedMsg}</span>
        </div>
      ) : null}

      <div className="flex flex-col gap-4 border-b border-border pb-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-nowrap items-center gap-6 overflow-x-auto">
          {pages.map((p) => {
            const dirtyCount = p.fields.filter(
              (f) => (values[f.key] ?? "") !== f.publishedValue,
            ).length;
            const active = p.slug === activePage?.slug && !search.trim();
            return (
              <button
                key={p.slug}
                type="button"
                onClick={() => {
                  setSearch("");
                  setActiveSlug(p.slug);
                }}
                className={`relative inline-flex shrink-0 whitespace-nowrap items-center gap-2 pb-3 text-[14.5px] sm:text-[15px] transition-colors cursor-pointer ${
                  active ? "font-semibold text-ink" : "font-normal text-secondary hover:text-ink"
                }`}
              >
                <span>{p.label}</span>
                {dirtyCount > 0 ? (
                  <span className="h-2 w-2 bg-amber-400" title={`${dirtyCount} modified`} />
                ) : null}
                {active ? (
                  <span className="absolute inset-x-0 -bottom-[13px] h-[2px] bg-[#1350C6]" />
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-72">
          <MagnifyingGlass
            size={16}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search page copy..."
            className="pl-10 h-10"
          />
        </div>
      </div>

      <div className="crm-card max-w-3xl divide-y divide-border">
        {filteredFields.length === 0 ? (
          <div className="p-8 text-[14.5px] font-light text-secondary">
            No fields match your search.
          </div>
        ) : (
          filteredFields.map((field) => {
            const currentVal = values[field.key] ?? "";
            const isModified = currentVal !== field.publishedValue;
            return (
              <div key={field.key} className="p-6 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor={field.key} className="text-[14.5px] font-medium text-ink">
                    {field.def.label}
                  </Label>
                  {isModified ? (
                    <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-amber-300">
                      <span className="h-2 w-2 bg-amber-400" />
                      Modified
                    </span>
                  ) : null}
                </div>

                {field.def.type === "textarea" || field.def.type === "richtext" ? (
                  <textarea
                    id={field.key}
                    rows={field.def.type === "richtext" ? 5 : 3}
                    value={currentVal}
                    onChange={(e) =>
                      setValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                    }
                    className="w-full rounded-none border border-border bg-canvas px-3.5 py-3 text-[15px] text-ink leading-relaxed placeholder:text-muted focus:border-[#1350C6] focus:outline-none"
                  />
                ) : field.def.type === "boolean" ? (
                  <label className="inline-flex items-center gap-2.5 text-[14.5px] text-ink cursor-pointer">
                    <input
                      id={field.key}
                      type="checkbox"
                      checked={currentVal === "true"}
                      onChange={(e) =>
                        setValues((prev) => ({
                          ...prev,
                          [field.key]: e.target.checked ? "true" : "false",
                        }))
                      }
                      className="h-4 w-4 accent-[#1350C6]"
                    />
                    <span>Show on website</span>
                  </label>
                ) : (
                  <Input
                    id={field.key}
                    type={field.def.type === "number" ? "number" : "text"}
                    value={currentVal}
                    placeholder={
                      field.def.type === "image"
                        ? "Paste an image URL from Media Library"
                        : field.def.placeholder
                    }
                    onChange={(e) =>
                      setValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                    }
                  />
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
