import { describe, expect, it } from 'vitest';
import { csvCell, csvHeaders, toCsv, weekly } from './csv';

describe('csv', () => {
  it('quotes commas, quotes and newlines', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(0)).toBe('0');
  });

  it('neutralises spreadsheet formulas but keeps negative numbers', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+91 98765')).toBe(`'+91 98765`);
    expect(csvCell('@SUM(A1)')).toBe(`'@SUM(A1)`);
    expect(csvCell(-12.5)).toBe('-12.5');
    expect(csvCell('-12')).toBe('-12');
  });

  it('formats dates as ISO', () => {
    expect(csvCell(new Date('2026-03-01T00:00:00Z'))).toBe('2026-03-01T00:00:00.000Z');
  });

  it('builds a CRLF document with a header row', () => {
    expect(toCsv(['a', 'b'], [[1, 'x'], [2, 'y,z']])).toBe('a,b\r\n1,x\r\n2,"y,z"\r\n');
  });

  it('sanitises the download filename', () => {
    const h = csvHeaders('kartos daily/2026.csv') as Record<string, string>;
    expect(h['Content-Disposition']).toBe('attachment; filename="kartos_daily_2026.csv"');
  });

  it('sums daily rows into weeks, keeping a partial final week', () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({ day: `d${i}`, a: 1, b: i }));
    const w = weekly(rows, (r) => [r.a, r.b]);
    expect(w).toEqual([{ day: 'd0', values: [7, 21] }, { day: 'd7', values: [2, 15] }]);
  });
});
