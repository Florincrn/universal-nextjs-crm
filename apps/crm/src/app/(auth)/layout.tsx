import * as React from "react";
import { cmsConfig } from "@cms-config";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-canvas px-5 py-12">
      <div className="mb-8 flex items-center gap-3.5">
        {cmsConfig.brand.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={cmsConfig.brand.logoUrl}
            alt={cmsConfig.brand.name}
            className="h-10 w-10 border border-border bg-surface p-1 object-contain"
          />
        ) : (
          <div className="flex h-10 w-10 items-center justify-center bg-[#1350C6] font-heading text-sm font-bold text-[#F4F5F6]">
            {(cmsConfig.brand.logoText ?? cmsConfig.brand.name).slice(0, 3).toUpperCase()}
          </div>
        )}
        <div>
          <div className="font-heading text-[17px] font-bold text-ink leading-tight">
            {cmsConfig.brand.name}
          </div>
          <div className="text-[13px] font-light text-muted">{cmsConfig.brand.domain}</div>
        </div>
      </div>
      <div className="w-full max-w-md">{children}</div>
    </div>
  );
}
