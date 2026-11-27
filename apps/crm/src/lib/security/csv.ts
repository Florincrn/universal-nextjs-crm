const FORMULA_PREFIX_RE = /^[\t\r\n ]*[=+\-@]/;

/**
 * Escapes a CSV cell per RFC 4180 and neutralizes spreadsheet formula injection
 * (Excel / Google Sheets / LibreOffice DDE payloads starting with =, +, -, @).
 */
export function csvCell(value: unknown): string {
  let str = String(value ?? "");
  if (FORMULA_PREFIX_RE.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
