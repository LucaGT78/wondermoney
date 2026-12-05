/**
 * Reads one spreadsheet upload for `parseSpreadsheetRows`, which starts this file as a worker with a
 * heap limit and a deadline. It imports only the shared package and Node built-ins, because it
 * runs as it is: from `src` under vitest and `tsx` (Node strips the types) and from `dist` in the
 * built API.
 */
import { parentPort, workerData } from 'node:worker_threads';

import { csv } from '@wondermoney/shared';

const { bytes, limits } = workerData as { bytes: Uint8Array; limits: { maxColumns: number; maxRows: number } };

try {
  parentPort?.postMessage({ rows: await csv.parseExcel(bytes, limits) });
} catch (error) {
  const { limit, max, message, name } = error as { limit?: string; max?: number; message?: string; name?: string };
  parentPort?.postMessage({ error: { limit, max, message: String(message), name } });
}
