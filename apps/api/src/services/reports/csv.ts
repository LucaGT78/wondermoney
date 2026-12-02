import { csvEscape, neutralizeCsvFormula, toCsv } from '@wondermoney/shared';
import type { Response } from 'express';

/**
 * Shared report CSV formatting.
 *
 * CSV contract: UTF-8 BOM, RFC 4180 escaping (quotes doubled, fields with
 * commas/quotes/newlines wrapped in quotes) plus formula-injection neutralization
 * (shared with web via `@wondermoney/shared`), numbers as 2-decimal fixed-point
 * so a re-import matches the JSON `data` field byte-for-byte.
 */
export { csvEscape, neutralizeCsvFormula, toCsv };

export function formatAmount(value: number): string {
  return value.toFixed(2);
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function sendCsv(res: Response, filename: string, csv: string): Response {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  return res.send(csv);
}
