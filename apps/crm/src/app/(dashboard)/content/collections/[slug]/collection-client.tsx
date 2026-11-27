"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { DotsSixVertical, PencilSimple, Plus, Trash, X } from "@phosphor-icons/react";
import type { BaseFieldDef } from "@crnweb/sdk";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

interface CollectionItem {
  id: string;
  slug: string;
  sortOrder: number;
  status: "draft" | "published" | "archived";
  data: Record<string, string | number | boolean>;
  isDirty: boolean;
}

interface CollectionDefClient {
  label: string;
  singularLabel: string;
  description?: string;
  sortable?: boolean;
  fields: Record<string, BaseFieldDef>;
}

function SortableRow({
  item,
  firstFieldKey,
  secondFieldKey,
  sortable,
  onEdit,
  onDelete,
}: {
  item: CollectionItem;
  firstFieldKey: string;
  secondFieldKey?: string;
  sortable: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: item.id,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const statusText =
    item.status === "published"
      ? item.isDirty
        ? { label: "Modified", square: "bg-amber-400" }
        : { label: "Published", square: "bg-emerald-400" }
      : item.status === "archived"
        ? { label: "Hidden", square: "bg-muted" }
        : { label: "Draft", square: "bg-amber-400" };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="flex items-center justify-between gap-4 bg-surface px-5 py-4 hover:bg-subtle/40 transition-colors"
    >
      <div className="flex items-center gap-3.5 min-w-0">
        {sortable ? (
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label="Drag to reorder"
            className="flex h-8 w-8 shrink-0 items-center justify-center text-muted hover:text-ink cursor-grab active:cursor-grabbing"
          >
            <DotsSixVertical size={18} />
          </button>
        ) : null}
        <div className="min-w-0">
          <div className="truncate text-[15.5px] font-semibold text-ink">
            {String(item.data[firstFieldKey] ?? item.slug)}
          </div>
          {secondFieldKey && item.data[secondFieldKey] ? (
            <div className="mt-0.5 truncate text-[13.5px] font-light text-secondary">
              {String(item.data[secondFieldKey])}
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex items-center gap-4 shrink-0">
        <span className="hidden sm:inline-flex items-center gap-2 text-[13px] text-secondary">
          <span className={`h-2 w-2 ${statusText.square}`} />
          {statusText.label}
        </span>
        <Button variant="secondary" size="sm" onClick={onEdit}>
          <PencilSimple size={15} />
          <span>Edit</span>
        </Button>
        <button
          type="button"
          onClick={onDelete}
          aria-label="Delete"
          className="flex h-9 w-9 items-center justify-center text-muted hover:text-rose-400 transition-colors cursor-pointer"
        >
          <Trash size={16} />
        </button>
      </div>
    </div>
  );
}

export function CollectionClient({ slug, def }: { slug: string; def: CollectionDefClient }) {
  const router = useRouter();
  const [items, setItems] = React.useState<CollectionItem[]>([]);
  const [editing, setEditing] = React.useState<CollectionItem | "new" | null>(null);
  const [formData, setFormData] = React.useState<Record<string, string | number | boolean>>({});
  const [status, setStatus] = React.useState<"draft" | "published" | "archived">("draft");
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const load = React.useCallback(async () => {
    const res = await fetch(`/api/admin/content/collections/${slug}`);
    if (res.ok) {
      const data = await res.json();
      setItems(data.items ?? []);
    }
  }, [slug]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const fieldEntries = Object.entries(def.fields);
  const firstFieldKey = fieldEntries[0]?.[0] ?? "title";
  const secondFieldKey = fieldEntries[1]?.[0];

  function openNew() {
    const defaults: Record<string, string | number | boolean> = {};
    for (const [k, f] of fieldEntries) {
      defaults[k] = f.default ?? (f.type === "boolean" ? false : "");
    }
    setFormData(defaults);
    setStatus("draft");
    setError(null);
    setEditing("new");
  }

  function openEdit(item: CollectionItem) {
    setFormData({ ...item.data });
    setStatus(item.status);
    setError(null);
    setEditing(item);
  }

  async function saveItem(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        id: editing !== "new" && editing ? editing.id : undefined,
        status,
        data: formData,
      };
      const res = await fetch(`/api/admin/content/collections/${slug}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not save item.");
        return;
      }
      setEditing(null);
      await load();
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function deleteItem(id: string) {
    if (!window.confirm(`Permanently delete this ${def.singularLabel.toLowerCase()}?`)) return;
    const res = await fetch(`/api/admin/content/collections/${slug}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (res.ok) {
      await load();
      router.refresh();
    }
  }

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = items.findIndex((i) => i.id === active.id);
    const newIndex = items.findIndex((i) => i.id === over.id);
    const reordered = arrayMove(items, oldIndex, newIndex);
    setItems(reordered);
    await fetch(`/api/admin/content/collections/${slug}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderedIds: reordered.map((i) => i.id) }),
    });
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-border pb-7 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-heading text-[28px] font-bold leading-[1.15] text-ink sm:text-[34px]">
            {def.label}
          </h1>
          {def.description ? (
            <p className="mt-2 text-[15px] font-light text-secondary">
              {def.description} {def.sortable ? "Drag rows to change their order on the site." : ""}
            </p>
          ) : null}
        </div>
        <Button onClick={openNew}>
          <Plus size={17} weight="bold" />
          <span>Add {def.singularLabel.toLowerCase()}</span>
        </Button>
      </div>

      {items.length === 0 ? (
        <div className="crm-card p-10 text-center text-[15px] font-light text-secondary">
          This collection is empty. Click &ldquo;Add {def.singularLabel.toLowerCase()}&rdquo; to
          create the first entry.
        </div>
      ) : (
        <div className="crm-card divide-y divide-border overflow-hidden">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
              {items.map((item) => (
                <SortableRow
                  key={item.id}
                  item={item}
                  firstFieldKey={firstFieldKey}
                  secondFieldKey={secondFieldKey}
                  sortable={Boolean(def.sortable)}
                  onEdit={() => openEdit(item)}
                  onDelete={() => void deleteItem(item.id)}
                />
              ))}
            </SortableContext>
          </DndContext>
        </div>
      )}

      {editing ? (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setEditing(null)}
          />
          <aside className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-border bg-surface shadow-[0_2.8px_2.2px_rgba(0,0,0,0.08),0_22.3px_17.9px_rgba(0,0,0,0.22),0_100px_80px_rgba(0,0,0,0.45)]">
            <div className="flex items-center justify-between border-b border-border px-6 py-5">
              <h2 className="font-heading text-[18px] font-semibold text-ink">
                {editing === "new"
                  ? `Add ${def.singularLabel.toLowerCase()}`
                  : `Edit ${def.singularLabel.toLowerCase()}`}
              </h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="Close"
                className="flex h-9 w-9 items-center justify-center text-secondary hover:bg-subtle hover:text-ink cursor-pointer"
              >
                <X size={19} />
              </button>
            </div>

            <form
              onSubmit={saveItem}
              className="flex flex-1 flex-col overflow-y-auto px-6 py-6 space-y-5"
            >
              {fieldEntries.map(([key, f]) => {
                const val = formData[key];
                return (
                  <div key={key} className="space-y-1.5">
                    <Label htmlFor={`col-${key}`}>
                      {f.label} {f.required ? <span className="text-rose-400">*</span> : null}
                    </Label>
                    {f.type === "textarea" || f.type === "richtext" ? (
                      <textarea
                        id={`col-${key}`}
                        rows={4}
                        required={f.required}
                        value={String(val ?? "")}
                        onChange={(e) => setFormData((p) => ({ ...p, [key]: e.target.value }))}
                        className="w-full rounded-none border border-border bg-canvas px-3.5 py-2.5 text-[14.5px] text-ink focus:border-[#1350C6] focus:outline-none"
                      />
                    ) : f.type === "boolean" ? (
                      <label className="inline-flex items-center gap-2.5 text-[14.5px] text-ink cursor-pointer">
                        <input
                          id={`col-${key}`}
                          type="checkbox"
                          checked={Boolean(val)}
                          onChange={(e) => setFormData((p) => ({ ...p, [key]: e.target.checked }))}
                          className="h-4 w-4 accent-[#1350C6]"
                        />
                        <span>Enabled</span>
                      </label>
                    ) : (
                      <Input
                        id={`col-${key}`}
                        type={f.type === "number" ? "number" : "text"}
                        required={f.required}
                        placeholder={f.placeholder}
                        value={String(val ?? "")}
                        onChange={(e) =>
                          setFormData((p) => ({
                            ...p,
                            [key]: f.type === "number" ? Number(e.target.value) : e.target.value,
                          }))
                        }
                      />
                    )}
                  </div>
                );
              })}

              {editing !== "new" ? (
                <div className="space-y-1.5">
                  <Label htmlFor="col-status">Visibility</Label>
                  <Select
                    id="col-status"
                    value={status}
                    onChange={(e) =>
                      setStatus(e.target.value as "draft" | "published" | "archived")
                    }
                  >
                    <option value="draft">Draft (not visible on website yet)</option>
                    <option value="published">Published on website</option>
                    <option value="archived">Hidden</option>
                  </Select>
                </div>
              ) : null}

              {error ? (
                <div className="border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-[13.5px] text-rose-300">
                  {error}
                </div>
              ) : null}

              <div className="mt-auto flex justify-end gap-2.5 border-t border-border pt-5">
                <Button type="button" variant="secondary" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? "Saving..." : "Save"}
                </Button>
              </div>
            </form>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
