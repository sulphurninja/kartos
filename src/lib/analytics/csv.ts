/** Minimal RFC 4180 CSV. Pure. Guards against spreadsheet formula injection. */
export function csvCell(v: unknown): string {
  if (v == null) return '';
  let s = v instanceof Date ? v.toISOString() : String(v);
  // Cells starting with these are executed as formulas by Excel/Sheets.
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Headers for a CSV download response. */
export function csvHeaders(filename: string): HeadersInit {
  return {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename.replace(/[^\w.-]/g, '_')}"`,
    'Cache-Control': 'no-store',
  };
}

/** Weekly buckets (sum) of a daily series, for trend bars over long ranges. */
export function weekly<T extends { day: string }>(rows: T[], pick: (r: T) => number[]): Array<{ day: string; values: number[] }> {
  const out: Array<{ day: string; values: number[] }> = [];
  for (let i = 0; i < rows.length; i += 7) {
    const chunk = rows.slice(i, i + 7);
    const sums = chunk.map(pick).reduce((acc, v) => acc.map((a, j) => a + (v[j] ?? 0)), pick(chunk[0]!).map(() => 0));
    out.push({ day: chunk[0]!.day, values: sums });
  }
  return out;
}
