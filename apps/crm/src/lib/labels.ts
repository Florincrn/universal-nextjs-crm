export const SOURCE_LABELS: Record<string, string> = {
  google: "Google",
  meta: "Facebook & Instagram",
  linkedin: "LinkedIn",
  "(direct)": "Direct traffic",
};

export const PAGE_LABELS: Record<string, string> = {
  "/": "Home",
  "/services": "Services",
  "/contact": "Contact",
  "/work": "Work",
};

export const DEVICE_NAMES: Record<string, string> = {
  desktop: "Desktop",
  mobile: "Mobile",
  tablet: "Tablet",
};

export function humanizeTarget(raw: string): string {
  return raw
    .replace(/^cta_/, "")
    .replace(/[_-]+/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());
}
