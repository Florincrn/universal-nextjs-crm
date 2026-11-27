"use client";

import * as React from "react";
import { Check, Copy, FilePdf, Trash, UploadSimple } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";

interface MediaAsset {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  url: string;
  references: string[];
}

export function MediaClient() {
  const [assets, setAssets] = React.useState<MediaAsset[]>([]);
  const [uploading, setUploading] = React.useState(false);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    const res = await fetch("/api/admin/media");
    if (res.ok) {
      const data = await res.json();
      setAssets(data.assets ?? []);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function onUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError(null);
    try {
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/admin/media", { method: "POST", body: fd });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error ?? "Upload failed.");
          break;
        }
      }
      await load();
    } finally {
      setUploading(false);
    }
  }

  async function onDelete(id: string) {
    setError(null);
    const res = await fetch("/api/admin/media", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "File cannot be deleted.");
      return;
    }
    await load();
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-border pb-7 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-heading text-[28px] font-bold leading-[1.15] text-ink sm:text-[34px]">
            Media Library
          </h1>
          <p className="mt-2 text-[15px] font-light text-secondary">
            Photos are automatically re-encoded to WebP with EXIF stripped. Files referenced on the
            site are protected from accidental deletion.
          </p>
        </div>

        <label className="inline-flex h-10 items-center gap-2 border border-[#2363DC] bg-[#1350C6] px-4.5 text-[14px] font-medium text-[#F4F5F6] hover:bg-[#195CD9] cursor-pointer transition-colors">
          <UploadSimple size={17} weight="bold" />
          <span>{uploading ? "Optimizing..." : "Upload files"}</span>
          <input
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
            className="hidden"
            onChange={(e) => void onUpload(e.target.files)}
          />
        </label>
      </div>

      {error ? (
        <div className="border border-rose-500/40 bg-rose-500/10 px-5 py-3.5 text-[14px] text-rose-300">
          {error}
        </div>
      ) : null}

      {assets.length === 0 ? (
        <div className="crm-card p-12 text-center text-[15px] font-light text-secondary">
          No images or PDF documents uploaded yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {assets.map((asset) => (
            <div key={asset.id} className="crm-card overflow-hidden">
              <div className="flex h-44 items-center justify-center bg-canvas border-b border-border overflow-hidden">
                {asset.mimeType.startsWith("image/") ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={asset.url}
                    alt={asset.originalName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <FilePdf size={40} className="text-rose-400" />
                )}
              </div>
              <div className="p-4 space-y-3">
                <div
                  className="truncate text-[14.5px] font-medium text-ink"
                  title={asset.originalName}
                >
                  {asset.originalName}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] font-light text-muted">
                  <span className="tabular-nums">
                    {Math.round(asset.sizeBytes / 1024)} KB
                    {asset.width && asset.height ? ` · ${asset.width}×${asset.height}` : ""}
                  </span>
                  {asset.references.length > 0 ? (
                    <span className="text-emerald-400 font-medium">
                      In use ({asset.references.length})
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    className="flex-1"
                    onClick={() => {
                      void navigator.clipboard.writeText(asset.url);
                      setCopiedId(asset.id);
                      setTimeout(() => setCopiedId(null), 1800);
                    }}
                  >
                    {copiedId === asset.id ? <Check size={15} /> : <Copy size={15} />}
                    <span>{copiedId === asset.id ? "Copied" : "Copy link"}</span>
                  </Button>
                  <button
                    type="button"
                    disabled={asset.references.length > 0}
                    title={
                      asset.references.length > 0
                        ? "In use on website, cannot be deleted"
                        : "Delete file"
                    }
                    onClick={() => void onDelete(asset.id)}
                    className="flex h-9 w-9 items-center justify-center text-muted hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                  >
                    <Trash size={16} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
