import type { Response } from 'express';

import type { CashflowImportFacade } from '../cashflow-import.facade';
import {
  CashflowImportController,
  STATEMENT_UPLOAD_OPTIONS,
} from './cashflow-import.controller';

describe('CashflowImportController', () => {
  const facade = {
    import: jest.fn(),
    readFile: jest.fn().mockResolvedValue({
      fileName: 'sao kê.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('x'),
    }),
  };
  const ctrl = new CashflowImportController(
    facade as unknown as CashflowImportFacade,
  );
  const req = { user: { sub: 'u1' } };

  it('chuyển user, chi nhánh header và file xuống facade', async () => {
    await ctrl.importFiles(
      undefined as never,
      { bankAccountId: 'a' },
      req,
      'b1',
      'b1',
    );
    expect(facade.import).toHaveBeenCalledWith(
      { userId: 'u1', branchId: 'b1', strictBranchId: 'b1' },
      [],
      { bankAccountId: 'a' },
    );
  });

  it('file gốc trả về dạng tải xuống, tên UTF-8', async () => {
    const res = { set: jest.fn() };
    await ctrl.downloadFile(
      'lo',
      'f',
      req,
      undefined,
      undefined,
      res as unknown as Response,
    );
    expect(res.set).toHaveBeenCalledWith(
      expect.objectContaining({
        'Content-Type': 'text/csv',
        'Content-Disposition': `attachment; filename*=UTF-8''sao%20k%C3%AA.csv`,
      }),
    );
  });
});

describe('STATEMENT_UPLOAD_OPTIONS', () => {
  it('nhận `skipKeys` dài hơn 1 MB, vẫn giới hạn số file', () => {
    expect(STATEMENT_UPLOAD_OPTIONS.limits).toMatchObject({
      files: 5,
      fieldSize: 16 * 1024 * 1024,
    });
  });
});
