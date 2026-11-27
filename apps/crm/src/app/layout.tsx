import type { Metadata } from "next";
import { Lexend_Deca, Outfit } from "next/font/google";
import { cmsConfig } from "@cms-config";
import "./globals.css";

const outfit = Outfit({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-outfit",
  display: "swap",
});

const lexendDeca = Lexend_Deca({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
  variable: "--font-lexend-deca",
  display: "swap",
});

export const metadata: Metadata = {
  title: `${cmsConfig.brand.name} · Dashboard`,
  description: cmsConfig.brand.tagline ?? "Website management, analytics, funnels, and leads.",
  ...(cmsConfig.brand.logoUrl ? { icons: { icon: cmsConfig.brand.logoUrl } } : {}),
  robots: { index: false, follow: false },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`dark ${outfit.variable} ${lexendDeca.variable}`}
      style={{ ["--brand-accent" as string]: cmsConfig.brand.accent }}
    >
      <body className="min-h-[100dvh] bg-canvas text-ink antialiased selection:bg-brand-soft selection:text-ink">
        {children}
      </body>
    </html>
  );
}
