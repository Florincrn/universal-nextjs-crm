import type { ReactNode } from "react";
import { CrnTrackerBoot } from "@/components/crn-tracker-boot";

export const metadata = {
  title: "Acme Studio — Example Next.js Client",
  description: "Minimal storefront connected to Universal Next.js Client CRM & CMS.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          backgroundColor: "#0D1012",
          color: "#F4F5F6",
          fontFamily: "system-ui, -apple-system, sans-serif",
          lineHeight: 1.6,
        }}
      >
        <CrnTrackerBoot />
        {children}
      </body>
    </html>
  );
}
