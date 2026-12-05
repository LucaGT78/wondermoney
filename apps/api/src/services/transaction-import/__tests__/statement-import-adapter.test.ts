import { describe, expect, it } from 'vitest';

import { fillSpreadsheetQueue, handWrittenXlsx, STATEMENT_CELLS } from '@app/__tests__/__helpers__/xlsx-fixtures';
import { SpreadsheetBusyError } from '@service/account/csv-upload-boundary.service';
import { statementImportAdapter, StatementUnreadableError } from '@service/transaction-import/statement-import-adapter';

describe('the statement import adapter', () => {
  it('passes on a busy spreadsheet reader, so the import is tried again rather than failed as unreadable', async () => {
    const queue = fillSpreadsheetQueue();

    await expect(statementImportAdapter.parse(handWrittenXlsx({ cells: STATEMENT_CELLS }), { accountCurrency: 'EUR' })).rejects.toBeInstanceOf(SpreadsheetBusyError);
    await queue;
  }, 60_000);

  it('fails a file past the limits as unreadable', async () => {
    await expect(statementImportAdapter.parse(handWrittenXlsx({ cells: STATEMENT_CELLS, dimension: 'A1:XFD1048576' }), { accountCurrency: 'EUR' })).rejects.toBeInstanceOf(StatementUnreadableError);
  });
});
